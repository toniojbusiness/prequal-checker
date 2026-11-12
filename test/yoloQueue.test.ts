// A YOLO run's queue (src/main/yoloQueue.ts) with stand-in sites: how many run at once, never the
// same site twice, never two that may get the same email, a code-limited platform's codes counted
// across the sites running on it, the spacing between starts, bot walls and Stop.
import assert from "node:assert/strict";
import { availableParallelism, totalmem } from "node:os";
import { test } from "node:test";
import { type YoloRun, yoloLeft } from "../src/shared/types";
import type { Adapter } from "../src/main/adapters/types";
import type { QuotaState } from "../src/main/codeQuota";
import type { Platform } from "../src/main/platforms";
import { MAX_PARALLEL, nextStep, PARALLEL_CEILING, PARALLEL_FLOOR, parallelLimit, QueueGroup, runQueue, sendersOverlap, WALL_WAIT_MS, type QueueDeps, type Settled } from "../src/main/yoloQueue";

const site = (id: string, from?: string[], platform?: string): Adapter => ({
  kind: "signup", id, name: id, startUrl: `https://${id}.example/`, allowedDomains: [`${id}.example`],
  ...(from ? { emailed: { from } } : {}), ...(platform ? { platform } : {}),
  fill: async () => "submitted",
});

const platformOf = (a: Adapter): Platform => (a.platform ? { id: a.platform, name: a.platform, shared: true } : { id: `own:${a.id}`, name: a.name, shared: false });

function newRun(sites: Adapter[]): YoloRun {
  return { kind: "signup", test: true, startedAt: new Date().toISOString(), stopping: false, sites: sites.map((a) => ({ id: a.id, name: a.name, state: "queued", reason: "" })) };
}

/** Each site's run, as the queue saw it: when it started and ended, ms after the queue did, and its lane. */
interface Ran { id: string; start: number; end: number; lane: number }

/** Deps whose sites take `ms` each (or as `outcome` says), with `lanes` lanes; `ran` records each run. */
function deps(sites: Adapter[], over: Partial<QueueDeps<number>> & { ms?: number; outcome?: (a: Adapter) => Settled | Promise<Settled>; t0?: number } = {}) {
  // Queues compared with each other share one start, or a millisecond between their deps reads as an overlap.
  const t0 = over.t0 ?? Date.now();
  const ran: Ran[] = [];
  let now = 0;
  let most = 0;
  const made: QueueDeps<number> & { ran: Ran[]; most(): number } = {
    adapter: (id) => {
      const a = sites.find((s) => s.id === id);
      if (!a) throw new Error(`No site "${id}"`);
      return a;
    },
    platformOf,
    quota: () => ({ open: true }),
    runSite: async (adapter, lane) => {
      const entry: Ran = { id: adapter.id, start: Date.now() - t0, end: -1, lane };
      ran.push(entry);
      most = Math.max(most, ++now);
      try {
        if (over.outcome) return await over.outcome(adapter);
        await new Promise((resolve) => setTimeout(resolve, over.ms ?? 60));
        return { state: "done", reason: "Sign-up sent." };
      } finally {
        now--;
        entry.end = Date.now() - t0;
      }
    },
    lanes: [0, 1, 2, 3],
    gapMs: 0,
    spacingMs: 0,
    platformSpacingMs: 0,
    publish: () => {},
    ran,
    most: () => most,
    ...over,
  };
  return made;
}

/** Whether two runs went on at the same time. */
const overlap = (a: Ran, b: Ran) => a.start < b.end && b.start < a.end;

test("takes as many sites at once as it has lanes, each lane one site at a time, and every site once", async () => {
  const sites = ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => site(id));
  const run = newRun(sites);
  const d = deps(sites, { lanes: [0, 1, 2] });
  await runQueue(run, d);
  assert.equal(d.most(), 3);
  assert.deepEqual(d.ran.map((r) => r.id).sort(), sites.map((s) => s.id));
  for (const a of d.ran) for (const b of d.ran) if (a !== b && a.lane === b.lane) assert.ok(!overlap(a, b), `${a.id} and ${b.id} shared lane ${a.lane} at once`);
  assert.ok(run.sites.every((s) => s.state === "done" && s.startedAt && s.endedAt));
  assert.ok(run.endedAt);
});

test("with one lane, runs one site at a time, the next no sooner than the gap after the last ended", async () => {
  const sites = ["a", "b", "c"].map((id) => site(id));
  const d = deps(sites, { lanes: [0], gapMs: 100, ms: 30 });
  await runQueue(newRun(sites), d);
  assert.equal(d.most(), 1);
  for (let i = 1; i < d.ran.length; i++) assert.ok(d.ran[i]!.start - d.ran[i - 1]!.end >= 95, `site ${i + 1} started ${d.ran[i]!.start - d.ran[i - 1]!.end} ms after the last ended`);
});

test("never runs the same site twice at once, though the queue holds it twice", async () => {
  const sites = [site("a"), site("b")];
  const run = newRun(sites);
  run.sites.push({ id: "a", name: "a", state: "queued", reason: "" });
  const d = deps(sites, { ms: 80 });
  await runQueue(run, d);
  const as = d.ran.filter((r) => r.id === "a");
  assert.equal(as.length, 2);
  assert.ok(!overlap(as[0]!, as[1]!), "site a ran twice at once");
  assert.ok(overlap(d.ran.find((r) => r.id === "b")!, as[0]!), "b ran beside the first a");
});

test("never runs two sites at once that may get the same email, so each code goes to the site that asked", async () => {
  const sites = [
    site("store-a", ["store-a.com", "shopifyemail.com"], "shopify"),
    site("store-b", ["store-b.com", "shopifyemail.com"], "shopify"),
    site("mail-a", ["news@brand.com"]),
    site("mail-b", ["mail.brand.com"]),
    site("other", ["other.com"]),
    site("quiet"),
  ];
  const d = deps(sites, { ms: 80 });
  await runQueue(newRun(sites), d);
  const at = (id: string) => d.ran.find((r) => r.id === id)!;
  assert.ok(!overlap(at("store-a"), at("store-b")), "two Shopify stores waited for codes at once");
  assert.ok(!overlap(at("mail-a"), at("mail-b")), "a sender under the other's domain waited at once");
  assert.ok(overlap(at("store-a"), at("mail-a")) && overlap(at("store-a"), at("other")), "sites with other senders ran beside each other");
  assert.equal(d.ran.length, 6);
});

test("senders overlap on a shared domain or address, or one under the other's domain, and not otherwise", () => {
  assert.ok(sendersOverlap(["a.com", "shopifyemail.com"], ["b.com", "shopifyemail.com"]));
  assert.ok(sendersOverlap(["news@brand.com"], ["brand.com"]));
  assert.ok(sendersOverlap(["mail.brand.com"], ["brand.com"]));
  assert.ok(sendersOverlap(["news@mail.brand.com"], ["brand.com"]));
  assert.ok(!sendersOverlap(["news@brand.com"], ["help@brand.com"]), "two addresses only when the same");
  assert.ok(!sendersOverlap(["brand.com"], ["otherbrand.com"]));
  assert.ok(!sendersOverlap([], ["brand.com"]));
});

test("counts the sites running on a code-limited platform as codes asked for, so it never asks more at once than it sends", async () => {
  // The platform sends the address one more code now, not two.
  const sent = 4;
  const limit = 5;
  const sites = [site("s1", ["s1.com"], "kroger"), site("s2", ["s2.com"], "kroger"), site("s3", ["s3.com"], "kroger"), site("x")];
  const quota = (a: Adapter, pending: number): QuotaState => (a.platform === "kroger" && sent + pending >= limit ? { open: false, until: Date.now() + 200, reason: "Kroger has sent this address its codes" } : { open: true });
  const d = deps(sites, { quota, ms: 60 });
  await runQueue(newRun(sites), d);
  const krogers = d.ran.filter((r) => r.id.startsWith("s"));
  assert.equal(krogers.length, 3);
  for (const a of krogers) for (const b of krogers) if (a !== b) assert.ok(!overlap(a, b), `${a.id} and ${b.id} asked Kroger for codes at once`);
  assert.ok(overlap(d.ran.find((r) => r.id === "x")!, krogers[0]!), "a site on another platform ran beside them");
});

test("marks the sites whose platform sends no codes now as waiting, runs the others first, then waits for the platform", async () => {
  // Shopify opens 300 ms after the queue first asks, and not before a and b have started, as a busy
  // machine can start them later than that.
  let openAt: number | undefined;
  const sites = [site("shop", ["shop.com"], "shopify"), site("a"), site("b")];
  const run = newRun(sites);
  const waits: string[] = [];
  const d = deps(sites, {
    ms: 30,
    quota: (a) => {
      if (a.platform !== "shopify") return { open: true };
      openAt ??= Date.now() + 300;
      return Date.now() < openAt || d.ran.length < 2 ? { open: false, until: Math.max(openAt, Date.now() + 50), reason: "Shopify sends one address about 5 codes per 65 min" } : { open: true };
    },
    publish: (r) => {
      if (r.waiting?.limit) waits.push(r.waiting.reason);
    },
  });
  const seen: Array<string | undefined> = [];
  const runSite = d.runSite;
  d.runSite = async (a, lane, entry) => {
    seen.push(run.sites[0]!.deferred?.reason);
    return runSite(a, lane, entry);
  };
  await runQueue(run, d);
  assert.deepEqual(d.ran.map((r) => r.id), ["a", "b", "shop"]);
  assert.match(seen[0] ?? "", /^Waits for shopify to send this address codes again, about /);
  assert.ok(d.ran[2]!.start >= 280, "shop waited for its platform");
  assert.equal(run.sites[0]!.deferred, undefined, "no longer marked waiting once it ran");
  assert.ok(waits.some((w) => /^The site left waits for its platform: Shopify sends/.test(w)));
  openAt = 0;
});

test("a site its platform refused goes back in the queue, waiting for the platform, and runs again once it reopens", async () => {
  // BigCommerce reopens 200 ms after it refused, and not before the site has been shown waiting for
  // it, as a busy machine can take longer than that to look again.
  let openAt = 0;
  let shown = false;
  const sites = [site("big", undefined, "bigcommerce"), site("a")];
  const run = newRun(sites);
  const refusedBefore: boolean[] = [];
  const d = deps(sites, {
    quota: (a) => (a.platform === "bigcommerce" && openAt && (Date.now() < openAt || !shown) ? { open: false, until: Math.max(openAt, Date.now() + 50), reason: "BigCommerce stopped making this address new accounts", accounts: true } : { open: true }),
  });
  d.runSite = async (a, _lane, entry) => {
    if (a.id !== "big") return { state: "done", reason: "Sign-up sent." };
    refusedBefore.push(!!entry.platformRefused);
    if (entry.platformRefused) return { state: "done", reason: "Sign-up sent." };
    openAt = Date.now() + 200;
    const until = new Date(openAt).toISOString();
    return { state: "queued", reason: "BigCommerce didn't make the account", deferred: { until, reason: "BigCommerce didn't make the account" } };
  };
  const deferred: Array<string | undefined> = [];
  d.publish = (r) => {
    if (r.sites[0]!.state === "queued" && r.sites[0]!.platformRefused) deferred.push(r.sites[0]!.deferred?.reason);
    shown ||= deferred.some((reason) => reason?.startsWith("Waits for bigcommerce"));
  };
  const t0 = Date.now();
  await runQueue(run, d);
  assert.deepEqual(refusedBefore, [false, true], "run again once, told it was refused before");
  assert.ok(Date.now() - t0 >= 190, "waited for the platform to reopen");
  assert.ok(deferred.some((r) => r && /^Waits for bigcommerce to make this address new accounts again, about /.test(r)), `shown waiting: ${deferred.join(" | ")}`);
  assert.equal(run.sites[0]!.state, "done");
  assert.equal(run.sites[0]!.deferred, undefined);
});

test("a run the user started runs its failed sites once more at its end, after the retry wait, but not permanent failures nor skipped sites", async () => {
  const sites = ["flaky", "cert", "bug", "wall", "person", "ok"].map((id) => site(id));
  const run = newRun(sites);
  const tries = new Map<string, number>();
  const d = deps(sites);
  d.retryAfterMs = 150;
  d.runSite = async (a) => {
    const n = (tries.get(a.id) ?? 0) + 1;
    tries.set(a.id, n);
    switch (a.id) {
      case "flaky": return n === 1 ? { state: "failed", reason: 'Timed out waiting for "#careerform"' } : { state: "done", reason: "Sign-up sent." };
      case "cert": return { state: "failed", reason: "net::ERR_CERT_DATE_INVALID loading https://cert.example/" };
      case "bug": return { state: "failed", reason: "Page script failed: TypeError: (el.value || \"\").trim is not a function" };
      case "wall": return { state: "skipped", reason: "bot check" };
      case "person": return { state: "done", reason: "Account already exists: this person has one here (another profile, Sam), and the site allows one per person.", account: "existing" };
      default: return { state: "done", reason: "Sign-up sent." };
    }
  };
  const waits: string[] = [];
  d.publish = (r) => {
    if (r.waiting) waits.push(r.waiting.reason);
  };
  const t0 = Date.now();
  await runQueue(run, d);
  assert.deepEqual(Object.fromEntries(tries), { flaky: 2, cert: 1, bug: 1, wall: 1, person: 1, ok: 1 });
  assert.ok(Date.now() - t0 >= 140, "waited before the retry");
  assert.ok(waits.some((w) => /^The site that failed runs once more at /.test(w)), waits.join(" | "));
  const flaky = run.sites.find((s) => s.id === "flaky")!;
  assert.equal(flaky.state, "done");
  assert.equal(flaky.retried, true);
  assert.equal(flaky.account, undefined);
  assert.equal(run.sites.find((s) => s.id === "person")!.account, "existing", "its account already there, kept with the entry");
  assert.ok(run.retriedAt && run.endedAt);
  assert.equal(run.waiting, undefined);
});

test("a failed site is run once more only once, and not at all without the retry wait set or once Stop is clicked", async () => {
  const sites = [site("down")];
  const fails = async (): Promise<Settled> => ({ state: "failed", reason: "Timed out" });
  const once = newRun(sites);
  const d = deps(sites, { outcome: fails });
  d.retryAfterMs = 0;
  await runQueue(once, d);
  assert.equal(d.ran.length, 2, "run, then once more");
  const none = deps(sites, { outcome: fails });
  await runQueue(newRun(sites), none);
  assert.equal(none.ran.length, 1, "no retry for a run that isn't the user's");
  const stopped = newRun(sites);
  const s = deps(sites, { outcome: fails });
  s.retryAfterMs = 5000;
  let end: (() => void) | null = null;
  s.onWait = (e) => {
    end = e;
  };
  // Stop, a moment into the wait, as the app's does: stopping set, and the wait ended.
  s.publish = (r) => {
    if (r.waiting) setTimeout(() => {
      r.stopping = true;
      end?.();
    }, 20);
  };
  const t0 = Date.now();
  await runQueue(stopped, s);
  assert.ok(Date.now() - t0 < 2000, "Stop ended the wait");
  assert.equal(s.ran.length, 1);
  assert.equal(stopped.sites[0]!.state, "failed");
});

test("at its end, a run looks in Gmail once more for the codes and links that came late, and runs those sites again, once", async () => {
  const sites = [site("linked", ["linked.com"]), site("coded", ["coded.com"]), site("never", ["never.com"]), site("asks"), site("ok")];
  sites[0]!.emailed = { from: ["linked.com"], link: "linked.example" };
  const run = newRun(sites);
  const d = deps(sites);
  const runs: Array<{ id: string; late?: string }> = [];
  d.runSite = async (a, _lane, entry) => {
    runs.push({ id: a.id, ...(entry.lateEmail ? { late: entry.lateEmail.kind } : {}) });
    if (entry.lateEmail) return { state: "done", reason: "Sign-up sent, and the link it emailed you was opened." };
    if (a.id === "asks") return { state: "needs-user", reason: "Your profile has no answer for: Shoe size", need: "question" };
    if (a.id === "ok") return { state: "done", reason: "Sign-up sent." };
    const what = a.id === "linked" ? "link" : "code";
    return { state: "needs-user", reason: `Sign-up sent, but it may not be finished. No email from ${a.id} with a ${what} reached your Gmail in 45 seconds.`, need: "code" };
  };
  const looked: Array<{ id: string; kind: string; since: number }> = [];
  d.emailCame = async (a, kind, since) => {
    looked.push({ id: a.id, kind, since });
    return a.id !== "never";
  };
  await runQueue(run, d);
  assert.deepEqual(looked.map((l) => `${l.id} ${l.kind}`), ["linked link", "coded code", "never code"], "only the sites whose email didn't come, each as its site emails");
  assert.ok(looked.every((l) => l.since > 0 && l.since <= Date.now()), "from when each site's run started");
  assert.deepEqual(runs.slice(5), [{ id: "linked", late: "link" }, { id: "coded", late: "code" }], "run again once each, told the email came late");
  const at = (id: string) => run.sites.find((s) => s.id === id)!;
  assert.equal(at("linked").state, "done");
  assert.equal(at("never").state, "needs-user", "left under Needs you as it was");
  assert.equal(at("asks").state, "needs-user");
  assert.ok(run.endedAt);
});

test("without a Gmail sweep, a site whose email didn't come is left under Needs you", async () => {
  const sites = [site("coded", ["coded.com"])];
  const d = deps(sites, { outcome: async () => ({ state: "needs-user", reason: "No email from coded with a code reached your Gmail in 45 seconds.", need: "code" }) });
  const run = newRun(sites);
  await runQueue(run, d);
  assert.equal(d.ran.length, 1);
  assert.equal(run.sites[0]!.state, "needs-user");
});

test("spaces the starts of sites running at once", async () => {
  const sites = ["a", "b", "c", "d"].map((id) => site(id));
  const d = deps(sites, { spacingMs: 100, ms: 500 });
  await runQueue(newRun(sites), d);
  assert.equal(d.most(), 4);
  const starts = d.ran.map((r) => r.start).sort((x, y) => x - y);
  for (let i = 1; i < starts.length; i++) assert.ok(starts[i]! - starts[i - 1]! >= 95, `starts ${starts[i]! - starts[i - 1]!} ms apart`);
});

test("after a bot wall, skips that site for the run and starts no site until the wait is over, while those running go on", async () => {
  const sites = ["wall", "slow", "next"].map((id) => site(id));
  const run = newRun(sites);
  const reasons: string[] = [];
  const d = deps(sites, {
    lanes: [0, 1],
    wallWaitMs: 400,
    outcome: async (a) => {
      await new Promise((resolve) => setTimeout(resolve, a.id === "wall" ? 20 : a.id === "slow" ? 200 : 20));
      return a.id === "wall" ? { state: "needs-user", reason: "It needs the bot check done.", need: "bot-check", wall: "showed a bot check" } : { state: "done", reason: "Sign-up sent." };
    },
    publish: (r) => {
      if (r.waiting && !reasons.includes(r.waiting.reason)) reasons.push(r.waiting.reason);
    },
  });
  await runQueue(run, d);
  const at = (id: string) => d.ran.find((r) => r.id === id)!;
  assert.ok(at("next").start - at("wall").end >= 390, `next started ${at("next").start - at("wall").end} ms after the wall`);
  assert.ok(at("slow").end < at("next").start && at("slow").end - at("wall").end < 300, "the site running beside it went on");
  assert.deepEqual(reasons, ["wall showed a bot check, so it is skipped for this run, and the next site starts in 1 s."]);
  assert.equal(run.waiting, undefined);
  const walled = run.sites.find((s) => s.id === "wall")!;
  assert.equal(walled.state, "skipped");
  assert.equal(walled.reason, "bot check");
  assert.equal(walled.need, undefined);
  assert.equal(d.ran.filter((r) => r.id === "wall").length, 1, "the walled site isn't run again");
  assert.ok(!yoloLeft(run).includes(walled), "Continue doesn't take it either");
});

test("a bot wall's wait is a flat 6 s, the same after walls in a row", async () => {
  assert.equal(WALL_WAIT_MS, 6000);
  const sites = ["one", "two", "next"].map((id) => site(id));
  const run = newRun(sites);
  const seen = new Set<string>();
  const lengths: number[] = [];
  const d = deps(sites, {
    lanes: [0],
    outcome: async (a) => (a.id === "next" ? { state: "done", reason: "Sign-up sent." } : { state: "failed", reason: "Bot check", wall: "showed a bot check" }),
    // Published as the site ends: how long from then.
    publish: (r) => {
      if (r.waiting && !seen.has(r.waiting.until)) {
        seen.add(r.waiting.until);
        lengths.push(Date.parse(r.waiting.until) - Date.now());
      }
    },
    // Go on now, so the test doesn't wait them out.
    onWait: (end) => {
      if (end) setTimeout(end, 10);
    },
  });
  await runQueue(run, d);
  assert.equal(lengths.length, 2);
  for (const ms of lengths) assert.ok(ms > 5950 && ms <= 6000, `waited ${ms} ms`);
  assert.deepEqual(run.sites.map((s) => s.state), ["skipped", "skipped", "done"]);
});

test("Go on now ends a bot wall's wait early", async () => {
  const sites = ["wall", "next"].map((id) => site(id));
  let end: (() => void) | null = null;
  const d = deps(sites, {
    lanes: [0],
    wallWaitMs: 60_000,
    outcome: async (a) => (a.id === "wall" ? { state: "failed", reason: "Bot check", wall: "showed a bot check" } : { state: "done", reason: "Sign-up sent." }),
    onWait: (e) => {
      end = e;
      if (e) setTimeout(e, 50);
    },
  });
  const started = Date.now();
  await runQueue(newRun(sites), d);
  assert.ok(Date.now() - started < 2000);
  assert.equal(end, null, "no wait is left to end");
});

test("Stop starts no more sites, lets those running finish, and ends the run with the rest queued", async () => {
  const sites = ["a", "b", "c", "d", "e"].map((id) => site(id));
  const run = newRun(sites);
  const d = deps(sites, { lanes: [0, 1], ms: 150 });
  setTimeout(() => (run.stopping = true), 50);
  await runQueue(run, d);
  assert.deepEqual(run.sites.map((s) => s.state), ["done", "done", "queued", "queued", "queued"]);
  assert.ok(run.endedAt);
});

test("a site gone from the app, or whose run throws, fails with why and the queue goes on", async () => {
  const sites = [site("a"), site("boom")];
  const run = newRun(sites);
  run.sites.unshift({ id: "gone", name: "Gone", state: "queued", reason: "" });
  const d = deps(sites, {
    outcome: async (a) => {
      if (a.id === "boom") throw new Error("The page crashed");
      return { state: "done", reason: "Sign-up sent." };
    },
  });
  await runQueue(run, d);
  assert.deepEqual(run.sites.map((s) => [s.id, s.state, s.reason]), [["gone", "failed", 'No site "gone"'], ["a", "done", "Sign-up sent."], ["boom", "failed", "The page crashed"]]);
});

test("the next step holds back a site only for those running, and marks one its platform won't send codes as waiting", async () => {
  const shop = site("shop", ["shop.com"], "shopify");
  const other = site("other", ["brand.com"]);
  const running = site("running", ["news@brand.com"]);
  const run = newRun([other, shop]);
  const quota = (a: Adapter): QuotaState => (a.platform === "shopify" ? { open: false, until: Date.now() + 60_000, reason: "Shopify is out" } : { open: true });
  const d = { adapter: (id: string) => [shop, other, running].find((s) => s.id === id)!, platformOf, quota };
  assert.deepEqual(await nextStep(run, [running], d), { wait: "running" });
  assert.equal(run.sites[0]!.deferred, undefined, "held back by the site running, not waiting for codes");
  assert.match(run.sites[1]!.deferred?.reason ?? "", /^Waits for shopify /);
  const step = await nextStep(newRun([shop]), [], d);
  assert.ok("wait" in step && step.wait === "codes" && step.reason === "Shopify is out");
});

test("the next step counts a platform's sites running in other profiles' queues too, for a limit per computer, and says its sites wait for this computer", async () => {
  const brand = site("brand", undefined, "koala");
  const theirs = site("their-brand", undefined, "koala");
  const asked: Array<[number, number]> = [];
  // Koala has made 3 on this computer: one more may start, unless one runs already anywhere on it.
  const quota = (_a: Adapter, pending: number, pendingHere: number): QuotaState => {
    asked.push([pending, pendingHere]);
    return 3 + pendingHere < 4 ? { open: true } : { open: false, until: Date.now() + 60_000, reason: "Koala is out", accounts: true, computer: true };
  };
  const d = { adapter: (id: string) => [brand, theirs].find((s) => s.id === id)!, platformOf, quota };
  assert.deepEqual(await nextStep(newRun([brand]), [], d, new Map(), [theirs]), { wait: "running" }, "held back by the other profile's Koala run");
  assert.deepEqual(asked, [[0, 0], [0, 1]]);
  const step = await nextStep(newRun([brand]), [], d, new Map(), []);
  assert.ok("start" in step && step.start.id === "brand");
  const closed = newRun([brand]);
  const shut = (): QuotaState => ({ open: false, until: Date.now() + 60_000, reason: "Koala is out", accounts: true, computer: true });
  await nextStep(closed, [], { ...d, quota: shut });
  assert.match(closed.sites[0]!.deferred?.reason ?? "", /^Waits for koala to make new accounts on this computer again, about /);
});

test("a site that says stop (the free trial's sign-ups used) isn't run: the queue starts no other, those running finish, and the rest stay queued for Continue", async () => {
  const sites = ["a", "b", "c", "d", "e", "f"].map((id) => site(id));
  const run = newRun(sites);
  const USED_UP = "You've used your free trial's 30 sign-ups. Choose a plan to keep signing up.";
  // Lanes of two: "c" is refused as "b" still runs.
  const d = deps(sites, {
    lanes: [0, 1],
    outcome: async (a) => {
      if (a.id >= "c") return { state: "queued", reason: USED_UP, stop: true };
      await new Promise((resolve) => setTimeout(resolve, a.id === "b" ? 120 : 20));
      return { state: "done", reason: "Sign-up sent." };
    },
  });
  await runQueue(run, d);
  assert.deepEqual(run.sites.map((s) => s.state), ["done", "done", "queued", "queued", "queued", "queued"]);
  assert.equal(run.sites[2]?.startedAt, undefined, "the refused site is left as it was");
  assert.deepEqual([run.stopping, run.stoppedFor, !!run.endedAt], [true, USED_UP, true]);
  assert.ok(!d.ran.some((r) => r.id > "c"), "no site after it starts");
});

test("several profiles' queues at once never run the same site twice at once in any of them, each in its own lanes", async () => {
  const sites = ["a", "b", "c", "d"].map((id) => site(id));
  const group = new QueueGroup();
  const runs = [newRun(sites), newRun(sites)];
  // Each queue's sites, as its own deps see them, timed from the same start.
  const t0 = Date.now();
  const both = [deps(sites, { lanes: [0, 1], group, inbox: "sam@example.com", t0 }), deps(sites, { lanes: [2, 3], group, inbox: "jr@example.com", t0 })];
  await Promise.all(runs.map((run, i) => runQueue(run, both[i]!)));
  const ran = both.flatMap((d) => d.ran);
  assert.equal(ran.length, 8, "every site once for each profile");
  for (const a of ran) for (const b of ran) if (a !== b && a.id === b.id) assert.ok(!overlap(a, b), `${a.id} ran twice at once`);
  for (const [i, d] of both.entries()) assert.ok(d.ran.every((r) => [i * 2, i * 2 + 1].includes(r.lane)), "each in its own lanes");
  assert.ok(runs.every((run) => run.endedAt && run.sites.every((s) => s.state === "done")));
});

test("several profiles' queues space their starts as one queue does, and a shared platform's across them", async () => {
  const sites = ["a", "b", "c"].map((id) => site(id, undefined, "shopify"));
  const group = new QueueGroup();
  const both = [deps(sites, { lanes: [0, 1], group, spacingMs: 0, platformSpacingMs: 40, ms: 10 }), deps(sites.map((a) => ({ ...a, id: `${a.id}2`, name: `${a.name}2` })), { lanes: [2, 3], group, spacingMs: 0, platformSpacingMs: 40, ms: 10 })];
  const second = sites.map((a) => ({ ...a, id: `${a.id}2`, name: `${a.name}2` }));
  await Promise.all([runQueue(newRun(sites), both[0]!), runQueue(newRun(second), both[1]!)]);
  const starts = both.flatMap((d) => d.ran.map((r) => r.start)).sort((x, y) => x - y);
  for (let i = 1; i < starts.length; i++) assert.ok(starts[i]! - starts[i - 1]! >= 35, `two Shopify sites started ${starts[i]! - starts[i - 1]!} ms apart: ${starts.join(", ")}`);
});

test("several profiles' queues take turns at starts: one whose sites end at once doesn't take them all", async () => {
  const sites = ["a", "b", "c", "d"].map((id) => site(id));
  const second = sites.map((a) => ({ ...a, id: `${a.id}2`, name: `${a.name}2` }));
  const group = new QueueGroup();
  const order: string[] = [];
  const quick = (list: Adapter[], who: string) => deps(list, { lanes: [0, 1], group, spacingMs: 20, outcome: async (a) => {
    order.push(who);
    await new Promise((resolve) => setTimeout(resolve, 2));
    return { state: "needs-user", reason: "Please choose your home park." };
  } });
  await Promise.all([runQueue(newRun(sites), quick(sites, "sam")), runQueue(newRun(second), quick(second, "jr"))]);
  assert.equal(order.length, 8);
  // Never one profile's three in a row while the other had sites to start.
  assert.doesNotMatch(order.slice(0, 6).join(","), /(sam,sam,sam|jr,jr,jr)/, order.join(","));
});

test("two sites that may get the same email wait for each other across queues of one inbox, not of two", async () => {
  const sites = [site("x", ["codes@mail.example"]), site("y", ["codes@mail.example"])];
  const run = async (inboxes: [string, string]) => {
    const group = new QueueGroup();
    const t0 = Date.now();
    const both = inboxes.map((inbox, i) => deps([sites[i]!], { lanes: [i], group, inbox, ms: 60, t0 }));
    await Promise.all(both.map((d, i) => runQueue(newRun([sites[i]!]), d)));
    return overlap(both[0]!.ran[0]!, both[1]!.ran[0]!);
  };
  assert.equal(await run(["sam@example.com", "Sam@Example.com"]), false, "one inbox: each code goes to the site that asked");
  assert.equal(await run(["sam@example.com", "jr@example.com"]), true, "two inboxes: each its own");
});

test("the most sites at once is set by the computer's memory and cores, 2 to 8", () => {
  const GB = 2 ** 30;
  // The measured computer: an Apple M3 Pro, 36 GB and 12 cores.
  assert.equal(parallelLimit(36 * GB, 12), 8);
  assert.equal(parallelLimit(8 * GB, 8), 4, "an 8 GB laptop");
  assert.equal(parallelLimit(16 * GB, 10), 6);
  assert.equal(parallelLimit(24 * GB, 12), 8);
  assert.equal(parallelLimit(12 * GB, 8), 5);
  assert.equal(parallelLimit(7.8 * GB, 8), 4, "an 8 GB computer that reports a little less");
  assert.equal(parallelLimit(16 * GB, 6), 4, "few cores hold it below its memory's");
  assert.equal(parallelLimit(16 * GB, 4), PARALLEL_FLOOR);
  assert.equal(parallelLimit(4 * GB, 2), PARALLEL_FLOOR, "never under 2");
  assert.equal(parallelLimit(128 * GB, 32), PARALLEL_CEILING, "never over 8");
  assert.equal(PARALLEL_CEILING, 8);
  assert.equal(MAX_PARALLEL, parallelLimit(totalmem(), availableParallelism()), "this computer's");
});
