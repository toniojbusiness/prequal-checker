import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { backendFor, stackOutputs as deployedOutputs } from "./backend.mjs";
import { filesUnder, recipesIn, siteStartUrls } from "./catalog.mjs";
import { loadTs } from "./sites.mjs";

/**
 * Publishes a release (docs/deployment.md, "Publishing a release"): builds the installers for
 * PQ_ENV's environment (dev by default) and uploads them, with the update feeds the installed apps
 * check, to that environment's downloads bucket, which its CloudFront distribution serves.
 *
 *   PQ_ENV=dev npm run release [-- --platform win|mac] [--version 1.2.3] [--skip-build] [--dry-run]
 *
 * --platform   What to build and publish: mac, on a Mac (its default there), or win, on Windows (its
 *              default there). Each is built on its own system: electron-builder elsewhere than
 *              Windows writes an uninstaller that fails NSIS's integrity check (electron-builder
 *              #10258), which no customer could uninstall the app with, nor a later installer
 *              replace. Each platform's feed is its own, so CI publishes each from its own runner.
 * --version    The version to build, instead of package.json's (a CI release from its tag).
 * --skip-build Publishes what the last build left in release/<env>/.
 * --dry-run    Builds and checks, then lists what it would upload, uploading nothing.
 *
 * The AWS CLI uploads with the credentials at hand (AWS_PROFILE, or CI's), never the app's: the
 * app holds none. Each version's files are uploaded before the names that change from release to
 * release, the feeds last, so an app never reads a feed naming a file not there yet. A version not
 * higher than the one published is refused: a version's files are never replaced.
 *
 * The Mac's update, the zip its app downloads and installs itself (src/main/macUpdates.ts), is
 * signed before anything is uploaded: a statement of the file (src/main/updateSignature.ts),
 * signed with the environment's catalog key (KMS, as npm run catalog signs a catalog) and checked
 * with the app's own check against config/backend.json's catalogPublicKey, then uploaded beside it
 * as `<file>.sig`. An app installs no download without it.
 *
 * A version without its notes in src/main/releaseNotes.ts, which the app shows once after updating
 * to it (What's new), is refused before anything is built.
 *
 * A release is the customer build (PQ_BUILD=customer, build.mjs), whose sites come from the
 * backend's signed catalog: one with a site recipe in it is refused, before it is packaged and
 * again in each packaged app, --skip-build's included.
 *
 * The Mac's app is signed with OneProfile's own identity (src/main/macSigning.ts; docs/deployment.md,
 * "The Mac's signing identity"), which must be in a keychain on the search list, and checked before
 * anything is uploaded: its signature OneProfile's, and its Keychain helper the one every release
 * has (checkMacApp).
 *
 * Its Electron is packaged with FUSES, which no local program can get past: it can't be started
 * as plain Node, given code through NODE_OPTIONS or a debugger through --inspect, nor made to load
 * an app.asar other than the one it was signed with. Each packaged app's are checked (checkFuses).
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const PRODUCT = pkg.productName;

/**
 * What each platform's release is: its files, its feed, the name that always holds the newest
 * installer, and the files whose signature is published beside them (the update an app installs
 * itself only once its signature checks out: the Mac's zip; Windows' installer is
 * electron-updater's, checked against the feed alone).
 */
export const PLATFORMS = {
  win: {
    feed: "latest.yml",
    files: (v) => [`${PRODUCT}-${v}-win-x64.exe`, `${PRODUCT}-${v}-win-x64.exe.blockmap`],
    latest: { from: (v) => `${PRODUCT}-${v}-win-x64.exe`, to: `${PRODUCT}-latest-win-x64.exe` },
    signed: () => [],
  },
  mac: {
    feed: "latest-mac.yml",
    files: (v) => [`${PRODUCT}-${v}-mac-universal.dmg`, `${PRODUCT}-${v}-mac-universal.dmg.blockmap`, `${PRODUCT}-${v}-mac-universal.zip`, `${PRODUCT}-${v}-mac-universal.zip.blockmap`],
    latest: { from: (v) => `${PRODUCT}-${v}-mac-universal.dmg`, to: `${PRODUCT}-latest-mac-universal.dmg` },
    signed: (v) => [`${PRODUCT}-${v}-mac-universal.zip`],
  },
};

/** Where a release's files go in the bucket, and where the app's updater reads them. */
export const RELEASES = "releases";

/**
 * The Electron fuses a customer's app is packaged with (electron-builder's electronFuses, flipped
 * before the Mac's app is signed). Off, what would let any local program use the app, signed as
 * OneProfile's, as its own: started as plain Node (ELECTRON_RUN_AS_NODE), with code through
 * NODE_OPTIONS, or under a debugger (--inspect and the like), it could run
 * OneProfile Keychain, which gives the key to the saved profiles to OneProfile alone
 * (build/mac/keychain/keychain.c). On, so its own app.asar is all it runs: it checks the asar
 * against the hash packaged with it (in the Mac's Info.plist, which its signature covers; in
 * Windows' OneProfile.exe), and loads no app from anywhere else. The checkout's build, the tests'
 * and the internal app's keep Electron's defaults.
 */
export const FUSES = {
  runAsNode: false,
  enableNodeOptionsEnvironmentVariable: false,
  enableNodeCliInspectArguments: false,
  enableEmbeddedAsarIntegrityValidation: true,
  onlyLoadAppFromAsar: true,
};

/** Each fuse's place in Electron's fuse wire (@electron/fuses' FuseV1Options), by its name in FUSES. */
const FUSE_INDEX = { runAsNode: 0, enableCookieEncryption: 1, enableNodeOptionsEnvironmentVariable: 2, enableNodeCliInspectArguments: 3, enableEmbeddedAsarIntegrityValidation: 4, onlyLoadAppFromAsar: 5 };

/** What marks the fuse wire in Electron's binary, once in each architecture's: the wire's version, its length, then a byte a fuse, "1" on, "0" off. */
const FUSE_SENTINEL = Buffer.from("dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX");

/** Each fuse wire in `binary` (one an architecture, so two in the Mac's universal app): each fuse of FUSES on (true), off (false), or another byte. */
export function fuseWires(binary) {
  const wires = [];
  for (let at = binary.indexOf(FUSE_SENTINEL); at !== -1; at = binary.indexOf(FUSE_SENTINEL, at + 1)) {
    const start = at + FUSE_SENTINEL.length;
    const length = binary[start + 1];
    wires.push(Object.fromEntries(Object.keys(FUSES).map((name) => {
      const byte = FUSE_INDEX[name] < length ? binary[start + 2 + FUSE_INDEX[name]] : undefined;
      return [name, byte === 0x31 ? true : byte === 0x30 ? false : byte];
    })));
  }
  return wires;
}

/** The binary whose fuse wire Electron reads, for a packaged app's app.asar (packagedApps'): the Mac's Electron Framework, or Windows' OneProfile.exe. */
export function fusedBinary(asar) {
  const mac = asar.indexOf(`.app${path.sep}Contents${path.sep}`);
  if (mac !== -1) return path.join(asar.slice(0, mac + ".app".length), "Contents", "Frameworks", "Electron Framework.framework", "Electron Framework");
  return path.join(path.dirname(path.dirname(asar)), `${PRODUCT}.exe`);
}

/** Throws unless `binary` (fusedBinary's) has FUSES in every architecture's fuse wire. */
export function checkFuses(binary, bytes = readFileSync(binary)) {
  const wires = fuseWires(bytes);
  const name = path.relative(root, binary);
  if (!wires.length) throw new Error(`${name} has no Electron fuse wire`);
  for (const wire of wires) {
    const wrong = Object.entries(FUSES).filter(([fuse, on]) => wire[fuse] !== on);
    if (wrong.length) throw new Error(`${name} isn't packaged with the fuses a customer's app has: ${wrong.map(([fuse, on]) => `${fuse} must be ${on ? "on" : "off"}, not ${typeof wire[fuse] === "boolean" ? (wire[fuse] ? "on" : "off") : "there"}`).join("; ")}`);
  }
}

/** A version's files are never replaced: cached a year. What changes each release, a minute (lib/distribution.ts caches it no longer). */
const IMMUTABLE = "public, max-age=31536000, immutable";
const CHANGING = "public, max-age=60";

const TYPES = { ".exe": "application/vnd.microsoft.portable-executable", ".dmg": "application/x-apple-diskimage", ".zip": "application/zip", ".yml": "text/yaml; charset=utf-8", ".blockmap": "application/octet-stream", ".sig": "application/json" };

/** `a` compared with `b`, both MAJOR.MINOR.PATCH with an optional pre-release: below 0, 0 or above 0. */
export function compareVersions(a, b) {
  const parse = (v) => {
    const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(v);
    if (!match) throw new Error(`"${v}" isn't a version such as 1.2.3`);
    return { core: match.slice(1, 4).map(Number), pre: match[4] };
  };
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return x.core[i] - y.core[i];
  if (x.pre === y.pre) return 0;
  if (x.pre === undefined) return 1;
  if (y.pre === undefined) return -1;
  return x.pre < y.pre ? -1 : 1;
}

/** The version a feed names (electron-builder's latest.yml: `version: 1.2.3` on a line of its own). */
export function feedVersion(text) {
  const match = /^version:\s*['"]?([^'"\s]+)['"]?\s*$/m.exec(text);
  if (!match) throw new Error("The feed names no version");
  return match[1];
}

/** The SHA-512 (base64) the feed gives `file`. */
export function feedSha512(text, file) {
  const lines = text.split("\n");
  const at = lines.findIndex((line) => line.trim() === `- url: ${file}`);
  if (at === -1) return null;
  for (const line of lines.slice(at + 1)) {
    if (line.trim().startsWith("- url:")) break;
    const match = /^\s+sha512:\s*(\S+)\s*$/.exec(line);
    if (match) return match[1];
  }
  return null;
}

/** What `argv` asks to release, on a computer running `host` (process.platform): see the top. */
export function options(argv, host = process.platform) {
  const value = (flag) => {
    const index = argv.indexOf(flag);
    if (index === -1) return undefined;
    const next = argv[index + 1];
    if (!next || next.startsWith("--")) throw new Error(`${flag} takes a value`);
    return next;
  };
  const known = new Set(["--platform", "--version", "--skip-build", "--dry-run"]);
  for (const arg of argv) if (arg.startsWith("--") && !known.has(arg)) throw new Error(`Unknown option ${arg}`);
  const platform = value("--platform") ?? (host === "win32" ? "win" : "mac");
  if (!["win", "mac"].includes(platform)) throw new Error(`--platform takes win or mac, not "${platform}"`);
  if (platform === "mac" && host !== "darwin") throw new Error("The Mac build needs a Mac: use --platform win here");
  if (platform === "win" && host !== "win32") throw new Error("The Windows build needs Windows: built elsewhere, its uninstaller fails NSIS's integrity check (electron-builder #10258), so customers could neither uninstall the app nor update it. The Release the app workflow builds it on a Windows runner");
  const platforms = [platform];
  const version = value("--version") ?? pkg.version;
  compareVersions(version, version);
  return { platforms, version, skipBuild: argv.includes("--skip-build"), dryRun: argv.includes("--dry-run") };
}

const aws = (...args) => execFileSync("aws", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/** The environment's stack outputs: its bucket, its distribution's URL, and the key that signs the updates (the catalog's). */
export function stackOutputs(env) {
  const outputs = deployedOutputs(env);
  if (!outputs.DownloadsBucketName || !outputs.DownloadsUrl) throw new Error(`PrequalChecker-${env} has no downloads yet: deploy it (docs/deployment.md)`);
  return { bucket: outputs.DownloadsBucketName, url: outputs.DownloadsUrl.replace(/\/+$/, ""), key: outputs.CatalogKeyArn ?? null };
}

/** src/main/updateSignature.ts, the statement an update's signature signs and the app's check of it, loaded in plain Node. */
const signatureModule = () => loadTs('export * from "./src/main/updateSignature";', "update-signature-entry.ts");

/** src/main/macSigning.ts: OneProfile's signing identity on the Mac and its Keychain helper's pinned cdhashes. */
const macSigningModule = () => loadTs('export * from "./src/main/macSigning";', "mac-signing-entry.ts");

/**
 * electron-builder's sign step for the Mac (its mac.sign): @electron/osx-sign, as electron-builder
 * would run it, with OneProfile's own identity in place of the ad-hoc "-" package.json names. That
 * "-" only gets past electron-builder's own lookup, which looks among the identities macOS trusts
 * (`security find-identity -v`), as a self-signed one isn't; codesign signs with it all the same.
 * The Keychain helper is left as it is committed (package.json's signIgnore): signed once, so its
 * cdhash stays the same.
 */
async function signMac(options) {
  const { MAC_SIGNER } = await macSigningModule();
  const { signAsync } = await import("@electron/osx-sign");
  await signAsync({ ...options, identity: MAC_SIGNER.toUpperCase(), identityValidation: false });
}

/** codesign with `args`: what it printed (it prints to stderr), or an Error with it. */
function codesign(...args) {
  const result = spawnSync("/usr/bin/codesign", args, { encoding: "utf8" });
  const said = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
  if (result.status !== 0) throw new Error(said || `codesign ${args[0]} failed`);
  return said;
}

/** The cdhash `codesign --display --verbose=3` prints. */
export function cdhashOf(text) {
  return /^CDHash=([0-9a-f]{40})$/m.exec(text)?.[1] ?? null;
}

/**
 * Throws unless the Mac app at `app` is what a release must be: its signature intact and
 * OneProfile's (APP_REQUIREMENT), which its own updates check, and its Keychain helper's cdhash in
 * each architecture the pinned one, which macOS lets read the key: any other would have every user
 * asked again. `run` is codesign, or a test's.
 */
export async function checkMacApp(app, run = codesign) {
  const { APP_REQUIREMENT, KEYCHAIN_HELPER, KEYCHAIN_HELPER_CDHASHES } = await macSigningModule();
  const name = path.relative(root, app);
  const check = (what, ...args) => {
    try {
      return run(...args);
    } catch (err) {
      throw new Error(`${name} ${what}: ${err.message}`);
    }
  };
  check("doesn't verify", "--verify", "--deep", "--strict", app);
  check("isn't signed with OneProfile's identity (docs/deployment.md, \"The Mac's signing identity\")", "--verify", "-R", `=${APP_REQUIREMENT}`, app);
  const helper = path.join(app, "Contents", "Helpers", KEYCHAIN_HELPER);
  for (const [arch, pinned] of Object.entries(KEYCHAIN_HELPER_CDHASHES)) {
    const cdhash = cdhashOf(check(`has no ${KEYCHAIN_HELPER} for ${arch}`, "--display", "--arch", arch, "--verbose=3", helper));
    if (cdhash !== pinned) throw new Error(`${name}'s ${KEYCHAIN_HELPER} for ${arch} is ${cdhash ?? "unsigned"}, not ${pinned}: macOS would ask every user again whether it may read the key. Package the committed build/mac/${KEYCHAIN_HELPER}, signed as it is`);
  }
}

/** The Mac apps under `dir` (release/<env>/), by their app.asar. */
export function macApps(dir) {
  return packagedApps(dir)
    .filter((asar) => asar.includes(`.app${path.sep}Contents${path.sep}Resources${path.sep}`))
    .map((asar) => asar.slice(0, asar.indexOf(`.app${path.sep}`) + ".app".length));
}

/**
 * The signature of `name` in `out`, `version` of `platform`'s release to `env`: its statement signed
 * with `key` (KMS, as npm run catalog signs a catalog), then checked as the app checks it, against
 * `publicKey`, so a signature the app would refuse is never published. Written beside the file.
 */
async function sign(out, name, { env, platform, version, key, publicKey }) {
  const { SIGNATURE_SUFFIX, checkStatement, signedStatement, updateStatement, verifiedStatement } = await signatureModule();
  const bytes = readFileSync(path.join(out, name));
  const fields = { platform, version, file: name, size: bytes.length, sha512: createHash("sha512").update(bytes).digest("base64") };
  const statement = updateStatement({ environment: env, ...fields });
  const message = path.join(out, `${name}.statement`);
  writeFileSync(message, statement);
  // RAW: KMS takes the statement's SHA-256 itself.
  const signature = aws("kms", "sign", "--key-id", key, "--message", `fileb://${message}`, "--message-type", "RAW", "--signing-algorithm", "ECDSA_SHA_256", "--query", "Signature", "--output", "text").trim();
  rmSync(message);
  const signed = signedStatement(statement, signature);
  checkStatement(verifiedStatement(signed, publicKey, env), fields);
  writeFileSync(path.join(out, `${name}${SIGNATURE_SUFFIX}`), signed);
  return `${name}${SIGNATURE_SUFFIX}`;
}

/** src/main/whatsNew.ts, which finds a version's notes in src/main/releaseNotes.ts, loaded in plain Node. */
const whatsNewModule = () => loadTs('export * from "./src/main/whatsNew";', "whats-new-entry.ts");

/** Throws unless `version` has its notes (a pre-release those of its version): What's new would show nothing after the update. */
export async function refuseWithoutNotes(version) {
  const { notesFor } = await whatsNewModule();
  const notes = notesFor(version);
  if (!notes?.notes.length) throw new Error(`${version} has no notes in src/main/releaseNotes.ts, which the app shows once after updating to it: add a few lines for customers on what changed`);
}

/** The feed published in the bucket, or null before the first release. */
function publishedFeed(bucket, feed) {
  try {
    return aws("s3", "cp", `s3://${bucket}/${RELEASES}/${feed}`, "-");
  } catch (err) {
    if (/does not exist|Not Found|404|NoSuchKey/i.test(String(err.stderr))) return null;
    throw new Error(`Couldn't read the published ${feed}: ${String(err.stderr || err.message).trim()}`);
  }
}

/** Throws unless `files` (as recipesIn takes them) hold no site recipe: what a release may not. */
export function refuseRecipes(files, startUrls, what) {
  const problems = recipesIn(files, startUrls);
  if (problems.length) throw new Error(`${what} holds site recipes, which a customer's app gets only from the signed catalog: ${problems.slice(0, 5).join("; ")}${problems.length > 5 ? `; and ${problems.length - 5} more` : ""}`);
}

/** Every packaged app's app.asar under `dir` (release/<env>/): the Mac's in its .app, Windows' in win-unpacked/. */
export function packagedApps(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name === "app.asar")
    .map((entry) => path.join(entry.parentPath ?? entry.path, entry.name));
}

/** The scripts and source maps packed in `asar`, as recipesIn takes them. */
export async function asarFiles(asar) {
  const { extractFile, listPackage } = await import("@electron/asar");
  return listPackage(asar, { isPack: false })
    .map((name) => name.replace(/^[\\/]+/, ""))
    .filter((name) => /\.(c|m)?js$|\.map$/.test(name))
    .map((name) => ({ name: `${path.relative(root, asar)}:${name}`, text: extractFile(asar, name).toString("utf8") }));
}

/** Builds `version` of the customer app for `env` into `out`, as published: also what the Windows installer check (.github/workflows/windows-installer.yml) installs. */
export async function build(env, platforms, version, downloadsUrl, out, startUrls) {
  execFileSync(process.execPath, ["build.mjs"], { cwd: root, stdio: "inherit", env: { ...process.env, PQ_ENV: env, PQ_BUILD: "customer" } });
  refuseRecipes(filesUnder(path.join(root, "dist")), startUrls, "The build in dist/");
  rmSync(out, { recursive: true, force: true });
  const { build: electronBuild, Platform, Arch } = await import("electron-builder");
  const targets = new Map();
  if (platforms.includes("win")) for (const [k, v] of Platform.WINDOWS.createTarget(["nsis"], Arch.x64)) targets.set(k, v);
  if (platforms.includes("mac")) for (const [k, v] of Platform.MAC.createTarget(["dmg", "zip"], Arch.universal)) targets.set(k, v);
  await electronBuild({
    projectDir: root,
    targets,
    publish: "never",
    config: {
      ...pkg.build,
      mac: { ...pkg.build.mac, sign: signMac },
      directories: { output: path.relative(root, out) },
      // The installed app's update config (app-update.yml), and what writes the feeds: the environment's own releases.
      publish: [{ provider: "generic", url: `${downloadsUrl}/${RELEASES}` }],
      // One feed for every version: a pre-release (--version 1.2.3-test.1, a trial in dev) on it too, not a channel's of its own.
      detectUpdateChannel: false,
      extraMetadata: { version },
      electronFuses: FUSES,
    },
  });
  for (const asar of packagedApps(out)) checkFuses(fusedBinary(asar));
}

function upload(bucket, file, key, cacheControl, dryRun, disposition) {
  const type = TYPES[path.extname(key)] ?? "application/octet-stream";
  const args = ["s3", "cp", file, `s3://${bucket}/${key}`, "--cache-control", cacheControl, "--content-type", type, "--only-show-errors"];
  if (disposition) args.push("--content-disposition", disposition);
  console.log(`${dryRun ? "would upload" : "uploading"} ${key} (${(statSync(file).size / 1e6).toFixed(1)} MB, ${cacheControl})`);
  if (!dryRun) execFileSync("aws", args, { stdio: "inherit" });
}

async function main() {
  const env = process.env.PQ_ENV || "dev";
  const { platforms, version, skipBuild, dryRun } = options(process.argv.slice(2));
  await refuseWithoutNotes(version);
  const { endpoints } = backendFor(env, path.join(root, "config/backend.json"));
  const downloadsUrl = endpoints?.downloadsUrl;
  const publicKey = endpoints?.catalogPublicKey;
  if (!downloadsUrl) throw new Error(`config/backend.json's ${env} entry has no downloadsUrl: deploy ${env} first (docs/deployment.md)`);
  const stack = stackOutputs(env);
  if (stack.url !== downloadsUrl) throw new Error(`PrequalChecker-${env}'s DownloadsUrl is ${stack.url}, but config/backend.json says ${downloadsUrl}: run npm run app-config -- ${env} in infra/ and commit it`);
  const signs = platforms.some((platform) => PLATFORMS[platform].signed(version).length);
  if (signs && (!stack.key || !publicKey)) throw new Error(`PrequalChecker-${env} has no catalog key, or config/backend.json's ${env} entry no catalogPublicKey, to sign the Mac's update with: deploy ${env} first (docs/deployment.md)`);
  console.log(`Releasing ${PRODUCT} ${version} (${platforms.join(", ")}) to ${env}: s3://${stack.bucket}/${RELEASES}/, served at ${downloadsUrl}/${RELEASES}/`);

  for (const platform of platforms) {
    const published = publishedFeed(stack.bucket, PLATFORMS[platform].feed);
    const current = published && feedVersion(published);
    if (current && compareVersions(version, current) <= 0) throw new Error(`${env} already has ${platform} ${current}: release a higher version than that (a version's files are never replaced)`);
    console.log(`${platform}: ${current ? `${current} is published` : "nothing published yet"}`);
  }

  const out = path.join(root, "release", env);
  const startUrls = await siteStartUrls();
  if (!skipBuild) await build(env, platforms, version, downloadsUrl, out, startUrls);
  // What goes to customers: each packaged app, checked as it was packaged, whoever built it.
  const apps = packagedApps(out);
  if (!apps.length) throw new Error(`${path.relative(root, out)}/ holds no packaged app to check: build it again, without --skip-build`);
  for (const asar of apps) {
    refuseRecipes(await asarFiles(asar), startUrls, path.relative(root, asar));
    checkFuses(fusedBinary(asar));
  }

  // Every file is there, and each feed names this version, with the SHA-512 of the file built.
  for (const platform of platforms) {
    const { feed, files } = PLATFORMS[platform];
    for (const name of [feed, ...files(version)]) if (!existsSync(path.join(out, name))) throw new Error(`The build made no ${name} in ${path.relative(root, out)}/`);
    const text = readFileSync(path.join(out, feed), "utf8");
    if (feedVersion(text) !== version) throw new Error(`${feed} names ${feedVersion(text)}, not ${version}`);
    for (const name of files(version).filter((f) => !f.endsWith(".blockmap"))) {
      const sha512 = createHash("sha512").update(readFileSync(path.join(out, name))).digest("base64");
      if (feedSha512(text, name) !== sha512) throw new Error(`${feed}'s SHA-512 for ${name} isn't the file's`);
    }
  }

  // The Mac's app signed with OneProfile's identity, and its Keychain helper the one every release has.
  if (platforms.includes("mac")) {
    const apps = macApps(out);
    if (!apps.length) throw new Error(`${path.relative(root, out)}/ holds no Mac app to check: build it again, without --skip-build`);
    for (const app of apps) await checkMacApp(app);
    console.log(`checked ${apps.map((app) => path.relative(root, app)).join(", ")}: OneProfile's signature, and its Keychain helper's pinned cdhashes`);
  }

  // Each update an app installs itself, signed, before anything is uploaded: a key that can't be used stops the release here.
  const signatures = [];
  for (const platform of platforms) {
    for (const name of PLATFORMS[platform].signed(version)) signatures.push(await sign(out, name, { env, platform, version, key: stack.key, publicKey }));
  }
  if (signatures.length) console.log(`signed ${signatures.join(", ")} with PrequalChecker-${env}'s catalog key`);

  // This version's files and their signatures, then the latest-named copies, then the feeds.
  for (const platform of platforms) for (const name of PLATFORMS[platform].files(version)) upload(stack.bucket, path.join(out, name), `${RELEASES}/${name}`, IMMUTABLE, dryRun);
  for (const name of signatures) upload(stack.bucket, path.join(out, name), `${RELEASES}/${name}`, IMMUTABLE, dryRun);
  for (const platform of platforms) {
    const { from, to } = PLATFORMS[platform].latest;
    upload(stack.bucket, path.join(out, from(version)), `${RELEASES}/${to}`, CHANGING, dryRun, `attachment; filename="${from(version)}"`);
  }
  for (const platform of platforms) upload(stack.bucket, path.join(out, PLATFORMS[platform].feed), `${RELEASES}/${PLATFORMS[platform].feed}`, CHANGING, dryRun);
  if (dryRun) return;

  // What a customer's app and browser will get, through CloudFront.
  for (const platform of platforms) {
    for (const name of [PLATFORMS[platform].files(version)[0], PLATFORMS[platform].latest.to, ...signatures]) {
      const response = await fetch(`${downloadsUrl}/${RELEASES}/${name}`, { method: "HEAD" });
      if (!response.ok) throw new Error(`${downloadsUrl}/${RELEASES}/${name} answers ${response.status}`);
    }
  }
  console.log(`Published ${PRODUCT} ${version}. Downloads (within a minute, as CloudFront caches the latest names that long):`);
  for (const platform of platforms) console.log(`  ${downloadsUrl}/${RELEASES}/${PLATFORMS[platform].latest.to}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`release: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
