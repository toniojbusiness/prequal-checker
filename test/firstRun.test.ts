// The sidebar's pure helpers for the first-run guide (firstRun.ts), the New badges (seenSites.ts)
// and a YOLO run's progress header (yoloProgress.ts).
import assert from "node:assert/strict";
import test from "node:test";
import { currentStep, readFirstRun, stepsDone, testCandidates, testEnd, writeFirstRun, FIRST_RUN_KEY } from "../src/renderer/firstRun";
import { newSince, readSeen, writeSeen } from "../src/renderer/seenSites";
import { leftText, rateText, yoloProgress } from "../src/shared/yoloProgress";
import type { SiteInfo, YoloRun, YoloSite } from "../src/shared/types";

function memory(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (i) => [...items.keys()][i] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, String(value)),
  };
}

const site = (id: string, kind: SiteInfo["kind"], simple = false): SiteInfo => ({ id, name: id, kind, domain: `${id}.example`, category: kind === "prequal" ? "finance" : "retail-general", simple, ssn: kind === "prequal" });

test("the guide's state is kept, and anything else read from storage starts it over", () => {
  const storage = memory();
  assert.deepEqual(readFirstRun(storage), { dismissed: false, gmailConnected: false, tested: null });
  writeFirstRun(storage, { dismissed: true, gmailConnected: true, tested: { site: "a", name: "A", message: "Filled", passed: true } });
  assert.deepEqual(readFirstRun(storage), { dismissed: true, gmailConnected: true, tested: { site: "a", name: "A", message: "Filled", passed: true } });
  storage.setItem(FIRST_RUN_KEY, "{not json");
  assert.deepEqual(readFirstRun(storage), { dismissed: false, gmailConnected: false, tested: null });
  storage.setItem(FIRST_RUN_KEY, JSON.stringify({ dismissed: "yes", tested: { site: 1 } }));
  assert.deepEqual(readFirstRun(storage), { dismissed: false, gmailConnected: false, tested: null });
});

test("each step is done as it is, and the next one is the first that isn't", () => {
  const state = { dismissed: false, gmailConnected: false, tested: null };
  assert.equal(currentStep(stepsDone(state, false)), "profile");
  assert.equal(currentStep(stepsDone(state, true)), "gmail");
  assert.equal(currentStep(stepsDone({ ...state, gmailConnected: true }, true)), "test");
  // A test that didn't get through leaves the step to do.
  assert.equal(currentStep(stepsDone({ ...state, gmailConnected: true, tested: { site: "a", name: "A", message: "Failed", passed: false } }, true)), "test");
  assert.equal(currentStep(stepsDone({ ...state, gmailConnected: true, tested: { site: "a", name: "A", message: "Filled", passed: true } }, true)), null);
  // Gmail can be connected before a profile is saved: the profile is still the next step.
  assert.equal(currentStep(stepsDone({ ...state, gmailConnected: true }, false)), "profile");
});

test("a test run's end counts once it is one: filled or stopped on a page passes, failed doesn't, stopped by the user isn't an end", () => {
  assert.equal(testEnd("ready-to-submit"), "passed");
  assert.equal(testEnd("results"), "passed");
  assert.equal(testEnd("stopped"), "passed");
  assert.equal(testEnd("failed"), "failed");
  assert.equal(testEnd("cancelled"), null);
  assert.equal(testEnd("running"), null);
  assert.equal(testEnd("needs-user"), null);
});

test("the guide offers a simple sign-up not run yet first, a site a test failed on last", () => {
  const sites = [site("prequal", "prequal"), site("zeta", "signup", true), site("beta", "signup"), site("alpha", "signup", true), site("gamma", "signup", true)];
  const ran = new Set(["alpha"]);
  const order = (tried?: Set<string>) => testCandidates(sites, (id) => !ran.has(id), tried).map((s) => s.id);
  assert.deepEqual(order(), ["gamma", "zeta", "alpha", "beta", "prequal"]);
  assert.deepEqual(order(new Set(["gamma"])), ["zeta", "alpha", "beta", "prequal", "gamma"]);
});

test("sites new since the last visit: none at the first, then the ones not seen, and an empty list changes nothing", () => {
  assert.deepEqual(newSince(null, []), { fresh: [], seen: null });
  const first = newSince(null, ["a", "b"]);
  assert.deepEqual(first, { fresh: [], seen: ["a", "b"] });
  const second = newSince(first.seen, ["a", "b", "c"]);
  assert.deepEqual(second, { fresh: ["c"], seen: ["a", "b", "c"] });
  // Nothing new keeps the same list, so nothing is written.
  assert.equal(newSince(second.seen, ["a", "c"]).seen, second.seen);
  // A catalog not loaded yet can't make every site new once it is.
  assert.deepEqual(newSince(second.seen, []), { fresh: [], seen: second.seen });
  const storage = memory();
  assert.equal(readSeen(storage), null);
  writeSeen(storage, ["a"]);
  assert.deepEqual(readSeen(storage), ["a"]);
  storage.setItem("oneprofile.seenSites", "[1,2]");
  assert.equal(readSeen(storage), null);
});

test("a YOLO run's progress: sites done of all, the recent pace and the time left at it", () => {
  const now = Date.parse("2026-10-15T12:00:00Z");
  const at = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const ended = (i: number, state: YoloSite["state"]): YoloSite => ({ id: `s${i}`, name: `Site ${i}`, state, reason: "", startedAt: at(20 - i), endedAt: at(19.5 - i) });
  const sites: YoloSite[] = [
    // Ended long ago: outside the 10 minutes the pace looks at.
    ended(0, "done"), ended(1, "done"),
    // In the last 10 minutes: 5 ended.
    ended(11, "done"), ended(12, "needs-user"), ended(13, "failed"), ended(14, "done"), ended(15, "done"),
    // Passed by without running (a bot wall's skipped ones): not in the pace.
    { id: "w", name: "W", state: "skipped", reason: "" },
    { id: "r", name: "R", state: "running", reason: "", startedAt: at(1) },
    ...Array.from({ length: 9 }, (_, i): YoloSite => ({ id: `q${i}`, name: `Q${i}`, state: "queued", reason: "" })),
  ];
  const run: YoloRun = { kind: "signup", test: false, startedAt: at(25), stopping: false, sites };
  const p = yoloProgress(run, now);
  assert.equal(p.total, 18);
  assert.equal(p.left, 10);
  assert.equal(p.ended, 8);
  assert.equal(p.needs, 1);
  assert.equal(p.failed, 1);
  assert.deepEqual(p.running.map((s) => s.id), ["r"]);
  assert.equal(p.perMinute, 0.5);
  assert.equal(p.leftMs, 20 * 60_000);
  // Continued since: only what ran after counts, over the time since.
  const resumed = yoloProgress({ ...run, resumedAt: at(6.5) }, now);
  assert.equal(resumed.perMinute, 2 / 6.5);
  // Too soon to tell: no pace, no time left.
  const fresh = yoloProgress({ ...run, startedAt: at(2), sites: [ended(18, "done"), ...sites.slice(8)] }, now);
  assert.equal(fresh.perMinute, null);
  assert.equal(fresh.leftMs, null);
  // Sites waiting for their platform (Koala's hour): their wait isn't the pace's, so no time left is said.
  const waiting = sites.map((s, i) => (i === sites.length - 1 ? { ...s, deferred: { until: new Date(now + 60 * 60_000).toISOString(), reason: "Waits for Koala" } } : s));
  const deferred = yoloProgress({ ...run, sites: waiting }, now);
  assert.equal(deferred.perMinute, 0.5);
  assert.equal(deferred.leftMs, null);
});

test("the pace and the time left, in words", () => {
  assert.equal(rateText(2.43), "2.4 sites a minute");
  assert.equal(rateText(12.6), "13 sites a minute");
  assert.equal(rateText(0.4), "1 site every 2.5 min");
  assert.equal(leftText(20_000), "under a minute left");
  assert.equal(leftText(35 * 60_000), "about 35 min left");
  assert.equal(leftText(130 * 60_000), "about 2 h 10 min left");
  assert.equal(leftText(120 * 60_000), "about 2 h left");
});
