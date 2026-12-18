// A scheduled YOLO run (src/main/schedule.ts) with stand-in profiles and YOLO runs: when it is due,
// missed or not yet, each section for each profile one after another, a pass that can't start
// saying why, a stop ending it, its failed sites run again once after the pace's window and its
// other sites left as they are, the profile in use back as it was, and the saved record.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { ProfileRef, Schedule, ScheduledRun, SiteSection, YoloRun, YoloSite } from "../src/shared/types";
import { checkSchedule, dueAt, GRACE_MS, nextDue, RETRY_AFTER_MS, runScheduled, ScheduleStore, scheduleFile, sharesOf, timeAfter, type ScheduledDeps } from "../src/main/schedule";
import { PACE } from "../src/main/spool";
import { MAX_PARALLEL } from "../src/main/yoloQueue";
import { splitShares } from "../src/shared/shares";

/** Reversible, and not plaintext: a file read without it isn't the JSON written. */
const vault = {
  encrypt: (text: string) => Buffer.from(`enc:${Buffer.from(text).toString("base64")}`),
  decrypt: (data: Buffer) => {
    const s = data.toString();
    if (!s.startsWith("enc:")) throw new Error("not encrypted with this vault");
    return Buffer.from(s.slice(4), "base64").toString();
  },
};

/** A local time today, ms. */
const today = (hours: number, minutes = 0) => new Date(new Date().setHours(hours, minutes, 0, 0)).getTime();
/** The same local time tomorrow, ms: a day on by the calendar, as a change of summer time keeps the clock time. */
const tomorrow = (hours: number) => {
  const at = new Date(today(hours));
  at.setDate(at.getDate() + 1);
  return at.getTime();
};
const HOUR = 60 * 60_000;

const schedule = (over: Partial<Schedule> = {}): Schedule => ({ sections: ["signup"], profiles: ["a"], time: "02:00", repeat: "daily", parallel: 1, savedAt: new Date(today(1)).toISOString(), ...over });

test("a time of day comes next today until it has passed, then tomorrow at the same clock time", () => {
  assert.equal(timeAfter("02:00", today(1)), today(2));
  assert.equal(timeAfter("02:00", today(2)), tomorrow(2), "not the very time it is");
  assert.equal(timeAfter("02:00", today(3)), tomorrow(2));
});

test("a daily schedule is due at its time after the last one dealt with; a once one only at its first", () => {
  const daily = schedule();
  assert.equal(nextDue(daily, null), today(2));
  assert.equal(nextDue(daily, today(2)), tomorrow(2));
  const once = schedule({ repeat: "once" });
  assert.equal(nextDue(once, null), today(2));
  assert.equal(nextDue(once, today(2)), null, "it has run");
  // Saved after today's time: tomorrow's.
  assert.equal(nextDue(schedule({ savedAt: new Date(today(3)).toISOString() }), null), tomorrow(2));
});

test("a run is due once its time comes, missed once GRACE_MS has passed, and a daily one days late only at its last time", () => {
  const daily = schedule();
  assert.equal(dueAt(daily, null, today(2) - 1), null);
  assert.deepEqual(dueAt(daily, null, today(2) + 5 * 60_000), { at: today(2), missed: false });
  assert.deepEqual(dueAt(daily, null, today(2) + GRACE_MS + 1), { at: today(2), missed: true });
  assert.deepEqual(dueAt(daily, today(2), today(2) + HOUR), null, "dealt with");
  const closed = schedule({ savedAt: new Date(today(1) - 3 * 24 * HOUR).toISOString() });
  assert.deepEqual(dueAt(closed, null, today(2) + 60_000), { at: today(2), missed: false }, "the days before are not run");
});

test("a schedule asked for is checked: a time, sections in the sidebar's order, only saved profiles, and no more sites at once than this computer takes", () => {
  const profiles: ProfileRef[] = [{ id: "a", name: "Sam" }, { id: "b", name: "Alex" }];
  assert.deepEqual(
    checkSchedule({ sections: ["quote", "prequal"], profiles: ["b", "gone", "a"], time: "23:30", repeat: "once", parallel: 2 }, profiles),
    { sections: ["prequal", "quote"], profiles: ["a", "b"], time: "23:30", repeat: "once", parallel: 2 },
  );
  assert.throws(() => checkSchedule({ sections: ["signup"], profiles: ["a"], time: "24:00", repeat: "daily", parallel: 1 }, profiles), /Pick a time/);
  assert.throws(() => checkSchedule({ sections: [], profiles: ["a"], time: "02:00", repeat: "daily", parallel: 1 }, profiles), /at least one section/);
  assert.throws(() => checkSchedule({ sections: ["signup"], profiles: ["gone"], time: "02:00", repeat: "daily", parallel: 1 }, profiles), /at least one profile/);
  assert.throws(() => checkSchedule({ sections: ["signup"], profiles: ["a"], time: "02:00", repeat: "daily", parallel: 0 }, profiles), /Bad schedule/);
  assert.throws(() => checkSchedule({ sections: ["signup"], profiles: ["a"], time: "02:00", repeat: "daily", parallel: 1.5 }, profiles), /Bad schedule/);
  assert.equal(checkSchedule({ sections: ["signup"], profiles: ["a"], time: "02:00", repeat: "daily", parallel: 99 }, profiles).parallel, MAX_PARALLEL, "more than this computer takes is as many as it does");
  assert.throws(() => checkSchedule({ sections: ["signup"], profiles: ["a"], time: "02:00", repeat: "weekly", parallel: 1 }, profiles), /Bad schedule/);
});

test("failed sites wait out the spool runner's pace window before they run again", () => {
  assert.equal(RETRY_AFTER_MS, PACE.siteWindowMs);
});

/** A YOLO run of `section` whose sites end as `states` say. */
function yoloOf(section: SiteSection, states: Array<YoloSite["state"]>, endedAt: number): YoloRun {
  return {
    kind: section, test: false, startedAt: new Date(endedAt - 60_000).toISOString(), endedAt: new Date(endedAt).toISOString(), stopping: false,
    sites: states.map((state, i) => ({ id: `${section}-${i}`, name: `${section} ${i}`, state, reason: "", endedAt: new Date(endedAt - i * 1000).toISOString() })),
  };
}

/** Stand-in deps: profiles a and b, a in use; each section's run as `runs` gives it; `slept` the waits asked for. */
function deps(runs: (profile: string, section: SiteSection) => YoloRun | null | Error, over: Partial<ScheduledDeps> = {}) {
  let inUse = "a";
  const calls: string[] = [];
  const slept: number[] = [];
  const shown: ScheduledRun[] = [];
  const made: ScheduledDeps & { calls: string[]; slept: number[]; shown: ScheduledRun[] } = {
    calls, slept, shown,
    profiles: () => [{ id: "a", name: "Sam" }, { id: "b", name: "Alex" }],
    inUse: () => inUse,
    use: async (id) => {
      if (id !== inUse) calls.push(`use ${id}`);
      inUse = id;
    },
    yolo: async (section, shares) => {
      calls.push(`yolo ${shares.map((s) => s.profile).join(",")} ${section}${shares.length > 1 ? ` ${shares.map((s) => s.parallel).join(",")}` : ""}`);
      const made = shares.map((share) => runs(share.profile, section));
      const failed = made.find((run) => run instanceof Error);
      if (failed) throw failed;
      return made as Array<YoloRun | null>;
    },
    retry: async (section, items) => {
      calls.push(`retry ${items.map((i) => i.profile).join(",")} ${section} ${items.map((i) => i.ids.join(",")).join(" ")}`);
      return items.map(() => null);
    },
    stopped: () => "You stopped it.",
    sleep: async (until) => {
      slept.push(until);
    },
    publish: (run) => shown.push(structuredClone(run)),
    now: () => today(3),
    ...over,
  };
  return made;
}

test("each profile's inbox cleanup follows its passes, while it is in use, before the next profile's; none after a stop", async () => {
  const run: ScheduledRun = { dueAt: new Date(today(2)).toISOString(), passes: [] };
  const d = deps((_p, section) => yoloOf(section, ["done"], today(2)));
  d.afterProfile = async (id) => void d.calls.push(`clean ${id} in use ${d.inUse()}`);
  await runScheduled(run, schedule({ sections: ["prequal", "signup"], profiles: ["a", "b"] }), d, new AbortController().signal);
  assert.deepEqual(d.calls, ["yolo a prequal", "yolo a signup", "clean a in use a", "use b", "yolo b prequal", "yolo b signup", "clean b in use b", "use a"]);

  const stopped = deps((_p, section) => ({ ...yoloOf(section, ["done", "queued"], today(2)), stopping: true }));
  stopped.afterProfile = async (id) => void stopped.calls.push(`clean ${id}`);
  await runScheduled({ dueAt: run.dueAt, passes: [] }, schedule({ sections: ["prequal", "signup"], profiles: ["a", "b"] }), stopped, new AbortController().signal);
  assert.ok(!stopped.calls.some((c) => c.startsWith("clean")), "Stop ends it there");

  const refused = deps(() => yoloOf("signup", ["done"], today(2)), { use: async () => Promise.reject(new Error("Not run: a site was running for 30 minutes.")) });
  refused.afterProfile = async (id) => void refused.calls.push(`clean ${id}`);
  await runScheduled({ dueAt: run.dueAt, passes: [] }, schedule({ sections: ["signup"], profiles: ["b"] }), refused, new AbortController().signal);
  assert.ok(!refused.calls.some((c) => c.startsWith("clean")), "not a profile that never came into use");
});

test("a scheduled run runs each section for each profile in turn, then the profile in use is back", async () => {
  const run: ScheduledRun = { dueAt: new Date(today(2)).toISOString(), passes: [] };
  const d = deps((_p, section) => yoloOf(section, ["done", "needs-user", "skipped"], today(2)));
  await runScheduled(run, schedule({ sections: ["prequal", "signup"], profiles: ["b", "a"] }), d, new AbortController().signal);
  // The profile menu's order, not the schedule's.
  assert.deepEqual(d.calls, ["yolo a prequal", "yolo a signup", "use b", "yolo b prequal", "yolo b signup", "use a"]);
  assert.deepEqual(run.passes.map((p) => [p.name, p.section, p.state, p.done, p.needsYou, p.skipped, p.failed]), [
    ["Sam", "prequal", "ended", 1, 1, 1, 0], ["Sam", "signup", "ended", 1, 1, 1, 0], ["Alex", "prequal", "ended", 1, 1, 1, 0], ["Alex", "signup", "ended", 1, 1, 1, 0],
  ]);
  assert.equal(run.note, undefined);
  assert.equal(run.endedAt, new Date(today(3)).toISOString());
  assert.deepEqual(d.slept, [], "nothing failed: no retry");
  assert.equal(d.shown.at(-1)?.endedAt, run.endedAt, "shown as it ended");
});

test("a schedule saved with more sites at once than this computer takes runs with as many as it does, its retry too", async () => {
  const asked: number[] = [];
  const d = deps((_p, section) => yoloOf(section, ["failed"], today(2)), {
    yolo: async (section, shares) => {
      asked.push(...shares.map((s) => s.parallel));
      return [yoloOf(section, ["failed"], today(2))];
    },
    retry: async (_section, items) => {
      asked.push(...items.map((i) => i.parallel));
      return [null];
    },
  });
  await runScheduled({ dueAt: new Date(today(2)).toISOString(), passes: [] }, schedule({ parallel: 99 }), d, new AbortController().signal);
  assert.deepEqual(asked, [MAX_PARALLEL, MAX_PARALLEL]);
});

test("a pass that can't start, or has no site to run, says why and the next goes on", async () => {
  const run: ScheduledRun = { dueAt: new Date(today(2)).toISOString(), passes: [] };
  const d = deps((profile, section) => (section === "prequal" ? new Error("Your free trial covers sign-ups.") : profile === "b" ? null : yoloOf(section, ["done"], today(2))));
  await runScheduled(run, schedule({ sections: ["prequal", "signup"], profiles: ["a", "b"] }), d, new AbortController().signal);
  assert.deepEqual(run.passes.map((p) => [p.name, p.section, p.note ?? null]), [
    ["Sam", "prequal", "Your free trial covers sign-ups."], ["Sam", "signup", null], ["Alex", "prequal", "Your free trial covers sign-ups."], ["Alex", "signup", "Every site is done."],
  ]);
  assert.equal(run.note, undefined);
});

test("none of its profiles saved any more: it says so and runs nothing", async () => {
  const run: ScheduledRun = { dueAt: new Date(today(2)).toISOString(), passes: [] };
  const d = deps(() => yoloOf("signup", ["done"], today(2)));
  await runScheduled(run, schedule({ profiles: ["gone"] }), d, new AbortController().signal);
  assert.equal(run.note, "None of its profiles is saved any more.");
  assert.deepEqual(d.calls, []);
});

test("a YOLO run stopped part way ends the scheduled run: the passes after aren't run, and nothing is retried", async () => {
  const run: ScheduledRun = { dueAt: new Date(today(2)).toISOString(), passes: [] };
  const d = deps((_p, section) => ({ ...yoloOf(section, ["failed", "queued"], today(2)), stopping: true }));
  await runScheduled(run, schedule({ sections: ["prequal", "signup"] }), d, new AbortController().signal);
  assert.equal(run.note, "You stopped it.");
  assert.deepEqual(d.calls, ["yolo a prequal"]);
  assert.equal(run.passes[1]!.note, "Not run: the scheduled run was stopped.");
  assert.deepEqual(d.slept, []);
});

test("a run the free trial stopped by itself says why, and the next pass still runs", async () => {
  const run: ScheduledRun = { dueAt: new Date(today(2)).toISOString(), passes: [] };
  const d = deps((_p, section) => (section === "signup" ? { ...yoloOf(section, ["done", "queued"], today(2)), stopping: true, stoppedFor: "Your trial's sign-ups are used." } : yoloOf(section, ["done"], today(2))));
  await runScheduled(run, schedule({ sections: ["signup", "simple"] }), d, new AbortController().signal);
  assert.equal(run.passes[0]!.note, "Your trial's sign-ups are used.");
  assert.deepEqual(d.calls, ["yolo a signup", "yolo a simple"]);
  assert.equal(run.note, undefined);
});

test("a run that left sites for the next run, their platform taking none now, says so on its pass, and the next pass still runs", async () => {
  const run: ScheduledRun = { dueAt: new Date(today(2)).toISOString(), passes: [] };
  const leftFor = [{ cause: "Koala makes one computer about 4 new accounts per 1 h, and this one has had 4", until: new Date(today(3)).toISOString() }];
  const d = deps((_p, section) => (section === "signup" ? { ...yoloOf(section, ["done", "queued", "queued"], today(2)), leftFor } : yoloOf(section, ["done"], today(2))));
  await runScheduled(run, schedule({ sections: ["signup", "simple"] }), d, new AbortController().signal);
  assert.equal(run.passes[0]!.note, "Left 2 sites for its next run, as their platform takes no more sign-ups yet.");
  assert.deepEqual([run.passes[0]!.done, run.passes[0]!.failed, run.passes[0]!.needsYou], [1, 0, 0], "left sites are neither failed nor under Needs you");
  assert.deepEqual(d.calls, ["yolo a signup", "yolo a simple"]);
  assert.equal(run.note, undefined);
  assert.deepEqual(d.slept, [], "nothing failed: no retry to wait for");
});

test("failed sites run again once, RETRY_AFTER_MS after the last failed, each in its profile; those skipped or needing you don't", async () => {
  const run: ScheduledRun = { dueAt: new Date(today(2)).toISOString(), passes: [] };
  const ended = today(2) + 20 * 60_000;
  const runs = new Map<string, YoloRun>();
  const d = deps((profile, section) => {
    const yolo = profile === "a" ? yoloOf(section, ["failed", "skipped", "needs-user", "failed"], ended) : yoloOf(section, ["done"], ended);
    runs.set(`${profile} ${section}`, yolo);
    return yolo;
  }, {
    now: () => today(2) + 10 * 60_000,
    retry: async (section, items) => {
      const { profile, startedAt, ids } = items[0]!;
      d.calls.push(`retry ${d.inUse()} ${section} ${ids.join(",")}`);
      assert.equal(profile, d.inUse(), "in use for it");
      const yolo = runs.get(`${d.inUse()} ${section}`)!;
      assert.equal(startedAt, yolo.startedAt);
      // The first comes through, the second fails again.
      for (const site of yolo.sites) if (ids.includes(site.id)) Object.assign(site, { retried: true, state: site.id.endsWith("-0") ? "done" : "failed" });
      return [yolo];
    },
  });
  await runScheduled(run, schedule({ profiles: ["a", "b"] }), d, new AbortController().signal);
  assert.deepEqual(d.calls, ["yolo a signup", "use b", "yolo b signup", "use a", "retry a signup signup-0,signup-3"]);
  assert.deepEqual(d.slept, [ended + RETRY_AFTER_MS], "after the last of them failed");
  assert.ok(d.shown.some((r) => r.retryAt === new Date(ended + RETRY_AFTER_MS).toISOString()), "the wait is shown");
  assert.deepEqual([run.passes[0]!.done, run.passes[0]!.failed, run.passes[0]!.retried, run.passes[0]!.skipped, run.passes[0]!.needsYou], [1, 1, 2, 1, 1]);
  assert.equal(run.retryAt, undefined);
  assert.equal(d.inUse(), "a");
});

test("sites already run again aren't run a third time", async () => {
  const run: ScheduledRun = { dueAt: new Date(today(2)).toISOString(), passes: [] };
  const yolo = yoloOf("signup", ["failed"], today(2));
  yolo.sites[0]!.retried = true;
  const d = deps(() => yolo);
  await runScheduled(run, schedule(), d, new AbortController().signal);
  assert.deepEqual(d.calls, ["yolo a signup"]);
  assert.deepEqual(d.slept, []);
});

test("Stop during the wait to run failed sites again ends the scheduled run there", async () => {
  const run: ScheduledRun = { dueAt: new Date(today(2)).toISOString(), passes: [] };
  const stop = new AbortController();
  const d = deps(() => yoloOf("signup", ["failed"], today(2)), {
    sleep: async () => {
      stop.abort(new Error("You stopped it."));
    },
  });
  await runScheduled(run, schedule(), d, stop.signal);
  assert.deepEqual(d.calls, ["yolo a signup"]);
  assert.equal(run.note, "You stopped it.");
  assert.ok(run.endedAt);
});

test("a retry that can't start says so on its pass", async () => {
  const run: ScheduledRun = { dueAt: new Date(today(2)).toISOString(), passes: [] };
  const d = deps(() => yoloOf("signup", ["failed"], today(2)), {
    retry: async () => {
      throw new Error("Another YOLO run of its section has run since.");
    },
  });
  await runScheduled(run, schedule(), d, new AbortController().signal);
  assert.equal(run.passes[0]!.note, "Its failed sites weren't run again. Another YOLO run of its section has run since.");
});

test("a schedule of its profiles at the same time runs each section for all of them at once, its sites at once split between them, then each one's inbox cleanup", async () => {
  const run: ScheduledRun = { dueAt: new Date(today(2)).toISOString(), passes: [] };
  const d = deps((profile, section) => yoloOf(section, profile === "a" ? ["done", "needs-user"] : ["done"], today(2)));
  d.afterProfile = async (id) => void d.calls.push(`clean ${id} in use ${d.inUse()}`);
  d.hasAfter = (id) => id === "b";
  const all = schedule({ sections: ["prequal", "signup"], profiles: ["a", "b"], together: true, parallel: MAX_PARALLEL });
  await runScheduled(run, all, d, new AbortController().signal);
  const split = sharesOf(all, 2).join(",");
  assert.deepEqual(d.calls, [`yolo a,b prequal ${split}`, `yolo a,b signup ${split}`, "use b", "clean b in use b", "use a"], "no switch for a profile with nothing after its passes");
  assert.deepEqual(run.passes.map((p) => [p.name, p.section, p.state, p.done, p.needsYou]), [
    ["Sam", "prequal", "ended", 1, 1], ["Sam", "signup", "ended", 1, 1], ["Alex", "prequal", "ended", 1, 0], ["Alex", "signup", "ended", 1, 0],
  ]);
  assert.equal(d.inUse(), "a");
});

test("at the same time: a profile with no site to run says so, a stop ends it, and each section's failed sites run again together", async () => {
  const none = deps((profile, section) => (profile === "b" ? null : yoloOf(section, ["done"], today(2))));
  const run: ScheduledRun = { dueAt: new Date(today(2)).toISOString(), passes: [] };
  await runScheduled(run, schedule({ profiles: ["a", "b"], together: true, parallel: 2 }), none, new AbortController().signal);
  assert.deepEqual(run.passes.map((p) => [p.name, p.note ?? null]), [["Sam", null], ["Alex", "Every site is done."]]);

  const stopped = deps((_p, section) => ({ ...yoloOf(section, ["done", "queued"], today(2)), stopping: true }));
  const cut: ScheduledRun = { dueAt: run.dueAt, passes: [] };
  await runScheduled(cut, schedule({ sections: ["prequal", "signup"], profiles: ["a", "b"], together: true, parallel: 2 }), stopped, new AbortController().signal);
  assert.equal(cut.note, "You stopped it.");
  assert.deepEqual(stopped.calls, ["yolo a,b prequal 1,1"]);
  assert.deepEqual(cut.passes.filter((p) => p.section === "signup").map((p) => p.note), ["Not run: the scheduled run was stopped.", "Not run: the scheduled run was stopped."]);

  const failing = deps((profile, section) => yoloOf(section, profile === "a" ? ["failed", "done"] : ["failed"], today(2)));
  await runScheduled({ dueAt: run.dueAt, passes: [] }, schedule({ sections: ["signup"], profiles: ["a", "b"], together: true, parallel: 4 }), failing, new AbortController().signal);
  assert.deepEqual(failing.calls, ["yolo a,b signup 2,2", "retry a,b signup signup-0 signup-0"]);
});

test("a schedule's profiles at the same time are kept only for several profiles, at least one site at once each", () => {
  const profiles: ProfileRef[] = [{ id: "a", name: "Sam" }, { id: "b", name: "Alex" }];
  const asked = { sections: ["signup"], time: "02:00", repeat: "daily" };
  assert.deepEqual(checkSchedule({ ...asked, profiles: ["a", "b"], parallel: 1, together: true }, profiles), { sections: ["signup"], profiles: ["a", "b"], time: "02:00", repeat: "daily", parallel: 2, together: true });
  assert.equal(checkSchedule({ ...asked, profiles: ["a"], parallel: 3, together: true }, profiles).together, undefined, "one profile: one after another is the same");
  assert.throws(() => checkSchedule({ ...asked, profiles: ["a", "b"], parallel: 2, together: "yes" }, profiles), /Bad schedule/);
  assert.deepEqual(sharesOf(schedule({ parallel: 8, together: true }), 2), splitShares(Math.min(8, MAX_PARALLEL), 2), "8 as 4 and 4, on a computer that takes 8");
  assert.deepEqual(sharesOf(schedule({ parallel: 3 }), 1), [Math.min(3, MAX_PARALLEL)]);
});

test("the store keeps each account's scheduled run apart, and a run the app closed during reads as cut short", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-schedule-"));
  const store = new ScheduleStore(() => scheduleFile(dir), vault);
  assert.deepEqual(store.load("owner-1"), { schedule: null });
  const going: ScheduledRun = { dueAt: new Date(today(2)).toISOString(), retryAt: new Date(today(3)).toISOString(), passes: [{ profile: "a", name: "Sam", section: "signup", state: "running" }] };
  store.save("owner-1", { schedule: schedule(), handled: going.dueAt, last: going });
  store.save("owner-2", { schedule: schedule({ time: "05:00" }) });
  assert.equal(store.load("owner-2").schedule?.time, "05:00");
  // Going on: as it is.
  assert.equal(store.load("owner-1", going).last?.interrupted, undefined);
  const cut = store.load("owner-1").last!;
  assert.equal(cut.interrupted, true);
  assert.equal(cut.retryAt, undefined);
  assert.equal(cut.passes[0]!.state, "ended");
  // Sealed: no plaintext on disk.
  assert.doesNotMatch(readFileSync(scheduleFile(dir), "utf8"), /Sam|02:00/);
});

test("a damaged record is set aside and the user told, starting with none", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-schedule-"));
  writeFileSync(scheduleFile(dir), "not sealed");
  const told: string[] = [];
  const store = new ScheduleStore(() => scheduleFile(dir), vault, (m) => told.push(m));
  assert.deepEqual(store.load("owner-1"), { schedule: null });
  assert.match(told[0] ?? "", /couldn't be read/);
});
