// Proves on a real Windows runner that the fuse-safe run-folder cleaner works: the command
// src/main/isolated.ts's windowsCleaner emits (Windows PowerShell, since a customer build can't be
// run as Node any more) empties a run folder of all but its kept names once the process holding it
// has ended, and removes a folder with nothing kept. The old cleaner ran the app as Node
// (ELECTRON_RUN_AS_NODE), which a fused customer build refuses; this is the replacement, run here as
// the app runs it: spawn(command, args). Run by .github/workflows/windows-installer.yml (cleaner
// job) on windows-latest; isolated.ts is bundled to isolated-bundle.mjs first. Exits non-zero on any
// mismatch. No app, no sign-in, no keychain - so it is reliable, unlike --snapshot, which is an
// internal-build tool that loops forever waiting for a site row a signed-out customer build never
// shows.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const { windowsCleaner, KEPT } = await import(pathToFileURL(path.resolve("isolated-bundle.mjs")).href);

/** A run folder as a run leaves it: browser storage and a profile copy to remove, page shapes to keep. */
function filled() {
  const dir = mkdtempSync(path.join(tmpdir(), "prequal-isolated-"));
  for (const sub of ["Partitions/abc", "page-shapes/chase", "dumps"]) mkdirSync(path.join(dir, sub), { recursive: true });
  writeFileSync(path.join(dir, "Partitions/abc/data"), "x".repeat(1000));
  writeFileSync(path.join(dir, "Local State"), "{}");
  writeFileSync(path.join(dir, "run.pid"), "1");
  writeFileSync(path.join(dir, "page-shapes/chase/1.json"), "{}");
  return dir;
}

/** A process that lives `ms` then exits, so the cleaner's Wait-Process has a real pid to wait on. */
function holder(ms) {
  const child = spawn(process.execPath, ["-e", `setTimeout(() => {}, ${ms})`], { stdio: "ignore" });
  return child.pid;
}

/** Runs windowsCleaner's command and waits for it to finish (it waits for the pid first, then removes). */
function clean(dir, pid, kept) {
  const [command, args] = windowsCleaner(dir, pid, kept);
  const result = spawnSync(command, args, { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`cleaner exited ${result.status}: ${result.stderr}`);
}

console.log(`platform ${process.platform}, KEPT ${JSON.stringify(KEPT)}`);
if (process.platform !== "win32") {
  console.log("not Windows: windowsCleaner's command is PowerShell, so this runs on Windows only");
  process.exit(0);
}

// An isolated run's folder keeps only its page shapes once the holder has ended; everything else goes.
const kept = filled();
clean(kept, holder(600), KEPT);
assert.ok(existsSync(kept), "the folder stays while it still has a kept name in it");
assert.deepEqual(readdirSync(kept).sort(), ["dumps", "page-shapes"].sort(), `only the kept names remain: ${readdirSync(kept)}`);

// A folder with nothing kept goes whole (a snapshot's, or an isolated run that keeps nothing).
const whole = filled();
clean(whole, holder(600), []);
assert.equal(existsSync(whole), false, "a folder with nothing kept is removed");

console.log("OK: the fuse-safe PowerShell cleaner empties a run folder to its kept names and removes an empty one");
