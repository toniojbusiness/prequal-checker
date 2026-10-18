// A Mac's updates installed by the app itself (src/main/macUpdates.ts, src/main/updateSignature.ts):
// where a copy can replace itself, the release's signature of a download, the download's checks
// against a feed served on this computer (its SHA-512, its signature, the app in it and its code
// signature), the swap SWAP makes once the app has quit, and a swap that fails putting the old copy
// back. The bundles are small ones made here, ad-hoc signed as a release's app is.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { verifiedManifest } from "../src/main/catalog";
import { APP_REQUIREMENT } from "../src/main/macSigning";
import { bundleOf, MacSwapUpdater, SWAP, type Swap, swapBlocker } from "../src/main/macUpdates";
import { checkStatement, signedStatement, updateStatement, verifiedStatement } from "../src/main/updateSignature";
import { type FeedInfo, UpdateRefused } from "../src/main/updates";
import { bundle, environmentKey, releaseSignature, sha512, signWith as signedWith, zipOf } from "./macBundle";

const mac = process.platform === "darwin";
const dir = mkdtempSync(path.join(tmpdir(), "prequal-mac-updates-"));
after(() => rmSync(dir, { recursive: true, force: true }));

/** The environment's key, made up. */
const keys = environmentKey();
const PUBLIC_KEY = keys.publicKey;
const signWith = (text: string, key = keys.privateKey) => signedWith(text, key);

test("the bundle a copy runs from is the .app its executable is in", () => {
  assert.equal(bundleOf("/Applications/OneProfile.app/Contents/MacOS/OneProfile"), "/Applications/OneProfile.app");
  assert.equal(bundleOf("/Users/a/Applications/My Tools/OneProfile.app/Contents/MacOS/OneProfile"), "/Users/a/Applications/My Tools/OneProfile.app");
  assert.equal(bundleOf("/usr/local/bin/OneProfile"), null);
  assert.equal(bundleOf("/Applications/OneProfile.app/Contents/Frameworks/OneProfile"), null);
});

test("a copy replaces itself only from a folder this account can change: not from the disk image, a translocated copy, or a folder it can't write", () => {
  const all = () => true;
  assert.equal(swapBlocker("/Applications/OneProfile.app", all), null);
  assert.equal(swapBlocker("/Users/a/Applications/OneProfile.app", all), null);
  assert.equal(swapBlocker("/Volumes/External/Apps/OneProfile.app", all), null, "a disk this account can write");
  assert.match(swapBlocker("/Volumes/OneProfile 1.2.8-universal/OneProfile.app", () => false) ?? "", /runs from its disk image: drag OneProfile to Applications/);
  assert.match(swapBlocker("/private/var/folders/xy/T/AppTranslocation/0B6E/d/OneProfile.app", all) ?? "", /where macOS opened OneProfile from: move OneProfile to Applications/);
  assert.equal(swapBlocker("/Applications/OneProfile.app", (file) => file !== "/Applications"), "It can't install itself: this account can't change /Applications.");
  assert.match(swapBlocker("/Applications/OneProfile.app", (file) => file !== "/Applications/OneProfile.app") ?? "", /can't change \/Applications/);
  assert.match(swapBlocker(null, all) ?? "", /isn't running as an app/);
});

const fields = { platform: "mac", version: "1.2.9", file: "OneProfile-1.2.9-mac-universal.zip", size: 1234, sha512: "c2hhNTEy" };
const signed = (statement = updateStatement({ environment: "prod", ...fields }), key = keys.privateKey) => signedStatement(statement, signWith(statement, key));

test("a release's signature verifies against the environment's key, and names the very file downloaded", () => {
  const statement = verifiedStatement(signed(), PUBLIC_KEY, "prod");
  assert.deepEqual(statement, { kind: "oneprofile-update", environment: "prod", ...fields });
  checkStatement(statement, fields);
  for (const [field, value, says] of [["version", "1.2.10", "another version"], ["file", "OneProfile-1.2.9-mac-universal.dmg", "another file name"], ["size", 1235, "another size"], ["sha512", "b3RoZXI=", "another SHA-512"], ["platform", "win", "another platform"]] as const) {
    assert.throws(() => checkStatement(statement, { ...fields, [field]: value }), (err) => err instanceof UpdateRefused && err.message === `its signature is of another file (${says})`, field);
  }
});

test("a signature is refused when another key made it, it is of another environment, or it isn't an update's", () => {
  const refused = (text: string, pattern: RegExp, environment = "prod") => assert.throws(() => verifiedStatement(text, PUBLIC_KEY, environment), (err) => err instanceof UpdateRefused && pattern.test(err.message));
  refused(signed(undefined, generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey), /doesn't verify/);
  refused(signed(), /staging's|prod's, not staging's/, "staging");
  const statement = updateStatement({ environment: "prod", ...fields });
  refused(signedStatement(statement.replace("1.2.9", "1.3.0"), signWith(statement)), /doesn't verify/);
  refused("not json", /can't be read/);
  refused(JSON.stringify({ statement }), /can't be read/);
  // The same key signs the catalog: a catalog's manifest is no update, and an update's statement no catalog.
  const manifest = JSON.stringify({ format: 1, version: "20261014T153012Z-3fa9c2b41d07", environment: "prod", builtAt: "2026-10-14T15:30:12Z", sha256: "a".repeat(64), size: 10, sites: 1 });
  refused(signedStatement(manifest, signWith(manifest)), /something other than an update/);
  assert.throws(() => verifiedManifest(statement, signWith(statement), PUBLIC_KEY, "prod"), /version of the right shape|format/);
});

/** electron-updater's MacUpdater as MacSwapUpdater uses it: a check that finds `info`. */
class FakeChecker extends EventEmitter {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  info: FeedInfo | null = null;
  async checkForUpdates(): Promise<null> {
    if (this.info) this.emit("update-available", this.info);
    else this.emit("update-not-available");
    return null;
  }
}

/** The feed's folder, served here as CloudFront serves releases/: a file there or 404. */
const releases = path.join(dir, "releases");
let feedUrl = "";
const server = createServer((req, res) => {
  // A connection per request: fetch reuses an idle one, and on a busy machine the server can close
  // it for its keep-alive timeout as the next request goes out on it (ECONNRESET).
  res.setHeader("Connection", "close");
  const file = path.join(releases, decodeURIComponent(new URL(req.url ?? "/", "http://127.0.0.1").pathname.replace(/^\/releases\//, "")));
  if (!file.startsWith(releases) || !existsSync(file)) return void res.writeHead(404).end();
  res.writeHead(200).end(readFileSync(file));
});
before(async () => {
  mkdirSync(releases, { recursive: true });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  feedUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/releases`;
});
after(() => server.close());

/** A release of `app` as `version` in the feed's folder: its zip, its signature (unless `signature` is false) and the feed's line of it. */
function publish(app: string, version: string, options: { signature?: boolean | string; sha512?: string; environment?: string } = {}): FeedInfo {
  const file = `OneProfile-${version}-mac-universal.zip`;
  const bytes = zipOf(app, path.join(releases, file));
  rmSync(path.join(releases, `${file}.sig`), { force: true });
  if (options.signature !== false) writeFileSync(path.join(releases, `${file}.sig`), typeof options.signature === "string" ? options.signature : releaseSignature(bytes, file, version, options.environment ?? "dev", keys.privateKey));
  return { version, files: [{ url: file, sha512: options.sha512 ?? sha512(bytes), size: bytes.length }] };
}

/**
 * A MacSwapUpdater of the copy installed in a folder of its own, at 1.2.8, with what it did. The
 * bundles here are ad-hoc signed, so the signature required of an update is the bundle id alone
 * but where a test asks for OneProfile's own (macSigning.ts' APP_REQUIREMENT).
 */
function installed(name: string, requirement = 'identifier "com.oneprofile.app"') {
  const folder = path.join(dir, name, "Applications");
  mkdirSync(folder, { recursive: true });
  const app = bundle(folder, "1.2.8");
  const checker = new FakeChecker();
  const events: string[] = [];
  const errors: Error[] = [];
  const swaps: Swap[] = [];
  let quits = 0;
  let quitting: (() => void) | null = null;
  const updater = new MacSwapUpdater({
    checker,
    feedUrl,
    execPath: path.join(app, "Contents", "MacOS", "OneProfile"),
    environment: "dev",
    publicKey: PUBLIC_KEY,
    requirement,
    workDir: path.join(dir, name, "work"),
    log: () => {},
    startSwap: (swap) => swaps.push(swap),
    quit: () => quits++,
    onQuit: (listener) => (quitting = listener),
    pid: 4242,
    argv: ["--a", "b c"],
  });
  for (const event of ["update-available", "update-not-available", "update-downloaded"]) updater.on(event as "update-available", () => events.push(event));
  updater.on("error", (err) => errors.push(err));
  return { app, folder, checker, updater, events, errors, swaps, quits: () => quits, quit: () => quitting?.() };
}

/** What a check of `info` came to: the download's promise settled. */
async function checked(subject: ReturnType<typeof installed>, info: FeedInfo): Promise<void> {
  subject.checker.info = info;
  const result = await subject.updater.checkForUpdates();
  await result?.downloadPromise?.catch(() => undefined);
}

test("a newer version is downloaded, its SHA-512 and signature checked, unpacked and its app checked, then swapped in once the app quits", { skip: !mac }, async () => {
  const subject = installed("good");
  assert.equal(subject.checker.autoDownload, false, "electron-updater downloads nothing itself");
  await checked(subject, publish(bundle(path.join(dir, "build-good"), "1.2.9"), "1.2.9"));
  assert.deepEqual(subject.errors.map(String), []);
  assert.deepEqual(subject.events, ["update-available", "update-downloaded"]);
  // Nothing is swapped until asked: Restart to update, then quitting.
  assert.equal(subject.swaps.length, 0);
  subject.updater.quitAndInstall(true, true);
  assert.equal(subject.quits(), 1);
  const [swap] = subject.swaps;
  assert.ok(swap);
  assert.deepEqual({ ...swap, staged: path.basename(swap.staged) }, { pid: 4242, target: subject.app, staged: "OneProfile.app", backup: path.join(subject.folder, ".OneProfile.app.previous"), relaunch: true, executable: "OneProfile", argv: ["--a", "b c"] });
  assert.equal(execFileSync("/usr/bin/plutil", ["-extract", "CFBundleShortVersionString", "raw", "-o", "-", path.join(swap.staged, "Contents", "Info.plist")], { encoding: "utf8" }).trim(), "1.2.9");
  // Once a launch: quitting after starts no second swap.
  subject.updater.quitAndInstall(true, true);
  subject.quit();
  assert.equal(subject.swaps.length, 1);
  assert.equal(subject.quits(), 1);
});

test("quitting installs a downloaded update, without opening it; with none downloaded, quitting does nothing", { skip: !mac }, async () => {
  const subject = installed("quit");
  subject.quit();
  assert.equal(subject.swaps.length, 0);
  await checked(subject, publish(bundle(path.join(dir, "build-quit"), "1.2.9"), "1.2.9"));
  subject.quit();
  assert.equal(subject.swaps[0]?.relaunch, false);
  assert.equal(subject.quits(), 0, "the app is quitting already");
});

test("a download that doesn't check out is refused, and nothing is staged to swap in", { skip: !mac }, async () => {
  const refusal = async (name: string, info: (build: string) => FeedInfo, pattern: RegExp, requirement?: string) => {
    const subject = installed(`refused-${name}`, requirement);
    await checked(subject, info(path.join(dir, `build-${name}`)));
    assert.equal(subject.errors.length, 1, name);
    assert.ok(subject.errors[0] instanceof UpdateRefused, `${name}: ${subject.errors[0]}`);
    assert.match(subject.errors[0].message, pattern, name);
    assert.deepEqual(subject.events, ["update-available"], name);
    subject.updater.quitAndInstall(true, true);
    subject.quit();
    assert.deepEqual(subject.swaps, [], `${name}: nothing to swap in`);
    assert.equal(subject.quits(), 0, `${name}: no restart`);
    assert.ok(!existsSync(path.join(dir, `refused-${name}`, "work")), `${name}: nothing of the download kept`);
  };
  await refusal("checksum", (at) => publish(bundle(at, "1.2.9"), "1.2.9", { sha512: sha512(Buffer.from("another file")) }), /doesn't match the feed's SHA-512/);
  await refusal("unsigned", (at) => publish(bundle(at, "1.2.9"), "1.2.9", { signature: false }), /has no signature/);
  await refusal("forged", (at) => publish(bundle(at, "1.2.9"), "1.2.9", { signature: signed() }), /signature is prod's, not dev's/);
  await refusal("other-key", (at) => {
    const info = publish(bundle(at, "1.2.9"), "1.2.9");
    const statement = JSON.parse(readFileSync(path.join(releases, "OneProfile-1.2.9-mac-universal.zip.sig"), "utf8")).statement as string;
    writeFileSync(path.join(releases, "OneProfile-1.2.9-mac-universal.zip.sig"), signedStatement(statement, signWith(statement, generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey)));
    return info;
  }, /signature doesn't verify/);
  await refusal("another-file", (at) => {
    // The signature of the release before, put beside this one's zip.
    publish(bundle(path.join(at, "before"), "1.2.9", "com.oneprofile.app", "before"), "1.2.9");
    const before = readFileSync(path.join(releases, "OneProfile-1.2.9-mac-universal.zip.sig"), "utf8");
    return publish(bundle(path.join(at, "now"), "1.2.9", "com.oneprofile.app", "now"), "1.2.9", { signature: before });
  }, /its signature is of another file/);
  await refusal("another-app", (at) => publish(bundle(at, "1.2.9", "com.example.other"), "1.2.9"), /its app is com\.example\.other, not com\.oneprofile\.app/);
  await refusal("another-version", (at) => {
    const info = publish(bundle(at, "1.2.9"), "1.2.9");
    return { ...info, version: "1.3.0" };
  }, /its signature is of another file \(another version\)/);
  await refusal("changed-after-signing", (at) => {
    // A file of the app changed after its code signature was made: the release signs what it is given.
    const app = bundle(at, "1.2.9");
    writeFileSync(path.join(app, "Contents", "MacOS", "OneProfile"), "#!/bin/sh\necho changed\n");
    return publish(app, "1.2.9");
  }, /code signature doesn't verify/);
  // An app not signed with OneProfile's certificate, as every version before it was (ad-hoc), from the first version that is.
  await refusal("not-oneprofile-signed", (at) => publish(bundle(at, "1.2.9"), "1.2.9"), /isn't signed with OneProfile's identity/, APP_REQUIREMENT);
  await refusal("not-in-feed-folder", () => ({ version: "1.2.9", files: [{ url: "https://example.com/OneProfile-1.2.9-mac-universal.zip", sha512: "x", size: 1 }] }), /isn't one of its own files/);
});

test("a download that fails (the feed's server gone) is an error to try again at the next check, not a refusal", { skip: !mac }, async () => {
  const subject = installed("offline");
  await checked(subject, { version: "1.2.9", files: [{ url: "OneProfile-1.2.9-missing.zip", sha512: "x", size: 10 }] });
  assert.equal(subject.errors.length, 1);
  assert.ok(!(subject.errors[0] instanceof UpdateRefused), String(subject.errors[0]));
  assert.match(subject.errors[0]!.message, /answered 404/);
});

/** SWAP run for real: `target` swapped for `staged` once process `pid` ends. */
function runSwap(swap: Omit<Swap, "executable"> & { executable?: string }): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("/bin/sh", ["-c", SWAP, "swap", String(swap.pid), swap.target, swap.staged, swap.backup, swap.relaunch ? "1" : "0", swap.executable ?? "OneProfile", ...swap.argv], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (out += chunk));
    child.on("error", reject);
    child.on("exit", () => resolve(out));
  });
}

/** Waits for `file`, which a relaunched copy writes. */
async function opened(file: string): Promise<string> {
  for (let waited = 0; waited < 5000; waited += 50) {
    if (existsSync(file)) return readFileSync(file, "utf8").trim();
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`${file} was never written`);
}

test("SWAP waits for the app to end, swaps the new copy in for the old one, and opens it with the app's arguments", { skip: !mac }, async () => {
  const folder = path.join(dir, "swap", "Applications");
  mkdirSync(folder, { recursive: true });
  const target = bundle(folder, "1.2.8");
  const staged = bundle(path.join(dir, "swap", "staged"), "1.2.9");
  const app = spawn("/bin/sleep", ["0.5"]);
  const started = Date.now();
  const said = await runSwap({ pid: app.pid!, target, staged, backup: path.join(folder, ".OneProfile.app.previous"), relaunch: true, argv: ["--use-mock-keychain", "two words"] });
  assert.ok(Date.now() - started >= 400, "not before the app ended");
  assert.match(said, /Update: installed .*OneProfile\.app/);
  assert.equal(execFileSync("/usr/bin/plutil", ["-extract", "CFBundleShortVersionString", "raw", "-o", "-", path.join(target, "Contents", "Info.plist")], { encoding: "utf8" }).trim(), "1.2.9");
  assert.ok(!existsSync(staged), "moved, not copied");
  assert.ok(!existsSync(path.join(folder, ".OneProfile.app.previous")), "the old copy removed");
  assert.equal(await opened(path.join(folder, "opened.txt")), "1.2.9 --use-mock-keychain two words");
});

test("SWAP puts the old copy back when the new one can't be moved in, and after a quit opens nothing", { skip: !mac }, async () => {
  const folder = path.join(dir, "swap-fails", "Applications");
  mkdirSync(folder, { recursive: true });
  const target = bundle(folder, "1.2.8");
  const said = await runSwap({ pid: 999_999, target, staged: path.join(dir, "swap-fails", "gone.app"), backup: path.join(folder, ".OneProfile.app.previous"), relaunch: false, argv: [] });
  assert.match(said, /the update couldn't be moved to .*, so the version it was is back/);
  assert.equal(execFileSync("/usr/bin/plutil", ["-extract", "CFBundleShortVersionString", "raw", "-o", "-", path.join(target, "Contents", "Info.plist")], { encoding: "utf8" }).trim(), "1.2.8");
  assert.ok(!existsSync(path.join(folder, ".OneProfile.app.previous")));
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.ok(!existsSync(path.join(folder, "opened.txt")), "nothing opened after a quit");
});
