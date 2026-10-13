import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * The temp folders runs make for themselves: --isolated's userData (a profile copy and fresh
 * browser storage, which grows to tens of megabytes a run) and --snapshot's. Thousands left
 * behind by parallel test runs once filled the disk.
 */
export const RUN_FOLDERS = /^prequal-(isolated|snapshot)-/;

/** What an isolated run leaves in its folder when it ends: what its log points to, a few small files. */
export const KEPT = ["page-shapes", "explore", "dumps", "blocked-hosts"];

/** The file naming the process that holds a run folder. */
const HOLDER = "run.pid";

/** How old a run folder no process holds may get before a run's start removes it. */
export const STALE_MS = 24 * 60 * 60_000;

/** Makes a run folder in `temp`, held by this process until it ends. */
export function makeRunFolder(temp: string, prefix: "prequal-isolated-" | "prequal-snapshot-"): string {
  const dir = mkdtempSync(path.join(temp, prefix));
  writeFileSync(path.join(dir, HOLDER), String(process.pid));
  return dir;
}

/**
 * Removes what is in `dir` but `kept` (all of it, and the folder, when nothing is kept) once
 * process `pid` has ended: plain Node, as Electron runs it with ELECTRON_RUN_AS_NODE, for Windows,
 * which has no /bin/sh. Retried a while, as Windows removes no file a process still has open.
 */
const CLEANER = `
const fs = require("fs");
const path = require("path");
const [dir, pid, kept] = process.argv.slice(1);
const alive = () => { try { process.kill(Number(pid), 0); return true; } catch (err) { return err.code === "EPERM"; } };
(function wait() {
  if (alive()) return void setTimeout(wait, 200);
  try {
    for (const name of fs.readdirSync(dir)) if (!JSON.parse(kept).includes(name)) fs.rmSync(path.join(dir, name), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    if (!fs.readdirSync(dir).length) fs.rmdirSync(dir);
  } catch {}
})();
`;

/**
 * Empties a run folder as its run ends: everything but what its log points to (KEPT), or with
 * `all`, the folder itself. Never throws: it runs as the process exits. Chromium writes its
 * "Local State" there once more after that, so with `afterExit` a detached process does it again
 * once this one (`pid`) is gone; on Windows, where this process's own open files can't be removed,
 * only that one does it.
 */
export function endRunFolder(dir: string, all = false, afterExit = false, platform = process.platform, pid = process.pid): void {
  if (afterExit) {
    try {
      if (platform === "win32") {
        const env = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
        spawn(process.execPath, ["-e", CLEANER, dir, String(pid), JSON.stringify(all ? [] : KEPT)], { detached: true, stdio: "ignore", windowsHide: true, env }).unref();
        return;
      }
      const keep = all ? "" : KEPT.map((name) => ` ! -name '${name}'`).join("");
      const script = `while kill -0 ${pid} 2>/dev/null; do sleep 0.2; done; find "$0" -mindepth 1 -maxdepth 1${keep} -exec rm -rf {} +; rmdir "$0" 2>/dev/null; true`;
      spawn("/bin/sh", ["-c", script, dir], { detached: true, stdio: "ignore" }).unref();
    } catch (err) {
      console.error(`Could not start removing the run folder ${dir}`, err);
    }
  }
  try {
    if (all) {
      rmSync(dir, { recursive: true, force: true });
      return;
    }
    for (const name of readdirSync(dir)) if (!KEPT.includes(name)) rmSync(path.join(dir, name), { recursive: true, force: true });
    // A folder with nothing kept goes too.
    if (!readdirSync(dir).length) rmSync(dir, { recursive: true, force: true });
  } catch (err) {
    console.error(`Could not remove the run folder ${dir}`, err);
  }
}

/** Whether a process with this id is running. */
export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM: it runs, as another user.
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Removes the run folders in `temp` older than STALE_MS that no running process holds: those of
 * runs that ended without emptying them (killed, or from before they did). Returns how many.
 */
export function sweepRunFolders(temp: string, now = Date.now(), alive = processAlive): number {
  let removed = 0;
  let names: string[];
  try {
    names = readdirSync(temp).filter((name) => RUN_FOLDERS.test(name));
  } catch {
    return 0;
  }
  for (const name of names) {
    const dir = path.join(temp, name);
    try {
      const stat = statSync(dir);
      if (!stat.isDirectory() || now - stat.mtimeMs < STALE_MS) continue;
      const holder = path.join(dir, HOLDER);
      const pid = existsSync(holder) ? Number(readFileSync(holder, "utf8")) : NaN;
      if (pid > 0 && pid !== process.pid && alive(pid)) continue;
      rmSync(dir, { recursive: true, force: true });
      removed++;
    } catch (err) {
      console.error(`Could not remove the stale run folder ${dir}`, err);
    }
  }
  return removed;
}
