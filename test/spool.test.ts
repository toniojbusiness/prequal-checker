// A spool runner's rules (src/main/spool.ts) with stand-in jobs: what may start beside what runs,
// across every profile, and how sites' loads are paced; and its job files.
import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { QuotaState } from "../src/main/codeQuota";
import { JOB_CEILING_MS, nextJob, NO_PROGRESS_MS, overdue, Pace, PACE, parseJob, Spool, type PaceRules, type SpoolEntry, type SpoolResult } from "../src/main/spool";
import { WALL_WAIT_MS } from "../src/main/yoloQueue";

const RULES: PaceRules = { ...PACE, parallel: 4 };

let made = 0;
/** A job for `site` in `profile` (whose address is its name), for `task`, on its own platform unless given one. */
function entry(site: string, profile = "Sr", task = "t1", options: { platform?: string; senders?: string[] } = {}): SpoolEntry {
  made++;
  return {
    job: { id: `${task}-${profile}-${site}-${made}`, task, profile, site, mode: "create-accounts", submittedAt: new Date(made * 1000).toISOString() },
    platform: options.platform ? { id: options.platform, name: options.platform, shared: true } : { id: `own:${site}`, name: site, shared: false },
    senders: options.senders ?? [`${site}.example`],
    email: `${profile.toLowerCase()}@example.com`,
  };
}

const open = (): QuotaState => ({ open: true });
const started = (step: ReturnType<typeof nextJob>) => ("start" in step ? step.start : null);

test("starts a waiting job when a lane is free, and none beyond --parallel", () => {
  const a = entry("alpha");
  assert.equal(started(nextJob([a], [], new Pace(), RULES, 0, open)), a);
  const busy = [entry("b1"), entry("b2"), entry("b3"), entry("b4")];
  const step = nextJob([a], busy, new Pace(), RULES, 0, open);
  assert.deepEqual(step, { wait: "all 4 lanes busy" });
});

test("never runs one site twice at once, across profiles: the other profile's job of it waits and another starts", () => {
  const running = entry("alpha", "Sr");
  const sameSite = entry("alpha", "Jr");
  const other = entry("bravo", "Jr");
  assert.equal(started(nextJob([sameSite, other], [running], new Pace(), RULES, 0, open)), other);
  const held = nextJob([sameSite], [running], new Pace(), RULES, 0, open);
  assert.ok("wait" in held && /alpha: it is running for another job/.test(held.wait));
});

test("runs two profiles' jobs at once", () => {
  const sr = entry("alpha", "Sr", "t1");
  const jr = entry("bravo", "Jr", "t2");
  const pace = new Pace();
  assert.equal(started(nextJob([sr, jr], [], pace, RULES, 0, open)), sr);
  pace.started(sr, 0);
  assert.equal(started(nextJob([jr], [sr], pace, RULES, RULES.spacingMs, open)), jr);
});

test("keeps sites' starts 4 s apart, and two of one shared platform 20 s apart", () => {
  const pace = new Pace();
  const a = entry("alpha", "Sr", "t1", { platform: "shopify" });
  const b = entry("bravo", "Sr", "t1", { platform: "shopify" });
  const c = entry("charlie");
  pace.started(a, 0);
  assert.deepEqual(nextJob([b, c], [a], pace, RULES, 1999, open), { wait: "spacing sites' starts" });
  // At 4 s the other platform's site starts; the Shopify one waits until 20 s.
  assert.equal(started(nextJob([b, c], [a], pace, RULES, 2000, open)), c);
  assert.equal(started(nextJob([b], [a], pace, RULES, 4999, open)), null);
  assert.equal(started(nextJob([b], [a], pace, RULES, 5000, open)), b);
});

test("a site runs again only 30 s after its last run ended, and at most 3 times in 15 minutes", () => {
  const pace = new Pace();
  const runs = [entry("alpha", "Sr"), entry("alpha", "Jr"), entry("alpha", "Sr"), entry("alpha", "Jr")];
  let now = 0;
  for (const run of runs.slice(0, 3)) {
    assert.equal(started(nextJob([run], [], pace, RULES, now, open)), run);
    pace.started(run, now);
    now += 60_000;
    pace.ended(run, { state: "done", reason: "" }, now);
    const soon = nextJob([runs[3]!], [], pace, RULES, now + 29_999, open);
    assert.ok("wait" in soon && /moments ago/.test(soon.wait));
    now += 30_000;
  }
  // Three started in the last 15 minutes: the fourth waits until the first leaves that window.
  const fourth = nextJob([runs[3]!], [], pace, RULES, now, open);
  assert.ok("wait" in fourth && /ran 3 times in 15 minutes/.test(fourth.wait));
  assert.equal(started(nextJob([runs[3]!], [], pace, RULES, 15 * 60_000 + 1, open)), runs[3]);
});

test("never runs two sites at once whose emails could be taken for each other's, whatever their profiles", () => {
  const running = entry("alpha", "Sr", "t1", { senders: ["mail.shop.com"] });
  const overlapping = entry("bravo", "Jr", "t2", { senders: ["shop.com"] });
  const step = nextJob([overlapping], [running], new Pace(), RULES, 10_000, open);
  assert.ok("wait" in step && /emails could be taken/.test(step.wait));
});

test("a platform that won't send an address a code holds that profile's job, not the other's", () => {
  const quota = (_platform: unknown, email: string): QuotaState => (email === "sr@example.com" ? { open: false, until: 9e12, reason: "Shopify won't send Sr codes" } : { open: true });
  const sr = entry("alpha", "Sr", "t1", { platform: "shopify" });
  const jr = entry("bravo", "Jr", "t1", { platform: "shopify" });
  assert.equal(started(nextJob([sr, jr], [], new Pace(), RULES, 0, quota)), jr);
});

test("counts the codes being asked for an address by its profile's running sites of the platform", () => {
  const seen: number[] = [];
  const quota = (_p: unknown, email: string, pending: number): QuotaState => {
    if (email === "sr@example.com") seen.push(pending);
    return pending >= 1 ? { open: false, until: 9e12, reason: "one at a time" } : { open: true };
  };
  const running = entry("alpha", "Sr", "t1", { platform: "sfcc" });
  const sr = entry("bravo", "Sr", "t1", { platform: "sfcc" });
  const jr = entry("charlie", "Jr", "t1", { platform: "sfcc" });
  const pace = new Pace();
  assert.equal(started(nextJob([sr, jr], [running], pace, RULES, 60_000, quota)), jr);
  assert.deepEqual(seen, [0, 1]);
});

test("a platform limited per computer counts its jobs running for every profile's address", () => {
  const seen: Array<[string, number, number]> = [];
  const quota = (_p: unknown, email: string, pending: number, pendingHere: number): QuotaState => {
    seen.push([email, pending, pendingHere]);
    return pendingHere >= 1 ? { open: false, until: 9e12, reason: "Koala makes one at a time here", computer: true } : { open: true };
  };
  const running = entry("alpha", "Sr", "t1", { platform: "koala" });
  const jr = entry("bravo", "Jr", "t1", { platform: "koala" });
  assert.deepEqual(nextJob([jr], [running], new Pace(), RULES, 60_000, quota), { wait: "bravo: koala codes are being asked for this address" });
  assert.deepEqual(seen, [["jr@example.com", 0, 0], ["jr@example.com", 0, 1]]);
});

test("after a bot wall no job starts for 6 s, the same after every wall in a row", () => {
  const pace = new Pace();
  const a = entry("alpha");
  const b = entry("bravo");
  pace.started(a, 0);
  pace.ended(a, { state: "skipped", reason: "bot check", wall: "showed a bot check" }, 1000);
  const held = nextJob([b], [], pace, RULES, 6999, open);
  assert.ok("wait" in held && /after a bot wall: alpha showed a bot check, so it is skipped for this run/.test(held.wait));
  assert.equal(started(nextJob([b], [], pace, RULES, 7000, open)), b);
  pace.started(b, 7000);
  pace.ended(b, { state: "skipped", reason: "bot check", wall: "showed a bot check" }, 8000);
  assert.equal(pace.wallUntil, 8000 + 6000);
});

test("of the jobs that may start, the task with fewest running goes first, then the oldest", () => {
  const running = entry("alpha", "Sr", "busy");
  const busyNext = entry("bravo", "Sr", "busy");
  const idleNext = entry("charlie", "Jr", "idle");
  assert.equal(started(nextJob([busyNext, idleNext], [running], new Pace(), RULES, 10_000, open)), idleNext);
  assert.equal(started(nextJob([busyNext, idleNext], [], new Pace(), RULES, 10_000, open)), busyNext);
});

test("reads a job file, and turns down one that isn't", () => {
  const job = parseJob("t1-sr-alpha-1", JSON.stringify({ task: "t1", profile: "Sam Sample", site: "alpha-signup", mode: "create-accounts", sites: "/Users/x/checkout", submittedAt: "2026-10-13T10:00:00.000Z" }));
  assert.deepEqual(job, { id: "t1-sr-alpha-1", task: "t1", profile: "Sam Sample", site: "alpha-signup", mode: "create-accounts", sites: "/Users/x/checkout", submittedAt: "2026-10-13T10:00:00.000Z" });
  assert.throws(() => parseJob("x", JSON.stringify({ task: "t1", profile: "Sr", site: "Alpha!", mode: "test" })), /not a site id/);
  assert.throws(() => parseJob("x", JSON.stringify({ task: "t1", profile: "Sr", site: "alpha", mode: "real" })), /mode/);
  assert.throws(() => parseJob("x", JSON.stringify({ task: "t1", profile: "Sr", site: "alpha", mode: "test", sites: "relative/path" })), /absolute/);
  assert.throws(() => parseJob("../x", "{}"), /isn't a job file name/);
});

test("a running job is overdue after 5 minutes with no progress line, or 12 minutes in all, and not before", () => {
  const limits = { noProgressMs: NO_PROGRESS_MS, ceilingMs: JOB_CEILING_MS };
  assert.equal(NO_PROGRESS_MS, 5 * 60_000);
  assert.equal(JOB_CEILING_MS, 12 * 60_000);
  const start = 1_000_000;
  assert.equal(overdue(start + 4 * 60_000, { startedMs: start, progressMs: start }, limits), null, "4 minutes quiet is not yet");
  assert.match(overdue(start + 5 * 60_000, { startedMs: start, progressMs: start }, limits) ?? "", /^No progress for 5 min/);
  // A line now and then keeps it going, up to the ceiling.
  assert.equal(overdue(start + 11 * 60_000, { startedMs: start, progressMs: start + 10 * 60_000 }, limits), null);
  assert.match(overdue(start + 12 * 60_000, { startedMs: start, progressMs: start + 11 * 60_000 + 59_000 }, limits) ?? "", /^No result after 12 min, the most a job may run/);
});

test("a job whose site shows a bot wall ends skipped for a bot check, and the next job waits out the wall", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "prequal-spool-wall-"));
  const starts = new Map<string, number>();
  const spool = new Spool({
    dir,
    mode: "test",
    rules: { ...PACE, parallel: 1, spacingMs: 0, siteGapMs: 0 },
    resolve: async (job) => ({ ...entry(job.site, job.profile, job.task), job }),
    quota: () => ({ open: true }),
    run: async (e) => {
      starts.set(e.job.site, Date.now());
      return e.job.site === "alpha" ? { state: "needs-user", reason: "It needs the bot check done.", need: "bot-check", wall: "showed a bot check" } : { state: "done", reason: "Sign-up sent." };
    },
    paused: async () => null,
    log: () => {},
    wallWaitMs: 300,
    tickMs: 20,
    pauseCheckMs: 0,
  });
  try {
    for (const [i, site] of ["alpha", "bravo"].entries()) {
      writeFileSync(path.join(dir, "jobs", `${site}.json`), JSON.stringify({ task: "t1", profile: "Sr", site, mode: "test", submittedAt: new Date(i).toISOString() }));
    }
    const loop = spool.loop();
    const result = (id: string) => path.join(dir, "results", `${id}.json`);
    for (let waited = 0; !existsSync(result("bravo")); waited += 20) {
      if (waited > 5000) throw new Error("bravo never ended");
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    spool.drain();
    await loop;
    const alpha = JSON.parse(readFileSync(result("alpha"), "utf8")) as SpoolResult;
    assert.equal(alpha.state, "skipped");
    assert.equal(alpha.reason, "bot check");
    assert.equal(alpha.wall, "showed a bot check");
    assert.equal(alpha.need, undefined);
    assert.equal((JSON.parse(readFileSync(result("bravo"), "utf8")) as SpoolResult).state, "done");
    assert.ok(starts.get("bravo")! - starts.get("alpha")! >= 290, `bravo started ${starts.get("bravo")! - starts.get("alpha")!} ms after the wall`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a bot wall's wait is 6 s", () => {
  assert.equal(WALL_WAIT_MS, 6000);
});
