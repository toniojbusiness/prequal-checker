import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { backendFor, stackOutputs } from "./backend.mjs";
import { checkSites, loadSites } from "./check-sites.mjs";
import { GENERATED, isMain, loadTs, ROOT, writeSites } from "./sites.mjs";

/**
 * The site catalog (docs/aws-architecture.md, "Phase 6, as built"): every site of src/main/sites/
 * in one script, the bundle build.mjs writes as dist/sites.js, with a manifest saying what it is,
 * signed with PQ_ENV's KMS key and uploaded to its catalog bucket, where GET /sites hands it to
 * the signed-in app. And what tells the two builds of the app apart (PQ_BUILD).
 *
 *   PQ_ENV=dev npm run catalog [-- --dry-run] [--force]
 *
 * --dry-run  Builds the catalog into release/catalog/<env>/ and says what it would publish, touching no AWS.
 * --force    Publishes a new version even when its script is the one published.
 *
 * The AWS CLI signs and uploads with the credentials at hand: the deployer's (AWS_PROFILE), or the
 * deploy workflow's publisher role (.github/workflows/deploy.yml, through GitHub's OIDC). A catalog
 * whose script is the one published is left as it is, so the workflow runs it on every deploy.
 */

/** esbuild's options for a bundle of every site (the generated registry and all it imports): dist/sites.js, and a catalog's script. */
export const SITES_BUNDLE = { entryPoints: [GENERATED], bundle: true, platform: "node", format: "cjs", external: ["electron"], target: "es2023", logLevel: "warning" };

/** The builds of the app (PQ_BUILD): "internal", the default, carries every site; "customer" none, loading them from the signed catalog. */
export const BUILDS = ["internal", "customer"];

/** The build PQ_BUILD names, internal unless it names customer. */
export function buildMode(value = process.env.PQ_BUILD || "internal") {
  if (!BUILDS.includes(value)) throw new Error(`PQ_BUILD is one of ${BUILDS.join(", ")}, not "${value}"`);
  return value;
}

/**
 * The address the owner's health check fills in, in place of the profile's (docs/health-check.md):
 * an internal build's alone. A customer build carries none: its check fills in the customer's own
 * profile and never sends it (src/main/healthRunner.ts).
 */
export const HEALTH_EMAIL = "test_app_cp123@gmail.com";

/** What build.mjs defines in the main process's bundle: the backend, which build it is, and the health check's address (an internal build's, null in a customer's). */
export function mainDefines(mode, backend) {
  return { __PQ_BACKEND__: JSON.stringify(backend), __PQ_BUILD__: JSON.stringify(mode), __PQ_HEALTH_EMAIL__: JSON.stringify(mode === "internal" ? HEALTH_EMAIL : null) };
}

/** An esbuild plugin that puts src/main/noSites.ts, a registry of no sites, in place of the generated one: a customer build's. */
export const noSites = {
  name: "no-sites",
  setup(builder) {
    builder.onResolve({ filter: /(^|[/\\])sites\.generated(\.ts)?$/ }, () => ({ path: path.join(ROOT, "src/main/noSites.ts") }));
  },
};

/** The files of src/main/sites/ an esbuild metafile says went into a bundle. */
export function siteInputs(metafile) {
  return Object.keys(metafile.inputs).filter((file) => /(^|\/)src\/main\/sites\//.test(file.replace(/\\/g, "/")));
}

/**
 * Why `files` (a build's, each `{ name, text }`) hold site recipes, as a list of problems, empty
 * when they hold none: a sites bundle (sites.js), a source map naming a file of src/main/sites/, or
 * a script with a site's start page (`startUrls`, every site's) in it. What npm run release refuses
 * to package or publish (docs/deployment.md, "Publishing a release").
 */
export function recipesIn(files, startUrls) {
  const problems = [];
  for (const { name, text } of files) {
    const base = path.basename(name);
    if (base === "sites.js" || base === "sites.js.map") {
      problems.push(`${name} is a bundle of the sites`);
    } else if (base.endsWith(".map")) {
      let sources = [];
      try {
        sources = JSON.parse(text).sources ?? [];
      } catch {
        problems.push(`${name} isn't a source map that can be read`);
      }
      const site = sources.find((source) => /(^|\/)src\/main\/sites\//.test(String(source).replace(/\\/g, "/")));
      if (site) problems.push(`${name} maps ${site}`);
    } else if (/\.(c|m)?js$/.test(base)) {
      const url = startUrls.find((start) => text.includes(start));
      if (url) problems.push(`${name} holds the site that starts at ${url}`);
    }
  }
  return problems;
}

/** Every site's start page, from the registry of src/main/sites/: what recipesIn looks for. */
export async function siteStartUrls() {
  writeSites();
  const { siteFiles } = await loadSites();
  return siteFiles.map(([, adapter]) => adapter.startUrl).filter((url) => typeof url === "string" && url);
}

/** Every file under `dir`, as recipesIn takes them. */
export function filesUnder(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const file = path.join(entry.parentPath ?? entry.path, entry.name);
      return { name: path.relative(ROOT, file), text: readFileSync(file, "utf8") };
    });
}

/** src/main/catalog.ts, the manifest and its checks the app uses, loaded in plain Node. */
const catalogModule = () => loadTs('export * from "./src/main/catalog";', "catalog-entry.ts");

/** The commit the checkout is at, for the manifest; null outside a git checkout. */
function commitOf() {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch {
    return null;
  }
}

/**
 * The catalog of the checkout's sites for `environment`: the site files' rules checked as
 * build.mjs checks them, then their bundle (`code`) and its manifest (`manifestText`, the text
 * that is signed, and `manifest`, read).
 */
export async function buildCatalog(environment, builtAt = new Date()) {
  const files = writeSites();
  await checkSites();
  const result = await build({ ...SITES_BUNDLE, write: false });
  const code = Buffer.from(result.outputFiles[0].contents);
  const { catalogManifest, parseManifest } = await catalogModule();
  const manifestText = catalogManifest(code, { builtAt, environment, sites: files.length, commit: commitOf() });
  return { code, manifestText, manifest: parseManifest(manifestText) };
}

/** Where a catalog's files go in its bucket (backend/src/lib/catalog.ts reads them there). */
export const CATALOG = {
  /** The signed manifest of the catalog GET /sites hands out, `{ manifest, signature }`: written last. */
  current: "catalog/current.json",
  /** A version's script, never replaced. */
  script: (version) => `catalog/${version}/sites.js`,
  /** A version's signed manifest, never replaced: the record of what it was. */
  signed: (version) => `catalog/${version}/catalog.json`,
};

const aws = (...args) => execFileSync("aws", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/** The signed manifest published in `bucket` as current, `{ manifest, signature }`, or null before the first. */
function published(bucket) {
  try {
    return JSON.parse(aws("s3", "cp", `s3://${bucket}/${CATALOG.current}`, "-"));
  } catch (err) {
    if (/does not exist|Not Found|404|NoSuchKey/i.test(String(err.stderr))) return null;
    throw new Error(`Couldn't read the published catalog: ${String(err.stderr || err.message).trim()}`);
  }
}

function upload(bucket, file, key, type, cacheControl) {
  console.log(`uploading ${key}`);
  execFileSync("aws", ["s3", "cp", file, `s3://${bucket}/${key}`, "--content-type", type, "--cache-control", cacheControl, "--only-show-errors"], { stdio: "inherit" });
}

async function main() {
  const env = process.env.PQ_ENV || "dev";
  const argv = process.argv.slice(2);
  for (const arg of argv) if (!["--dry-run", "--force"].includes(arg)) throw new Error(`Unknown option ${arg}`);
  const dryRun = argv.includes("--dry-run");
  const { endpoints } = backendFor(env, path.join(ROOT, "config/backend.json"));
  const publicKey = endpoints?.catalogPublicKey;
  if (!publicKey && !dryRun) throw new Error(`config/backend.json's ${env} entry has no catalogPublicKey: deploy ${env} first (docs/deployment.md)`);

  const out = path.join(ROOT, "release", "catalog", env);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const { code, manifestText, manifest } = await buildCatalog(env);
  writeFileSync(path.join(out, "sites.js"), code);
  writeFileSync(path.join(out, "manifest.json"), manifestText);
  console.log(`The ${env} catalog ${manifest.version}: ${manifest.sites} sites, ${(manifest.size / 1e6).toFixed(2)} MB, in ${path.relative(ROOT, out)}/`);
  if (dryRun) {
    console.log(`would sign it with PrequalChecker-${env}'s catalog key, and upload ${CATALOG.script(manifest.version)}, ${CATALOG.signed(manifest.version)}, then ${CATALOG.current}`);
    return;
  }

  const outputs = stackOutputs(env);
  const bucket = outputs.CatalogBucketName;
  const key = outputs.CatalogKeyArn;
  if (!bucket || !key) throw new Error(`PrequalChecker-${env} has no site catalog yet: deploy it (docs/deployment.md)`);
  const { parseManifest, verifiedManifest } = await catalogModule();
  const before = published(bucket);
  if (before && parseManifest(before.manifest).sha256 === manifest.sha256 && !argv.includes("--force")) {
    console.log(`Unchanged: ${parseManifest(before.manifest).version} is this script, so nothing is published`);
    return;
  }

  // KMS signs the manifest's bytes (RAW: it takes their SHA-256 itself) with the environment's key.
  const signature = aws("kms", "sign", "--key-id", key, "--message", `fileb://${path.join(out, "manifest.json")}`, "--message-type", "RAW", "--signing-algorithm", "ECDSA_SHA_256", "--query", "Signature", "--output", "text").trim();
  // The app's own check, with the public key the app is built with: a catalog it would refuse is never published.
  verifiedManifest(manifestText, signature, publicKey, env);
  const signed = path.join(out, "catalog.json");
  writeFileSync(signed, JSON.stringify({ manifest: manifestText, signature }));

  // The version's files, then the name GET /sites reads, so it never names a script not there yet.
  const immutable = "private, max-age=31536000, immutable";
  upload(bucket, path.join(out, "sites.js"), CATALOG.script(manifest.version), "text/javascript; charset=utf-8", immutable);
  upload(bucket, signed, CATALOG.signed(manifest.version), "application/json", immutable);
  upload(bucket, signed, CATALOG.current, "application/json", "no-store");
  const now = published(bucket);
  if (now?.manifest !== manifestText || now?.signature !== signature) throw new Error(`${CATALOG.current} doesn't read back as the catalog just published`);
  console.log(`Published the ${env} catalog ${manifest.version}${before ? `, after ${parseManifest(before.manifest).version}` : ""}: signed-in apps take it at their next check (within 30 minutes)`);
}

if (isMain(import.meta.url)) {
  main().catch((err) => {
    console.error(`catalog: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
