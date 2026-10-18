// The release script (scripts/release.mjs): which versions it publishes over which, what it reads
// from a feed, and the order a release's files go up in. Run in plain Node, as npm run release runs it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { KEYCHAIN_HELPER_CDHASHES } from "../src/main/macSigning";

/** `expression` evaluated with release.mjs's exports in scope, in plain Node. */
function release(expression: string): unknown {
  const script = path.resolve("scripts/release.mjs");
  const code = `import(${JSON.stringify(script)}).then((r) => console.log(JSON.stringify((${expression})(r))))`;
  return JSON.parse(execFileSync(process.execPath, ["-e", code], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
}

test("a release must be a higher version than the one published", () => {
  assert.deepEqual(
    release(`(r) => [["1.0.1", "1.0.0"], ["1.0.0", "1.0.0"], ["1.0.0", "1.0.1"], ["1.10.0", "1.9.9"], ["2.0.0", "2.0.0-beta.1"], ["2.0.0-beta.1", "2.0.0"], ["2.0.0-beta.2", "2.0.0-beta.1"]].map(([a, b]) => Math.sign(r.compareVersions(a, b)))`),
    [1, 0, -1, 1, 1, -1, 1],
  );
  assert.throws(() => release(`(r) => r.compareVersions("1.0", "1.0.0")`), /isn't a version/);
});

test("each platform is built on its own system: Windows' on Windows, as elsewhere its uninstaller fails NSIS's integrity check", () => {
  assert.deepEqual(release(`(r) => [r.options([], "darwin").platforms, r.options([], "win32").platforms, r.options(["--platform", "mac"], "darwin").platforms, r.options(["--platform", "win"], "win32").platforms]`), [["mac"], ["win"], ["mac"], ["win"]]);
  assert.throws(() => release(`(r) => r.options(["--platform", "win"], "darwin")`), /The Windows build needs Windows/);
  assert.throws(() => release(`(r) => r.options([], "linux")`), /The Mac build needs a Mac/);
  assert.throws(() => release(`(r) => r.options(["--platform", "mac"], "win32")`), /The Mac build needs a Mac/);
  assert.throws(() => release(`(r) => r.options(["--platform", "all"], "darwin")`), /takes win or mac/);
});

test("it reads the version and each file's SHA-512 from a feed electron-builder wrote", () => {
  const feed = [
    "version: 1.0.1",
    "files:",
    "  - url: OneProfile-1.0.1-mac-universal.zip",
    "    sha512: ZIPSHA==",
    "    size: 10",
    "  - url: OneProfile-1.0.1-mac-universal.dmg",
    "    sha512: DMGSHA==",
    "    size: 11",
    "path: OneProfile-1.0.1-mac-universal.zip",
    "sha512: ZIPSHA==",
    "releaseDate: '2026-10-14T04:59:52.553Z'",
  ].join("\n");
  assert.deepEqual(
    release(`(r) => [r.feedVersion(${JSON.stringify(feed)}), r.feedSha512(${JSON.stringify(feed)}, "OneProfile-1.0.1-mac-universal.dmg"), r.feedSha512(${JSON.stringify(feed)}, "OneProfile-1.0.1-mac-universal.zip"), r.feedSha512(${JSON.stringify(feed)}, "missing.dmg")]`),
    ["1.0.1", "DMGSHA==", "ZIPSHA==", null],
  );
});

test("each platform's files are its version's, its feed electron-updater's, and its latest name holds 'latest' (CloudFront caches those a minute)", () => {
  const platforms = release(`(r) => Object.fromEntries(Object.entries(r.PLATFORMS).map(([k, p]) => [k, { feed: p.feed, files: p.files("1.2.3"), latest: [p.latest.from("1.2.3"), p.latest.to] }]))`) as Record<string, { feed: string; files: string[]; latest: [string, string] }>;
  assert.deepEqual(platforms.win, { feed: "latest.yml", files: ["OneProfile-1.2.3-win-x64.exe", "OneProfile-1.2.3-win-x64.exe.blockmap"], latest: ["OneProfile-1.2.3-win-x64.exe", "OneProfile-latest-win-x64.exe"] });
  assert.equal(platforms.mac?.feed, "latest-mac.yml");
  assert.ok(platforms.mac?.files.includes("OneProfile-1.2.3-mac-universal.dmg") && platforms.mac.files.includes("OneProfile-1.2.3-mac-universal.zip"));
  for (const platform of Object.values(platforms)) {
    assert.ok(platform.files.every((name) => !name.includes("latest")), "a version's files are cached long");
    assert.ok(platform.feed.includes("latest") && platform.latest[1].includes("latest"));
  }
});

test("the Mac's zip, which its app installs itself, is signed; Windows' installer, electron-updater's, isn't", () => {
  assert.deepEqual(release(`(r) => [r.PLATFORMS.mac.signed("1.2.3"), r.PLATFORMS.win.signed("1.2.3")]`), [["OneProfile-1.2.3-mac-universal.zip"], []]);
  const signed = release(`(r) => r.PLATFORMS.mac.signed("1.2.3").every((name) => r.PLATFORMS.mac.files("1.2.3").includes(name))`);
  assert.equal(signed, true, "a file the release publishes");
});

/**
 * What checkMacApp says of an app whose codesign answers as `answers` says (by the command's
 * first argument, or `display <arch>`): "ok", or the error it throws.
 */
function macCheck(answers: Record<string, string | { fails: string }>): string {
  const script = path.resolve("scripts/release.mjs");
  const run = `(...args) => { const said = ${JSON.stringify(answers)}[args[0] === "--display" ? "display " + args[2] : args.includes("-R") ? "requirement" : "verify"]; if (said && typeof said === "object") throw new Error(said.fails); return said ?? ""; }`;
  const code = `import(${JSON.stringify(script)}).then((r) => r.checkMacApp(${JSON.stringify(path.resolve("release/dev/mac-universal/OneProfile.app"))}, ${run})).then(() => console.log("ok"), (err) => console.log(err.message))`;
  return execFileSync(process.execPath, ["-e", code], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

test("a Mac app is published only signed with OneProfile's identity and with the Keychain helper every release has", () => {
  const pinned = KEYCHAIN_HELPER_CDHASHES;
  const helper = (cdhash: string) => `Executable=/x\nIdentifier=com.oneprofile.keychain\nCodeDirectory v=20500 size=280 flags=0x10000(runtime) hashes=3+2 location=embedded\nCDHash=${cdhash}\n`;
  const good = { "display arm64": helper(pinned.arm64), "display x86_64": helper(pinned.x86_64) };
  assert.equal(macCheck(good), "ok");
  assert.match(macCheck({ ...good, verify: { fails: "a sealed resource is missing or invalid" } }), /OneProfile\.app doesn't verify: a sealed resource is missing/);
  assert.match(macCheck({ ...good, requirement: { fails: "test-requirement: code failed to satisfy specified code requirement(s)" } }), /isn't signed with OneProfile's identity/);
  assert.match(macCheck({ ...good, "display x86_64": helper("0".repeat(40)) }), new RegExp(`OneProfile Keychain for x86_64 is 0{40}, not ${pinned.x86_64}: macOS would ask every user again`));
  assert.match(macCheck({ ...good, "display arm64": { fails: "code object is not signed at all" } }), /has no OneProfile Keychain for arm64: code object is not signed at all/);
});

/** What checkFuses says of a binary whose fuse wires are `wires` (each as Electron writes it: "1" on, "0" off, "r" removed): "ok", or the error it throws. */
function fuseCheck(...wires: string[]): string {
  const binary = wires.map((wire) => `junk-dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX\u0001${String.fromCharCode(wire.length)}${wire}-junk`).join("");
  const script = path.resolve("scripts/release.mjs");
  const code = `import(${JSON.stringify(script)}).then((r) => { try { r.checkFuses(${JSON.stringify(path.resolve("release/dev/win-unpacked/OneProfile.exe"))}, Buffer.from(${JSON.stringify(binary)}, "latin1")); console.log("ok"); } catch (err) { console.log(err.message); } })`;
  return execFileSync(process.execPath, ["-e", code], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

test("a customer's app can't be run as Node, with NODE_OPTIONS or under --inspect, and runs only the app.asar it was packaged with", () => {
  assert.deepEqual(release("(r) => r.FUSES"), { runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false, enableEmbeddedAsarIntegrityValidation: true, onlyLoadAppFromAsar: true });
  // Electron 44's wire: RunAsNode, cookie encryption, NODE_OPTIONS, --inspect, asar integrity, asar only, V8 snapshot, file:// privileges.
  assert.equal(fuseCheck("01001101"), "ok");
  assert.equal(fuseCheck("01001101", "00001101"), "ok", "both of the universal app's architectures");
  assert.match(fuseCheck("10110001"), /OneProfile\.exe isn't packaged with the fuses a customer's app has: runAsNode must be off, not on; enableNodeOptionsEnvironmentVariable must be off, not on; enableNodeCliInspectArguments must be off, not on; enableEmbeddedAsarIntegrityValidation must be on, not off; onlyLoadAppFromAsar must be on, not off$/);
  assert.match(fuseCheck("00001101", "10001101"), /runAsNode must be off, not on$/, "an architecture left as Electron has it");
  assert.match(fuseCheck("00r01101"), /enableNodeOptionsEnvironmentVariable must be off, not there/);
  assert.match(fuseCheck(), /has no Electron fuse wire/);
  assert.deepEqual(release(`(r) => [r.fusedBinary(${JSON.stringify(path.resolve("release/dev/mac-universal/OneProfile.app/Contents/Resources/app.asar"))}), r.fusedBinary(${JSON.stringify(path.resolve("release/prod/win-unpacked/resources/app.asar"))})]`), [
    path.resolve("release/dev/mac-universal/OneProfile.app/Contents/Frameworks/Electron Framework.framework/Electron Framework"),
    path.resolve("release/prod/win-unpacked/OneProfile.exe"),
  ]);
});

test("a release is refused for a version without its notes, which What's new shows after the update", () => {
  const script = path.resolve("scripts/release.mjs");
  const refused = (version: string) => {
    const code = `import(${JSON.stringify(script)}).then((r) => r.refuseWithoutNotes(${JSON.stringify(version)})).then(() => console.log("ok"), (err) => console.log(err.message))`;
    return execFileSync(process.execPath, ["-e", code], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  };
  const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
  assert.equal(refused(version), "ok");
  assert.equal(refused(`${version}-test.1`), "ok", "a pre-release takes its version's");
  assert.match(refused("99.0.0"), /99\.0\.0 has no notes in src\/main\/releaseNotes\.ts/);
});

/** `expression` evaluated with scripts/catalog.mjs's exports in scope, in plain Node: awaited, as some of them are async. */
function catalogScript(expression: string): unknown {
  const script = path.resolve("scripts/catalog.mjs");
  const code = `import(${JSON.stringify(script)}).then(async (c) => console.log(JSON.stringify(await (${expression})(c))))`;
  return JSON.parse(execFileSync(process.execPath, ["-e", code], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
}

test("a release refuses what holds a site recipe: a sites bundle, a source map of a site file, or a script with a site's start page", () => {
  const files = [
    { name: "dist/main.js", text: 'const x = "https://www.example.com/account/create";' },
    { name: "dist/main.js.map", text: JSON.stringify({ sources: ["../src/main/main.ts", "../src/main/sites/example-signup.ts"] }) },
    { name: "dist/sites.js", text: "module.exports = {}" },
    { name: "dist/renderer/renderer.js", text: "const y = 1;" },
    { name: "dist/preload.js.map", text: JSON.stringify({ sources: ["../src/preload/preload.ts"] }) },
  ];
  assert.deepEqual(catalogScript(`(c) => c.recipesIn(${JSON.stringify(files)}, ["https://www.example.com/account/create"])`), [
    "dist/main.js holds the site that starts at https://www.example.com/account/create",
    "dist/main.js.map maps ../src/main/sites/example-signup.ts",
    "dist/sites.js is a bundle of the sites",
  ]);
  assert.deepEqual(catalogScript(`(c) => c.recipesIn(${JSON.stringify(files.slice(3))}, ["https://www.example.com/account/create"])`), []);
  assert.throws(() => release(`(r) => r.refuseRecipes(${JSON.stringify(files)}, ["https://www.example.com/account/create"], "The build in dist/")`), /The build in dist\/ holds site recipes/);
});

test("the app is built internal unless PQ_BUILD says customer, whose main.js takes in no site file", () => {
  assert.deepEqual(catalogScript(`(c) => [c.buildMode(undefined), c.buildMode("internal"), c.buildMode("customer")]`), ["internal", "internal", "customer"]);
  assert.throws(() => catalogScript(`(c) => c.buildMode("release")`), /PQ_BUILD is one of internal, customer/);
  // The bundle build.mjs makes of src/main/main.ts, each way: the generated registry, or none in its place.
  const inputs = catalogScript(`async (c) => {
    const { build } = await import("esbuild");
    const main = (plugins) => build({ entryPoints: ["src/main/main.ts"], bundle: true, write: false, metafile: true, platform: "node", format: "cjs", external: ["electron"], logLevel: "silent", plugins });
    return [c.siteInputs((await main([c.noSites])).metafile).length, c.siteInputs((await main([])).metafile).length];
  }`) as [number, number];
  assert.equal(inputs[0], 0, "a customer build holds no site");
  assert.ok(inputs[1] > 100, "an internal build holds every site");
});

test("only an internal build carries the health check's test address: a customer's main and sidebar have none", () => {
  const found = catalogScript(`async (c) => {
    const { build } = await import("esbuild");
    const backend = { environment: "dev", endpoints: null };
    const bundle = async (entry, platform, define) => (await build({ entryPoints: [entry], bundle: true, write: false, platform, format: platform === "node" ? "cjs" : "iife", external: ["electron"], logLevel: "silent", define, plugins: define?.__PQ_BUILD__ === '"customer"' ? [c.noSites] : [] })).outputFiles[0].text;
    const has = (text) => text.includes(c.HEALTH_EMAIL);
    return {
      customerMain: has(await bundle("src/main/main.ts", "node", c.mainDefines("customer", backend))),
      internalMain: has(await bundle("src/main/main.ts", "node", c.mainDefines("internal", backend))),
      sidebar: has(await bundle("src/renderer/renderer.ts", "browser")),
    };
  }`);
  assert.deepEqual(found, { customerMain: false, internalMain: true, sidebar: false });
});

test("a catalog is the sites bundle and its manifest: every site file, run as a registry, versioned by its build time and content", () => {
  const built = catalogScript(`async (c) => {
    const { code, manifest, manifestText } = await c.buildCatalog("dev", new Date("2026-10-14T11:00:00Z"));
    const module = { exports: {} };
    new Function("module", "exports", "require", code.toString("utf8"))(module, module.exports, require);
    return { manifest, signedText: JSON.parse(manifestText).version === manifest.version, size: code.length, files: module.exports.siteFiles.map(([file]) => file) };
  }`) as { manifest: Record<string, unknown>; signedText: boolean; size: number; files: string[] };
  const files = readdirSync("src/main/sites").filter((name) => name.endsWith(".ts")).sort();
  assert.deepEqual(built.files, files);
  assert.equal(built.manifest.sites, files.length);
  assert.equal(built.manifest.size, built.size);
  assert.equal(built.manifest.environment, "dev");
  assert.match(String(built.manifest.version), /^20261014T110000Z-[0-9a-f]{12}$/);
  assert.ok(built.signedText);
});
