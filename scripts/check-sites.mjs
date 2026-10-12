// Fails the build, naming each problem, when a site file breaks the rules in docs/adding-a-site.md:
// - its adapter id differs from its file name, or two sites share an id,
// - a sign-up's id doesn't end in "-signup",
// - its start URL isn't https, or its host is outside allowedDomains (or allowedDomains is empty),
// - a file under src/main/sites/ has a console.log or DIAG line left from exploring,
// - its `emailed` declaration names no sender, or a link domain outside allowedDomains,
// - one shared platform (src/main/platforms.ts) holds more than 20% of the sign-ups.
// It bundles the generated registry and loads it in plain Node, which exits with the message; an
// equivalent check while Electron's main process loads would leave the app hanging instead.
//
// Run by build.mjs after scripts/sites.mjs, or directly: `node scripts/check-sites.mjs`.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fail, GENERATED, loadTs, ROOT, SITES_DIR, writeSites } from "./sites.mjs";

/** The registry's site files with their adapters and families, the app's own URL rule and its platforms. */
export function loadSites() {
  return loadTs(
    `export { siteFamilies, siteFiles } from "./${GENERATED}"; export { isAllowedUrl } from "./src/main/adapters"; export { overCap, PLATFORM_CAP, platformCounts, platformOf } from "./src/main/platforms";`,
    "check-sites-entry.ts",
  );
}

/** Every sign-up's platform, and the counts per platform, from what loadSites loaded. */
export function signupPlatforms({ siteFiles, siteFamilies, platformOf, platformCounts }) {
  const signups = siteFiles
    .filter(([, adapter]) => adapter?.kind === "signup")
    .map(([file, adapter]) => ({ adapter, platform: platformOf(adapter, siteFamilies[file]) }));
  return platformCounts(signups);
}

/** Every .ts file under src/main/sites/, families included. */
function sourceFiles(dir) {
  return readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sourceFiles(`${dir}/${e.name}`) : e.name.endsWith(".ts") ? [`${dir}/${e.name}`] : [],
  );
}

export async function checkSites() {
  const problems = [];
  let loaded;
  try {
    loaded = await loadSites();
  } catch (err) {
    fail([`loading the sites failed: ${err?.errors?.map((e) => e.text).join("; ") || err?.message || err}`]);
  }
  const { siteFiles, isAllowedUrl, overCap } = loaded;
  const byId = new Map();
  for (const [file, adapter] of siteFiles) {
    const where = `${SITES_DIR}/${file}`;
    if (!adapter || typeof adapter !== "object" || typeof adapter.id !== "string") {
      problems.push(`${where}: has no default export adapter (\`export default { ... } satisfies SignupAdapter\`)`);
      continue;
    }
    const { id, kind, startUrl, allowedDomains } = adapter;
    const expected = file.slice(0, -".ts".length);
    if (id !== expected) problems.push(`${where}: id "${id}" must equal the file name "${expected}"`);
    if (byId.has(id)) problems.push(`${where}: id "${id}" is already used by ${SITES_DIR}/${byId.get(id)}`);
    else byId.set(id, file);
    if (kind === "signup" && !id.endsWith("-signup")) problems.push(`${where}: a sign-up's id must end in "-signup", not "${id}"`);
    if (kind === "quote" && !id.endsWith("-quote")) problems.push(`${where}: a quote's id must end in "-quote", not "${id}"`);
    let url = null;
    try {
      url = new URL(startUrl);
    } catch {
      problems.push(`${where}: startUrl "${startUrl}" is not a URL`);
    }
    if (!Array.isArray(allowedDomains) || allowedDomains.length === 0) {
      problems.push(`${where}: allowedDomains is empty`);
    } else if (url && url.protocol !== "https:") {
      problems.push(`${where}: startUrl "${startUrl}" must be https`);
    } else if (url && !isAllowedUrl(adapter, startUrl)) {
      problems.push(`${where}: startUrl host "${url.hostname}" is outside allowedDomains (${allowedDomains.join(", ")})`);
    }
    const { emailed } = adapter;
    if (emailed) {
      if (!Array.isArray(emailed.from) || !emailed.from.length || emailed.from.some((s) => typeof s !== "string" || !/^([^@\s]+@)?[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(s))) {
        problems.push(`${where}: emailed.from must list sender addresses or domains, e.g. ["example.com"]`);
      }
      if ("link" in emailed && !isAllowedUrl(adapter, `https://${emailed.link}/`)) {
        problems.push(`${where}: emailed.link "${emailed.link}" is outside allowedDomains (${allowedDomains.join(", ")})`);
      }
    }
  }
  // One platform's limit (Shopify's codes per address) must never again take most of the app.
  for (const message of overCap(signupPlatforms(loaded))) problems.push(`platforms: ${message} (counts: node scripts/platforms.mjs)`);
  for (const file of sourceFiles(SITES_DIR)) {
    readFileSync(path.join(ROOT, file), "utf8")
      .split("\n")
      .forEach((line, i) => {
        if (/\bconsole\.log\b|\bDIAG\b/.test(line)) problems.push(`${file}:${i + 1}: remove the console.log or DIAG line (use ctx.log)`);
      });
  }
  if (problems.length) fail(problems);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeSites();
  await checkSites();
}
