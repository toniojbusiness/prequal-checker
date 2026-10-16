// Each environment's own data folder (src/main/dataFolder.ts): prod's the product's name, dev's
// and staging's suffixed; the folder every build shared before copied once into dev's (and into
// staging's or prod's only where that environment alone was signed in there), without a running
// process's presence or Chromium's caches, and left as it was; a copy that fails leaves nothing
// half made and uses the shared folder for that start.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { dataFolderName, LEGACY_FOLDER, openDataFolder } from "../src/main/dataFolder";

const DEV_POOL = "us-east-1_Dev";
const PROD_POOL = "us-east-1_Prod";
const STAGING_POOL = "us-east-1_Staging";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    chmodRecursive(dir);
    rmSync(dir, { recursive: true, force: true });
  }
});

function chmodRecursive(dir: string): void {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir, { recursive: true }) as string[]) {
    try {
      chmodSync(path.join(dir, name), 0o700);
    } catch {
      // A symlink to nowhere.
    }
  }
}

/** An appData folder holding the shared folder as a computer that ran dev builds and the prod app has it, signed in to `pools`. */
function appData(pools: string[]): { root: string; legacy: string } {
  const root = mkdtempSync(path.join(tmpdir(), "pq-data-folder-"));
  dirs.push(root);
  const legacy = path.join(root, LEGACY_FOLDER);
  mkdirSync(path.join(legacy, "profiles", "abc123"), { recursive: true });
  writeFileSync(path.join(legacy, "auth.json"), JSON.stringify({ format: 1, pools: Object.fromEntries(pools.map((pool) => [pool, "c2VhbGVk"])) }));
  writeFileSync(path.join(legacy, "profiles.bin"), "sealed index");
  writeFileSync(path.join(legacy, "profiles", "abc123", "profile.bin"), "sealed profile");
  writeFileSync(path.join(legacy, "access-check.bin"), "sealed answer");
  mkdirSync(path.join(legacy, "Partitions", "profile-default", "Cache"), { recursive: true });
  writeFileSync(path.join(legacy, "Partitions", "profile-default", "Cookies"), "cookies");
  writeFileSync(path.join(legacy, "Partitions", "profile-default", "Cache", "data_0"), "cached page");
  mkdirSync(path.join(legacy, "Code Cache", "js"), { recursive: true });
  writeFileSync(path.join(legacy, "Code Cache", "js", "index"), "cached code");
  writeFileSync(path.join(legacy, "background-runner.json"), JSON.stringify({ pid: process.pid }));
  writeFileSync(path.join(legacy, "DevToolsActivePort"), "9222");
  symlinkSync("host-12345", path.join(legacy, "SingletonLock"));
  return { root, legacy };
}

const quiet = () => undefined;

test("prod's folder is the product's name, dev's and staging's say which they are, and a bundle naming none is a development build's", () => {
  assert.equal(dataFolderName("OneProfile", "prod"), "OneProfile");
  assert.equal(dataFolderName("OneProfile", "staging"), "OneProfile Staging");
  assert.equal(dataFolderName("OneProfile", "dev"), "OneProfile Dev");
  assert.equal(dataFolderName("OneProfile", null), "OneProfile Dev");
});

test("dev's first start copies the shared folder into its own, without a process's presence or Chromium's caches, and leaves the shared one as it was", () => {
  const { root, legacy } = appData([DEV_POOL, PROD_POOL]);
  const before = snapshot(legacy);
  const lines: string[] = [];
  const folder = openDataFolder(root, "OneProfile", "dev", DEV_POOL, (line) => lines.push(line));
  assert.equal(folder, path.join(root, "OneProfile Dev"));
  assert.equal(readFileSync(path.join(folder, "profiles", "abc123", "profile.bin"), "utf8"), "sealed profile");
  assert.equal(readFileSync(path.join(folder, "profiles.bin"), "utf8"), "sealed index");
  assert.equal(readFileSync(path.join(folder, "auth.json"), "utf8"), readFileSync(path.join(legacy, "auth.json"), "utf8"));
  assert.equal(readFileSync(path.join(folder, "access-check.bin"), "utf8"), "sealed answer");
  assert.equal(readFileSync(path.join(folder, "Partitions", "profile-default", "Cookies"), "utf8"), "cookies", "the sites' sessions go too");
  for (const left of ["background-runner.json", "DevToolsActivePort", "SingletonLock", "Code Cache", path.join("Partitions", "profile-default", "Cache")]) {
    assert.ok(!existsSync(path.join(folder, left)), `${left} isn't copied`);
  }
  assert.deepEqual(snapshot(legacy), before, "the shared folder is as it was");
  assert.deepEqual(readdirSync(root).sort(), ["OneProfile Dev", LEGACY_FOLDER], "nothing half made beside it");
  assert.equal(lines.length, 1);
  assert.match(lines[0]!, /^DATA copied /);
});

test("the copy is made once: later starts use dev's own folder as it is", () => {
  const { root, legacy } = appData([DEV_POOL]);
  const folder = openDataFolder(root, "OneProfile", "dev", DEV_POOL, quiet);
  writeFileSync(path.join(folder, "profiles.bin"), "dev's own, since");
  writeFileSync(path.join(legacy, "profiles.bin"), "an older build's, since");
  assert.equal(openDataFolder(root, "OneProfile", "dev", DEV_POOL, quiet), folder);
  assert.equal(readFileSync(path.join(folder, "profiles.bin"), "utf8"), "dev's own, since");
});

test("prod starts clean where the shared folder was signed in to another environment too, and staging where it wasn't signed in there", () => {
  const { root } = appData([DEV_POOL, PROD_POOL]);
  assert.equal(openDataFolder(root, "OneProfile", "prod", PROD_POOL, quiet), path.join(root, "OneProfile"));
  assert.equal(openDataFolder(root, "OneProfile", "staging", STAGING_POOL, quiet), path.join(root, "OneProfile Staging"));
  assert.deepEqual(readdirSync(root), [LEGACY_FOLDER], "nothing copied: Electron makes each folder, empty");
});

test("a customer's folder, signed in to prod alone, is copied into prod's, and not into staging's or one with no sign-in", () => {
  const { root } = appData([PROD_POOL]);
  assert.equal(openDataFolder(root, "OneProfile", "staging", STAGING_POOL, quiet), path.join(root, "OneProfile Staging"));
  assert.ok(!existsSync(path.join(root, "OneProfile Staging")));
  const folder = openDataFolder(root, "OneProfile", "prod", PROD_POOL, quiet);
  assert.equal(readFileSync(path.join(folder, "profiles", "abc123", "profile.bin"), "utf8"), "sealed profile");
  const none = appData([]);
  assert.equal(openDataFolder(none.root, "OneProfile", "prod", PROD_POOL, quiet), path.join(none.root, "OneProfile"));
  assert.ok(!existsSync(path.join(none.root, "OneProfile")));
  assert.equal(openDataFolder(none.root, "OneProfile", "prod", null, quiet), path.join(none.root, "OneProfile"), "a build with no backend");
});

test("with no shared folder, each environment's own is used, and nothing is made", () => {
  const root = mkdtempSync(path.join(tmpdir(), "pq-data-folder-"));
  dirs.push(root);
  assert.equal(openDataFolder(root, "OneProfile", "dev", DEV_POOL, quiet), path.join(root, "OneProfile Dev"));
  assert.deepEqual(readdirSync(root), []);
});

test("a copy that fails leaves nothing half made, and the shared folder is used where it is until a start copies it", () => {
  const { root, legacy } = appData([DEV_POOL]);
  const unreadable = path.join(legacy, "profiles", "abc123", "profile.bin");
  chmodSync(unreadable, 0o000);
  // A copy a process that's gone left half done.
  mkdirSync(path.join(root, "OneProfile Dev.copying-999999999"));
  const lines: string[] = [];
  assert.equal(openDataFolder(root, "OneProfile", "dev", DEV_POOL, (line) => lines.push(line)), legacy);
  assert.deepEqual(readdirSync(root), [LEGACY_FOLDER]);
  assert.match(lines[0]!, /^DATA couldn't copy /);
  chmodSync(unreadable, 0o600);
  const folder = openDataFolder(root, "OneProfile", "dev", DEV_POOL, quiet);
  assert.equal(folder, path.join(root, "OneProfile Dev"));
  assert.equal(readFileSync(path.join(folder, "profiles", "abc123", "profile.bin"), "utf8"), "sealed profile");
});

/** Every file under `dir` and what it holds (a symlink, where it points). */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of (readdirSync(dir, { recursive: true }) as string[]).sort()) {
    const file = path.join(dir, name);
    try {
      out[name] = readFileSync(file, "utf8");
    } catch {
      out[name] = "(not a file)";
    }
  }
  return out;
}
