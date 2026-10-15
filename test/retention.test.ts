// What userData keeps of the records runs leave (retention.ts), and how the app finds the
// background runner sharing it (runnerPresence.ts). Every test works in its own temp folder.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { KEEP, prunePageShapes, pruneTemps, pruneUserData, pruneYoloRuns } from "../src/main/retention";
import { announceRunner, liveRunner, presenceFile, runnerView } from "../src/main/runnerPresence";
import { BACKGROUND_RECENT } from "../src/shared/types";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function newRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), "pq-retention-test-"));
  roots.push(root);
  return root;
}

const DAY = 24 * 60 * 60_000;
const NOW = Date.parse("2026-10-13T12:00:00Z");

/** A file, its time set `daysAgo`. */
function put(file: string, daysAgo: number, text = "{}"): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  const at = new Date(NOW - daysAgo * DAY);
  utimesSync(file, at, at);
  utimesSync(path.dirname(file), at, at);
}

/** A run's page-shape folder, named by its start as runSite names it. */
function shapes(root: string, site: string, daysAgo: number): string {
  const run = new Date(NOW - daysAgo * DAY).toISOString().replace(/[:.]/g, "-");
  const dir = path.join(root, "page-shapes", site, run);
  put(path.join(dir, "page-1-1.json"), daysAgo);
  return run;
}

test("each site keeps its last few runs' page shapes, less those a month old, but always its latest", () => {
  const root = newRoot();
  const runs = [0, 1, 2, 3, 4, 5, 6].map((d) => shapes(root, "busy-signup", d));
  const old = shapes(root, "old-signup", 90);
  shapes(root, "mixed-signup", 1);
  shapes(root, "mixed-signup", 40);
  const pruned = prunePageShapes(path.join(root, "page-shapes"), NOW);
  assert.deepEqual(readdirSync(path.join(root, "page-shapes", "busy-signup")).sort(), runs.slice(0, KEEP.pageShapeRuns).sort());
  assert.deepEqual(readdirSync(path.join(root, "page-shapes", "old-signup")), [old]);
  assert.equal(readdirSync(path.join(root, "page-shapes", "mixed-signup")).length, 1);
  assert.equal(pruned.files, 3);
  assert.ok(pruned.bytes > 0);
});

test("a profile keeps its newest YOLO summaries of each section, and every section's latest", () => {
  const root = newRoot();
  const dir = path.join(root, "yolo-runs");
  for (let i = 0; i < 60; i++) put(path.join(dir, `2026-09-${String(1 + (i % 28)).padStart(2, "0")}T${String(i % 24).padStart(2, "0")}-00-00-000Z-signup.bin`), 1);
  put(path.join(dir, "2026-01-01T00-00-00-000Z-prequal.bin"), 200);
  // An older version's, in plaintext, counts with them.
  put(path.join(dir, "2026-01-02T00-00-00-000Z-prequal.json"), 199);
  pruneYoloRuns(dir);
  const left = readdirSync(dir);
  assert.equal(left.filter((f) => f.endsWith("-signup.bin")).length, KEEP.yoloRunsPerKind);
  assert.ok(left.includes("2026-01-01T00-00-00-000Z-prequal.bin"));
  assert.ok(left.includes("2026-01-02T00-00-00-000Z-prequal.json"));
});

test("temp files a write cut short left go once a day old; a ledger, profile or quota never does", () => {
  const root = newRoot();
  put(path.join(root, "site-ledger.bin.4242-0a1b2c3d.tmp"), 2);
  put(path.join(root, "code-quotas.bin.4243-0a1b2c3e.tmp"), 0);
  for (const f of ["site-ledger.bin", "profile.bin", "code-quotas.bin", "site-ledger.bin.unreadable-1"]) put(path.join(root, f), 400);
  pruneTemps(root, NOW);
  assert.deepEqual(readdirSync(root).sort(), ["code-quotas.bin", "code-quotas.bin.4243-0a1b2c3e.tmp", "profile.bin", "site-ledger.bin", "site-ledger.bin.unreadable-1"]);
});

test("a userData prune leaves every outcome and setting, and takes only old records", () => {
  const root = newRoot();
  const keep = ["profiles.bin", "code-quotas.bin", "health-check.bin", "window.json", "profiles/abc/profile.bin", "profiles/abc/site-ledger.bin", "profiles/abc/gmail.bin"];
  for (const f of keep) put(path.join(root, f), 365);
  put(path.join(root, "dumps", "x-signup-1.json"), 45);
  put(path.join(root, "dumps", "y-signup-1.json"), 3);
  put(path.join(root, "explore", "x-1.json"), 60);
  put(path.join(root, "blocked-hosts", "a.txt"), 31);
  const result = pruneUserData(root, NOW);
  for (const f of keep) assert.ok(existsSync(path.join(root, f)), f);
  assert.deepEqual(readdirSync(path.join(root, "dumps")), ["y-signup-1.json"]);
  assert.deepEqual(readdirSync(path.join(root, "explore")), []);
  assert.equal(result.dumps!.files, 3);
});

test("the app finds the background runner sharing its userData, and what it is doing, only while it runs", () => {
  const root = newRoot();
  const spool = path.join(root, "spool");
  mkdirSync(path.join(spool, "results"), { recursive: true });
  assert.equal(runnerView(root), null);
  // The runner is another process: its pid is any live one but this one's.
  writeFileSync(presenceFile(root), JSON.stringify({ pid: process.ppid, dir: spool, mode: "create-accounts", startedAt: "2026-10-13T10:00:00.000Z" }));
  writeFileSync(path.join(spool, "state.json"), JSON.stringify({ paused: "captain-app-open.sh says to wait (123)", draining: false, running: [{ id: "j1", task: "t", profile: "Sam Sample", site: "a-signup", startedAt: "2026-10-13T11:59:00.000Z" }], queued: 4, waiting: "paused", updatedAt: "2026-10-13T11:59:30.000Z" }));
  const now = Date.now();
  for (let i = 0; i < BACKGROUND_RECENT + 2; i++) {
    const file = path.join(spool, "results", `j${i}.json`);
    writeFileSync(file, JSON.stringify({ id: `j${i}`, site: `site-${i}`, profile: "Sam Sample Jr", state: i % 3 ? "done" : "needs-user", reason: "Sign-up sent.", endedAt: new Date(now - i * 60_000).toISOString() }));
    utimesSync(file, new Date(now - i * 60_000), new Date(now - i * 60_000));
  }
  // A day-old result isn't counted.
  const old = path.join(spool, "results", "old.json");
  writeFileSync(old, JSON.stringify({ site: "old-signup", state: "failed", reason: "", endedAt: "2026-10-01T00:00:00.000Z" }));
  utimesSync(old, new Date(now - 2 * DAY), new Date(now - 2 * DAY));
  const view = runnerView(root, now)!;
  assert.equal(view.paused, "captain-app-open.sh says to wait (123)");
  assert.deepEqual(view.running, [{ site: "a-signup", profile: "Sam Sample", startedAt: "2026-10-13T11:59:00.000Z" }]);
  assert.equal(view.queued, 4);
  assert.equal(view.recent.length, BACKGROUND_RECENT);
  assert.equal(view.recent[0]!.site, "site-0");
  assert.deepEqual(view.today, { "needs-user": 3, done: 5 });
  // One that died without taking its file back: no runner.
  writeFileSync(presenceFile(root), JSON.stringify({ pid: 2147483646, dir: spool, mode: "test", startedAt: "" }));
  assert.equal(liveRunner(root), null);
});

test("a runner takes back only its own presence as it quits", () => {
  const root = newRoot();
  const unannounce = announceRunner(root, path.join(root, "spool"), "test");
  assert.ok(existsSync(presenceFile(root)));
  // Not shown to itself: the app reading it is another process.
  assert.equal(liveRunner(root), null);
  unannounce();
  assert.equal(existsSync(presenceFile(root)), false);
  const again = announceRunner(root, path.join(root, "spool"), "test");
  writeFileSync(presenceFile(root), JSON.stringify({ pid: process.ppid, dir: "", mode: "test", startedAt: "" }));
  again();
  assert.ok(existsSync(presenceFile(root)), "a newer runner's presence stays");
});
