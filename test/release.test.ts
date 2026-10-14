// The release script (scripts/release.mjs): which versions it publishes over which, what it reads
// from a feed, and the order a release's files go up in. Run in plain Node, as npm run release runs it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";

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
