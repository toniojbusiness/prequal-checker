// A spool runner (src/main/spool.ts) inside Electron, over local pages: jobs dropped into its
// folder by two workers for two profiles run at once, each site in a hidden window of its job's
// profile's browser storage (src/main/profiles.ts withProfile), each job gets its result and log,
// a job dropped in while others run is picked up, and drain() lets running jobs end.
import { app, session } from "electron";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fillSteps } from "../src/main/adapters/stepFiller";
import type { Adapter, AdapterContext } from "../src/main/adapters/types";
import { keepInBackground } from "../src/main/background";
import { Cdp } from "../src/main/cdp";
import { hiddenLane } from "../src/main/lanes";
import { addProfile, openProfiles, profileDir, profilePartition, withProfile, type Vault } from "../src/main/profiles";
import { PACE, Spool, type SpoolJob, type SpoolResult } from "../src/main/spool";
import { testProfile } from "./profile";

keepInBackground();

const page = (title: string, body: string) => "data:text/html," + encodeURIComponent(`<!doctype html><title>${title}</title>${body}`);
const form = (title: string) => page(title, `<form onsubmit="return false">
  <label for="fn">First name</label><input id="fn" name="firstName" autocomplete="given-name">
  <label for="em">Email</label><input id="em" type="email" name="email" autocomplete="email">
  <label for="pw">Password</label><input id="pw" type="password" name="password" autocomplete="new-password">
  <button type="submit">Create account</button>
</form>`);

const SITES: Adapter[] = ["alpha", "bravo", "charlie", "delta", "echo"].map((id) => ({
  kind: "signup", id, name: id, startUrl: form(`${id} join`), allowedDomains: ["example.com"],
  fill: (ctx) => fillSteps(ctx, { next: /^continue$/i, submit: /^create account$/i, signUp: true, maxSteps: 2 }),
}));

const vault: Vault = { encrypt: (text) => Buffer.from(text, "utf8"), decrypt: (data) => data.toString("utf8") };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const results: Array<[string, string | null]> = [];
async function check(name: string, body: () => Promise<void>): Promise<void> {
  try {
    await body();
    results.push([name, null]);
  } catch (err) {
    results.push([name, err instanceof Error ? err.stack ?? err.message : String(err)]);
  }
}

/** Drops a job into the spool as a worker does: written whole, then renamed in. */
function submit(dir: string, task: string, profile: string, site: string): string {
  const id = `${task}-${profile.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${site}-${Date.now()}`;
  const job: Omit<SpoolJob, "id"> = { task, profile, site, mode: "test", submittedAt: new Date().toISOString() };
  writeFileSync(path.join(dir, "jobs", `${id}.json.tmp`), JSON.stringify(job));
  renameSync(path.join(dir, "jobs", `${id}.json.tmp`), path.join(dir, "jobs", `${id}.json`));
  return id;
}

app.on("window-all-closed", () => {});

app.whenReady().then(async () => {
  await check("runs two workers' jobs for two profiles at once, each in its profile, picks up a job dropped in mid-run, and drains", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "prequal-spool-"));
    const userData = path.join(root, "userData");
    const dir = path.join(root, "spool");
    let stop: (() => Promise<void>) | null = null;
    try {
      openProfiles(userData, vault);
      // The process's own profile is now Junior: each job's run is in its own profile whatever it is.
      addProfile("Junior", false);
      const sr = withProfile("Profile 1", () => ({ dir: profileDir(), partition: profilePartition() }));
      const jr = withProfile("junior", () => ({ dir: profileDir(), partition: profilePartition() }));
      assert.notEqual(sr.partition, jr.partition);

      const ran: Array<{ id: string; site: string; profile: string; start: number; end: number; partition: string; ownStorage: boolean; dirAfter: string; filled: string }> = [];
      let now = 0;
      let most = 0;
      const lines: string[] = [];
      const spool = new Spool({
        dir,
        mode: "test",
        rules: { ...PACE, parallel: 4, spacingMs: 50, siteGapMs: 100 },
        resolve: async (job) => {
          const adapter = SITES.find((s) => s.id === job.site);
          if (!adapter) throw new Error(`No site "${job.site}"`);
          return { job, platform: { id: `own:${job.site}`, name: job.site, shared: false }, senders: [`${job.site}.example`], email: `${job.profile}@example.com` };
        },
        quota: () => ({ open: true }),
        run: (entry, say) => withProfile(entry.job.profile, async () => {
          const adapter = SITES.find((s) => s.id === entry.job.site)!;
          most = Math.max(most, ++now);
          const start = Date.now();
          const lane = hiddenLane({ partition: profilePartition(), width: 1000, height: 700, allowed: (_a, url) => url.startsWith("data:") });
          try {
            lane.open(adapter);
            const cdp = new Cdp(lane.contents, new AbortController().signal);
            cdp.attach();
            const ctx: AdapterContext = { cdp, profile: testProfile, allowSubmit: false, log: say, handOff: async (reason) => { throw new Error(`Handed off: ${reason}`); } };
            await cdp.goto(adapter.startUrl);
            const outcome = await adapter.fill(ctx);
            const filled = await cdp.evaluate<string>("document.title + ' ' + fn.value");
            cdp.detach();
            // Long enough for the others to start meanwhile.
            await sleep(700);
            say(`TEST ${adapter.id} ready-to-submit: ${outcome}`);
            ran.push({ id: entry.job.id, site: adapter.id, profile: entry.job.profile, start, end: Date.now(), partition: profilePartition(), ownStorage: lane.contents.session === session.fromPartition(profilePartition()), dirAfter: profileDir(), filled });
            return { state: "done" as const, reason: outcome, evidence: [`RUN ${adapter.id} PAGE ${filled}`] };
          } finally {
            lane.close();
            now--;
          }
        }),
        paused: async () => null,
        log: (line) => lines.push(line),
        tickMs: 50,
      });
      // Two workers, two profiles; alpha for both, which must never run twice at once.
      const first = [
        submit(dir, "wave-a", "Profile 1", "alpha"),
        submit(dir, "wave-a", "Junior", "alpha"),
        submit(dir, "wave-b", "Junior", "bravo"),
        submit(dir, "wave-b", "Profile 1", "charlie"),
      ];
      const loop = spool.loop();
      stop = async () => {
        spool.drain();
        await loop;
      };
      // Once the first jobs are running, a third worker drops one in.
      for (let waited = 0; !ran.length && now === 0; waited += 50) {
        if (waited > 15_000) throw new Error(`Nothing started:\n${lines.join("\n")}`);
        await sleep(50);
      }
      const late = submit(dir, "wave-c", "Junior", "delta");
      const ids = [...first, late];
      for (let waited = 0; !ids.every((id) => existsSync(path.join(dir, "results", `${id}.json`))); waited += 100) {
        if (waited > 30_000) throw new Error(`Not every job ended:\n${lines.join("\n")}`);
        await sleep(100);
      }
      spool.drain();
      await loop;

      assert.ok(most >= 3, `several ran at once (${most})`);
      const alphas = ran.filter((r) => r.site === "alpha").sort((a, b) => a.start - b.start);
      assert.equal(alphas.length, 2);
      assert.ok(alphas[0]!.end <= alphas[1]!.start, "alpha never ran for both profiles at once");
      const crossProfile = ran.some((a) => ran.some((b) => a.profile !== b.profile && a.start < b.end && b.start < a.end));
      assert.ok(crossProfile, "two profiles' jobs ran at the same time");
      for (const r of ran) {
        const theirs = r.profile === "Junior" ? jr : sr;
        assert.equal(r.partition, theirs.partition, `${r.id} ran in its profile's browser storage`);
        assert.ok(r.ownStorage, `${r.id}'s window was in that storage`);
        assert.equal(r.dirAfter, theirs.dir, `${r.id} was still in its own profile after its awaits`);
        assert.equal(r.filled, `${r.site} join ${testProfile.firstName}`);
      }
      for (const id of ids) {
        const result = JSON.parse(readFileSync(path.join(dir, "results", `${id}.json`), "utf8")) as SpoolResult;
        assert.equal(result.state, "done", `${id}: ${result.reason}`);
        assert.equal(result.reason, "final-step");
        assert.deepEqual(result.evidence, [`RUN ${result.site} PAGE ${result.site} join ${testProfile.firstName}`]);
        const log = readFileSync(result.log, "utf8");
        assert.match(log, new RegExp(`^SPOOL ${result.site} for ${result.task} in profile ${result.profile}, test, started`, "m"));
        assert.match(log, new RegExp(`^TEST ${result.site} ready-to-submit: final-step$`, "m"));
        assert.match(log, new RegExp(`^YOLO ${result.site} done: final-step$`, "m"));
        assert.ok(!existsSync(path.join(dir, "running", `${id}.json`)), `${id} is out of running/`);
      }
      const state = JSON.parse(readFileSync(path.join(dir, "state.json"), "utf8")) as { running: unknown[]; draining: boolean };
      assert.deepEqual(state.running, []);
      assert.equal(state.draining, true);
    } finally {
      await stop?.();
      rmSync(root, { recursive: true, force: true });
    }
  });

  await check("reports a job left running by a runner that ended, turns away another mode's job, waits while paused, and drains: a running job ends, a waiting one stays", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "prequal-spool-"));
    const dir = path.join(root, "spool");
    let stop: (() => Promise<void>) | null = null;
    try {
      const lines: string[] = [];
      let paused: string | null = "the captain's app is open";
      let ran = 0;
      let slow = false;
      const spool = new Spool({
        dir,
        mode: "test",
        rules: { ...PACE, parallel: 2, spacingMs: 0, siteGapMs: 0 },
        resolve: async (job) => {
          if (job.site !== "alpha") throw new Error(`No site "${job.site}"`);
          return { job, platform: { id: "own:alpha", name: "alpha", shared: false }, senders: [], email: "a@example.com" };
        },
        quota: () => ({ open: true }),
        run: async () => {
          ran++;
          if (slow) await sleep(600);
          return { state: "done", reason: "ok" };
        },
        paused: async () => paused,
        log: (line) => lines.push(line),
        tickMs: 20,
        pauseCheckMs: 0,
      });
      // As a runner that ended mid-run leaves it.
      writeFileSync(path.join(dir, "running", "old-1.json"), JSON.stringify({ task: "old", profile: "Sr", site: "alpha", mode: "test" }));
      writeFileSync(path.join(dir, "jobs", "real-1.json"), JSON.stringify({ task: "t", profile: "Sr", site: "alpha", mode: "create-accounts" }));
      writeFileSync(path.join(dir, "jobs", "ok-1.json"), JSON.stringify({ task: "t", profile: "Sr", site: "alpha", mode: "test" }));
      const loop = spool.loop();
      stop = async () => {
        spool.drain();
        await loop;
      };
      const result = (id: string) => JSON.parse(readFileSync(path.join(dir, "results", `${id}.json`), "utf8")) as SpoolResult;
      for (let waited = 0; !existsSync(path.join(dir, "results", "real-1.json")); waited += 20) {
        if (waited > 5000) throw new Error(lines.join("\n"));
        await sleep(20);
      }
      assert.equal(result("old-1").state, "stopped");
      assert.match(result("old-1").reason, /may be part done/);
      assert.equal(result("real-1").state, "failed");
      assert.match(result("real-1").reason, /runs test jobs, not create-accounts ones/);
      await sleep(300);
      assert.equal(ran, 0, "nothing starts while paused");
      assert.ok(lines.includes("SPOOL paused: the captain's app is open"));
      paused = null;
      for (let waited = 0; !existsSync(path.join(dir, "results", "ok-1.json")); waited += 20) {
        if (waited > 5000) throw new Error(lines.join("\n"));
        await sleep(20);
      }
      assert.equal(result("ok-1").state, "done");
      assert.equal(ran, 1);
      // Told to stop while a job runs: it ends, and the one waiting never starts.
      slow = true;
      writeFileSync(path.join(dir, "jobs", "slow-1.json"), JSON.stringify({ task: "t", profile: "Sr", site: "alpha", mode: "test" }));
      for (let waited = 0; ran < 2; waited += 20) {
        if (waited > 5000) throw new Error(lines.join("\n"));
        await sleep(20);
      }
      writeFileSync(path.join(dir, "jobs", "after-1.json"), JSON.stringify({ task: "t", profile: "Sr", site: "alpha", mode: "test" }));
      spool.drain();
      await loop;
      assert.equal(result("slow-1").state, "done", "the running job ended before the loop did");
      assert.equal(ran, 2);
      assert.ok(existsSync(path.join(dir, "jobs", "after-1.json")), "the waiting job is left for the next runner");
    } finally {
      await stop?.();
      rmSync(root, { recursive: true, force: true });
    }
  });

  await check("ends a stuck job at its no-progress limit and frees its lane for the next, and a drain doesn't wait past the ceiling on one that keeps talking", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "prequal-spool-"));
    const dir = path.join(root, "spool");
    let stop: (() => Promise<void>) | null = null;
    try {
      const lines: string[] = [];
      const stopped: string[] = [];
      const started: string[] = [];
      const spool = new Spool({
        dir,
        mode: "test",
        // One lane: the next job can start only once the stuck one's lane is freed.
        rules: { ...PACE, parallel: 1, spacingMs: 0, siteGapMs: 0, platformSpacingMs: 0 },
        resolve: async (job) => ({ job, platform: { id: `own:${job.site}`, name: job.site, shared: false }, senders: [`${job.site}.example`], email: "a@example.com" }),
        quota: () => ({ open: true }),
        run: (entry, say, files) => {
          started.push(entry.job.site);
          files.stop.addEventListener("abort", () => stopped.push(entry.job.site));
          // "alpha" hangs saying nothing (as Purple Martin Place did); "bravo" ends at once;
          // "charlie" says a progress line every 50 ms and never ends.
          if (entry.job.site === "alpha") return new Promise(() => {});
          if (entry.job.site === "bravo") return Promise.resolve({ state: "done", reason: "ok" });
          const timer = setInterval(() => say(`RUN ${entry.job.site} running: still at it`), 50);
          files.stop.addEventListener("abort", () => clearInterval(timer));
          return new Promise(() => {});
        },
        paused: async () => null,
        log: (line) => lines.push(line),
        tickMs: 20,
        pauseCheckMs: 0,
        noProgressMs: 300,
        jobCeilingMs: 1200,
      });
      writeFileSync(path.join(dir, "jobs", "a-1.json"), JSON.stringify({ task: "t", profile: "Sr", site: "alpha", mode: "test", submittedAt: "2026-10-14T00:00:01.000Z" }));
      writeFileSync(path.join(dir, "jobs", "b-1.json"), JSON.stringify({ task: "t", profile: "Sr", site: "bravo", mode: "test", submittedAt: "2026-10-14T00:00:02.000Z" }));
      const loop = spool.loop();
      stop = async () => {
        spool.drain();
        await loop;
      };
      const result = (id: string) => JSON.parse(readFileSync(path.join(dir, "results", `${id}.json`), "utf8")) as SpoolResult;
      for (let waited = 0; !existsSync(path.join(dir, "results", "b-1.json")); waited += 20) {
        if (waited > 5000) throw new Error(lines.join("\n"));
        await sleep(20);
      }
      assert.equal(result("a-1").state, "failed");
      assert.match(result("a-1").reason, /^No progress for /);
      assert.deepEqual(stopped, ["alpha"], "the stuck run was told to stop");
      assert.equal(result("b-1").state, "done", "the next job got the freed lane");
      assert.ok(!existsSync(path.join(dir, "running", "a-1.json")));
      // A job that keeps saying progress lines but never ends: a drain ends it at the ceiling.
      writeFileSync(path.join(dir, "jobs", "c-1.json"), JSON.stringify({ task: "t", profile: "Sr", site: "charlie", mode: "test" }));
      for (let waited = 0; !started.includes("charlie"); waited += 20) {
        if (waited > 5000) throw new Error(lines.join("\n"));
        await sleep(20);
      }
      const drainAt = Date.now();
      spool.drain();
      await loop;
      const drained = Date.now() - drainAt;
      assert.ok(drained < 3000, `the drain waited ${drained} ms`);
      assert.equal(result("c-1").state, "failed");
      assert.match(result("c-1").reason, /^No result after /);
      assert.ok(stopped.includes("charlie"));
    } finally {
      await stop?.();
      rmSync(root, { recursive: true, force: true });
    }
  });

  for (const [name, error] of results) console.log(`${error ? "FAIL" : "PASS"} ${name}${error ? `\n  ${error}` : ""}`);
  app.exit(results.some(([, e]) => e) ? 1 : 0);
});
