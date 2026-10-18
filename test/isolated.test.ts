// The temp folders --isolated and --snapshot runs make: emptied as they end, and swept once stale.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { endRunFolder, KEPT, makeRunFolder, STALE_MS, sweepRunFolders, windowsCleaner } from "../src/main/isolated";

function withTemp(body: (temp: string) => void): void {
  const temp = mkdtempSync(path.join(tmpdir(), "pq-runfolders-"));
  try {
    body(temp);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

/** A run folder as a run leaves it: browser storage, a profile copy and page shapes. */
function filled(temp: string): string {
  const dir = makeRunFolder(temp, "prequal-isolated-");
  for (const sub of ["Partitions/abc/Cache", "profiles/p1", "page-shapes/chase/1"]) mkdirSync(path.join(dir, sub), { recursive: true });
  writeFileSync(path.join(dir, "Partitions/abc/Cache/data"), "x".repeat(1000));
  writeFileSync(path.join(dir, "profiles.bin"), "secret");
  writeFileSync(path.join(dir, "page-shapes/chase/1/page-1.json"), "{}");
  return dir;
}

/** Makes a folder look `ms` old. */
function age(dir: string, ms: number): void {
  const at = new Date(Date.now() - ms);
  utimesSync(dir, at, at);
}

test("an isolated run's folder keeps only its page shapes once it ends; a snapshot's goes whole", () => {
  withTemp((temp) => {
    const dir = filled(temp);
    endRunFolder(dir);
    assert.deepEqual(readdirSync(dir), ["page-shapes"]);
    const bare = makeRunFolder(temp, "prequal-isolated-");
    endRunFolder(bare);
    assert.equal(existsSync(bare), false, "a folder with nothing to keep goes too");
    const snapshot = filled(temp);
    endRunFolder(snapshot, true);
    assert.equal(existsSync(snapshot), false);
  });
});

test("a start removes run folders a day old that no running process holds, and nothing else", () => {
  withTemp((temp) => {
    const stale = filled(temp);
    const fresh = filled(temp);
    const held = filled(temp);
    const old = path.join(temp, "prequal-snapshot-123");
    const other = path.join(temp, "someone-elses-folder");
    mkdirSync(old);
    mkdirSync(other);
    // Held: its run.pid names a process that still runs (said so by `alive`).
    writeFileSync(path.join(held, "run.pid"), "424242");
    writeFileSync(path.join(stale, "run.pid"), "434343");
    for (const dir of [stale, held, old, other]) age(dir, STALE_MS + 60_000);
    age(fresh, STALE_MS - 60_000);
    const removed = sweepRunFolders(temp, Date.now(), (pid) => pid === 424242);
    assert.equal(removed, 2);
    assert.deepEqual([stale, fresh, held, old, other].map(existsSync), [false, true, true, false, true]);
  });
});

test("on Windows a run folder is emptied after the run by Windows PowerShell, never by the app run as Node, which a customer's can't", () => {
  const [command, args] = windowsCleaner("C:\\Users\\Jo O'Neil\\AppData\\Local\\Temp\\prequal-isolated-x1", 4242, KEPT, "C:\\WINDOWS");
  assert.equal(command, "C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
  assert.deepEqual(args.slice(0, -1), ["-NoProfile", "-NonInteractive", "-Command"]);
  const script = args.at(-1)!;
  assert.ok(!/["\r\n]/.test(script), "one line, no double quote: what -Command takes as it is");
  assert.ok(script.startsWith("$dir = 'C:\\Users\\Jo O''Neil\\AppData\\Local\\Temp\\prequal-isolated-x1'; $kept = @('page-shapes', 'explore', 'dumps', 'blocked-hosts'); Wait-Process -Id 4242 "), script);
  assert.match(windowsCleaner("C:\\t\\prequal-snapshot-x", 1, [])[1].at(-1)!, /\$kept = @\(\);/, "a snapshot's keeps nothing");
});
