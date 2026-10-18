// Starting a YOLO run (src/main/yoloStart.ts) with stand-in checks, sites and backend: a section's
// run as ever, an Everything run of every section's sites in its order, each site once, said to
// the backend once; a start the confirmation's count no longer matches, or one refused, saying
// nothing to it; the request a caller sends checked; and where an Everything run is, for its
// progress (src/renderer/yoloProgress.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { EVERYTHING, type SiteSection, type YoloRun, type YoloScope, type YoloStart } from "../src/shared/types";
import { UNCHARGED, type StartedRun } from "../src/main/api/runService";
import { MAX_PARALLEL, runQueue } from "../src/main/yoloQueue";
import { checkYoloStart, EVERYTHING_ORDER, everythingOrder, isScope, planSections, startYolo, type StartDeps } from "../src/main/yoloStart";
import { sectionNow, sectionsOf } from "../src/renderer/yoloProgress";

interface Site {
  id: string;
  name: string;
  section: SiteSection;
  done?: boolean;
}

/** In list order, as the app lists them: the sections mixed. */
const SITES: Site[] = [
  { id: "bank", name: "Bank", section: "prequal" },
  { id: "shop", name: "Shop", section: "signup" },
  { id: "news", name: "News", section: "simple" },
  { id: "car", name: "Car", section: "quote" },
  { id: "card", name: "Card", section: "prequal", done: true },
  { id: "club", name: "Club", section: "signup" },
  { id: "blog", name: "Blog", section: "simple" },
];

const sectionOf = (s: Site) => s.section;

/** The sites a run of `scope` takes, as main's yoloSites: a simple sign-up is a sign-up too, in its section's run. */
function sitesOf(scope: YoloScope): Site[] {
  if (scope === EVERYTHING) return everythingOrder(SITES, sectionOf).map(({ site }) => site);
  return SITES.filter((s) => s.section === scope || (scope === "signup" && s.section === "simple"));
}

/** Deps over SITES, recording what was said to the backend and what began. */
function deps(over: Partial<StartDeps<Site>> = {}) {
  const said: Array<string | null> = [];
  const begun: Array<{ run: YoloRun; charge: StartedRun }> = [];
  const order: string[] = [];
  const made: StartDeps<Site> = {
    check: () => order.push("check"),
    ready: async () => {
      order.push("ready");
      return "person";
    },
    queue: async (scope, includeDone) => sitesOf(scope).filter((s) => includeDone || !s.done),
    total: (scope) => sitesOf(scope).length,
    sectionOf,
    charge: async (fingerprint) => {
      said.push(fingerprint);
      return UNCHARGED;
    },
    test: false,
    begin: (run, charge) => begun.push({ run, charge }),
    now: () => Date.parse("2026-10-17T12:00:00Z"),
    ...over,
  };
  return { deps: made, said, begun, order };
}

const start = (over: Partial<YoloStart> = {}): YoloStart => ({ scope: "signup", count: 4, includeDone: false, parallel: 1, ...over });

test("an Everything run takes every section's sites once, simple sign-ups first, then sign-ups, quotes and prequalifications, list order within each", () => {
  assert.deepEqual(EVERYTHING_ORDER, ["simple", "signup", "quote", "prequal"]);
  assert.deepEqual(everythingOrder(SITES, sectionOf).map(({ site }) => site.id), ["news", "blog", "shop", "club", "car", "bank", "card"]);
  assert.deepEqual(everythingOrder(SITES, sectionOf).map(({ section }) => section), ["simple", "simple", "signup", "signup", "quote", "prequal", "prequal"]);
});

test("an Everything run's confirmation counts each section's sites to run and those done, in its order, leaving out a section with none", () => {
  const all = sitesOf(EVERYTHING);
  const queue = all.filter((s) => !s.done);
  assert.deepEqual(planSections(queue, all, sectionOf), [
    { section: "simple", count: 2, done: 0 },
    { section: "signup", count: 2, done: 0 },
    { section: "quote", count: 1, done: 0 },
    { section: "prequal", count: 1, done: 1 },
  ]);
  const signupsOnly = all.filter((s) => s.section === "simple" || s.section === "signup");
  assert.deepEqual(planSections(signupsOnly, signupsOnly, sectionOf).map((s) => s.section), ["simple", "signup"], "the free trial's, say");
});

test("an Everything run is one YOLO run of every section's sites, each under its section, said to the backend once", async () => {
  const { deps: d, said, begun } = deps();
  const run = await startYolo(start({ scope: EVERYTHING, count: 6, parallel: 3 }), d);
  assert.equal(said.length, 1, "one OneProfile Run charge");
  assert.deepEqual(said, ["person"], "as the person claimed");
  assert.equal(begun.length, 1);
  assert.equal(begun[0]!.run, run);
  assert.equal(run.kind, EVERYTHING);
  assert.equal(run.parallel, 3);
  assert.equal(run.skipped, 1, "the done prequalification");
  assert.equal(run.startedAt, "2026-10-17T12:00:00.000Z");
  assert.deepEqual(run.sites.map((s) => [s.id, s.section, s.state]), [
    ["news", "simple", "queued"], ["blog", "simple", "queued"], ["shop", "signup", "queued"], ["club", "signup", "queued"], ["car", "quote", "queued"], ["bank", "prequal", "queued"],
  ]);
});

test("a section's run is as it was: its sites alone, untagged, said to the backend once", async () => {
  const { deps: d, said, begun } = deps();
  const run = await startYolo(start(), d);
  assert.equal(said.length, 1);
  assert.equal(begun.length, 1);
  assert.deepEqual(run, {
    kind: "signup", test: false, startedAt: "2026-10-17T12:00:00.000Z", stopping: false, skipped: 0,
    sites: ["shop", "news", "club", "blog"].map((id) => ({ id, name: SITES.find((s) => s.id === id)!.name, state: "queued", reason: "" })),
  });
  const prequal = await startYolo(start({ scope: "prequal", count: 2, includeDone: true }), d);
  assert.equal(said.length, 2, "one each");
  assert.deepEqual(prequal.sites.map((s) => s.id), ["bank", "card"], "the done one too");
  assert.equal(prequal.skipped, 0);
  assert.ok(prequal.sites.every((s) => s.section === undefined));
});

test("a start whose count no longer matches the sites, or with none, or refused, says nothing to the backend and begins nothing", async () => {
  const changed = deps();
  await assert.rejects(startYolo(start({ scope: EVERYTHING, count: 7 }), changed.deps), /The list of sites changed/);
  assert.equal(changed.said.length, 0);
  assert.equal(changed.begun.length, 0);

  const none = deps({ queue: async () => [] });
  await assert.rejects(startYolo(start({ count: 0 }), none.deps), /no sites to run/);
  assert.equal(none.said.length, 0);

  const trial = deps({
    check: (scope) => {
      if (scope === "prequal") throw new Error("Your free trial covers sign-ups and simple sign-ups.");
    },
  });
  await assert.rejects(startYolo(start({ scope: "prequal", count: 1 }), trial.deps), /free trial/);
  assert.equal(trial.said.length, 0);

  // The checks first, then the profile, then the backend.
  const ordered = deps();
  await startYolo(start({ scope: EVERYTHING, count: 6 }), ordered.deps);
  assert.deepEqual(ordered.order, ["check", "ready"]);
  const elsewhere = deps({ ready: async () => Promise.reject(new Error("Another computer has the session")) });
  await assert.rejects(startYolo(start({ scope: EVERYTHING, count: 6 }), elsewhere.deps), /Another computer/);
  assert.equal(elsewhere.said.length, 0);
});

test("a start a caller sends (the sidebar, the phone's relay) is checked: a section or everything, a count, include done, and 1 to this computer's most at once, more lowered to it", () => {
  assert.ok(isScope(EVERYTHING) && isScope("simple") && !isScope("all") && !isScope(undefined));
  assert.deepEqual(checkYoloStart({ scope: EVERYTHING, count: 12, includeDone: true, parallel: 2, extra: "dropped" }), { scope: EVERYTHING, count: 12, includeDone: true, parallel: 2 });
  assert.deepEqual(checkYoloStart(start()), start());
  assert.throws(() => checkYoloStart(null), /Bad YOLO request/);
  assert.throws(() => checkYoloStart(start({ scope: "all" as YoloScope })), /Unknown section of sites "all"/);
  assert.throws(() => checkYoloStart(start({ count: 1.5 })), /Bad YOLO request/);
  assert.throws(() => checkYoloStart(start({ count: -1 })), /Bad YOLO request/);
  assert.throws(() => checkYoloStart({ ...start(), includeDone: "yes" }), /Bad YOLO request/);
  assert.throws(() => checkYoloStart(start({ parallel: 0 })), /Bad YOLO request/);
  assert.throws(() => checkYoloStart(start({ parallel: 1.5 })), /Bad YOLO request/);
  assert.equal(checkYoloStart(start({ scope: EVERYTHING, parallel: 99 })).parallel, MAX_PARALLEL, "an Everything run takes this computer's most, as a section's does");
});

/** An Everything run's sites, as startYolo leaves them, with states. */
function everythingRun(states: Array<[SiteSection, YoloRun["sites"][number]["state"]]>): YoloRun {
  return { kind: EVERYTHING, test: false, startedAt: "2026-10-17T12:00:00.000Z", stopping: false, sites: states.map(([section, state], i) => ({ id: `s${i}`, name: `S${i}`, state, reason: "", section })) };
}

test("an Everything run's progress says the section it is in: its first site running's, else its next queued one's, else its last", () => {
  assert.deepEqual(sectionNow(everythingRun([["simple", "done"], ["signup", "running"], ["signup", "queued"], ["prequal", "queued"]])), { section: "signup", at: 2, of: 3 });
  // Several at once across a section's end: the earlier section, until its last site ends.
  assert.deepEqual(sectionNow(everythingRun([["simple", "running"], ["signup", "running"], ["prequal", "queued"]])), { section: "simple", at: 1, of: 3 });
  assert.deepEqual(sectionNow(everythingRun([["simple", "done"], ["signup", "failed"], ["prequal", "queued"]])), { section: "prequal", at: 3, of: 3 }, "between sites");
  assert.deepEqual(sectionNow(everythingRun([["simple", "done"], ["quote", "done"]])), { section: "quote", at: 2, of: 2 }, "ended");
  const section: YoloRun = { kind: "signup", test: false, startedAt: "2026-10-17T12:00:00.000Z", stopping: false, sites: [{ id: "a", name: "A", state: "running", reason: "" }] };
  assert.equal(sectionNow(section), null, "a section's run says none");
  assert.deepEqual(sectionsOf(everythingRun([["simple", "stopped"], ["signup", "queued"], ["signup", "queued"]]).sites), [
    { section: "simple", count: 1, done: 0 },
    { section: "signup", count: 2, done: 0 },
  ], "a Continue's sites, by section");
});

test("an Everything run's sites share one queue: Sites at once fills across a section's end, with no wait for the section before", async () => {
  const run = everythingRun([["simple", "queued"], ["simple", "queued"], ["signup", "queued"], ["signup", "queued"]]);
  const started: Array<{ id: string; section?: SiteSection; running: string[] }> = [];
  const ms: Record<string, number> = { s0: 60, s1: 10, s2: 10, s3: 10 };
  await runQueue<number>(run, {
    adapter: (id) => ({ kind: "signup", id, name: id, startUrl: `https://${id}.example/`, allowedDomains: [`${id}.example`], fill: async () => "submitted" }),
    platformOf: (a) => ({ id: `own:${a.id}`, name: a.name, shared: false }),
    quota: () => ({ open: true }),
    runSite: async (adapter) => {
      started.push({ id: adapter.id, section: run.sites.find((s) => s.id === adapter.id)!.section, running: run.sites.filter((s) => s.state === "running" && s.id !== adapter.id).map((s) => s.id) });
      await new Promise((resolve) => setTimeout(resolve, ms[adapter.id]));
      return { state: "done", reason: "ok" };
    },
    lanes: [0, 1],
    gapMs: 0,
    spacingMs: 0,
    platformSpacingMs: 0,
    publish: () => undefined,
  });
  assert.deepEqual(started.map((s) => s.id), ["s0", "s1", "s2", "s3"], "in its order");
  // The slow simple sign-up still runs as the sign-ups start beside it.
  assert.deepEqual(started.find((s) => s.id === "s2")!.running, ["s0"]);
  assert.equal(started.find((s) => s.id === "s2")!.section, "signup");
  assert.ok(run.endedAt);
  assert.ok(run.sites.every((s) => s.state === "done"));
});
