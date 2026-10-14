import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Need, YoloState } from "../shared/types";
import type { QuotaState } from "./codeQuota";
import type { Platform } from "./platforms";
import { sendersOverlap, wallWaitMs, type Settled } from "./yoloQueue";

/**
 * A spool runner: one long-running app process that runs the sign-ups every worker asks for, of
 * every profile, a few at once. Workers drop job files into its folder; it runs them as YOLO runs
 * do, paced across all of them, and writes each one's result and log there.
 *
 * The folder: jobs/<id>.json waiting (a worker writes one whole, then renames it in), running/<id>.json
 * once started, results/<id>.json once ended, logs/<id>.log its lines, and state.json what the
 * runner is doing.
 */

/** The most sites a spool runner takes at once. */
export const SPOOL_MAX_PARALLEL = 8;

/** A real run that creates accounts, or a test run that stops on the create button. */
export type SpoolMode = "create-accounts" | "test";

/** One site to run for one profile, as a worker asks for it. */
export interface SpoolJob {
  /** Its file's name, without .json. */
  id: string;
  /** The worker's task that asked for it. */
  task: string;
  /** The saved profile to run it in, by name. */
  profile: string;
  site: string;
  mode: SpoolMode;
  /** A checkout whose build has the site (siteBundles.ts); the runner's own sites without one. */
  sites?: string;
  submittedAt: string;
}

/** How a job ended, as results/<id>.json has it. */
export interface SpoolResult {
  id: string;
  task: string;
  profile: string;
  site: string;
  mode: SpoolMode;
  /** As a YOLO run leaves a site. */
  state: YoloState;
  reason: string;
  need?: Need;
  wall?: string;
  /** What the site's page showed as the run left it: its address and title, and what it said. */
  evidence: string[];
  /** The job's lines. */
  log: string;
  /** Its page as the run left it, if it could be captured. */
  screenshot?: string;
  startedAt?: string;
  endedAt: string;
}

const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/;
const TASK = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;
const SITE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** A job file's job, or why it isn't one. */
export function parseJob(id: string, text: string): SpoolJob {
  if (!ID.test(id)) throw new Error(`"${id}" isn't a job file name`);
  const raw = JSON.parse(text) as Partial<SpoolJob>;
  if (typeof raw.task !== "string" || !TASK.test(raw.task)) throw new Error("its task is missing or not a task id");
  if (typeof raw.profile !== "string" || !raw.profile.trim()) throw new Error("its profile is missing");
  if (typeof raw.site !== "string" || !SITE.test(raw.site)) throw new Error("its site is missing or not a site id");
  if (raw.mode !== "create-accounts" && raw.mode !== "test") throw new Error('its mode must be "create-accounts" or "test"');
  if (raw.sites !== undefined && (typeof raw.sites !== "string" || !path.isAbsolute(raw.sites))) throw new Error("its sites folder must be an absolute path");
  const submittedAt = typeof raw.submittedAt === "string" && !Number.isNaN(Date.parse(raw.submittedAt)) ? raw.submittedAt : new Date(0).toISOString();
  return { id, task: raw.task, profile: raw.profile, site: raw.site, mode: raw.mode, ...(raw.sites ? { sites: raw.sites } : {}), submittedAt };
}

/** A job the runner can schedule: its site's platform, the senders of its emails, and its profile's address. */
export interface SpoolEntry {
  job: SpoolJob;
  platform: Platform;
  senders: string[];
  email: string;
}

/** How the runner paces its sites' loads. */
export interface PaceRules {
  /** How many sites run at once. */
  parallel: number;
  /** The least time between any two sites starting. */
  spacingMs: number;
  /** The least time between two sites of one shared platform starting. */
  platformSpacingMs: number;
  /** The least time between a site's run ending and its next starting, for any profile. */
  siteGapMs: number;
  /** The most runs of one site that may start within siteWindowMs, so a site isn't loaded over and over. */
  siteBurst: number;
  siteWindowMs: number;
}

/**
 * The captain's: about 4 s between sites, 20 s between two of a platform, and at most 3 runs of a
 * site in a row, then a wait of 10 to 15 minutes.
 */
export const PACE: Omit<PaceRules, "parallel"> = {
  spacingMs: 4000,
  platformSpacingMs: 20_000,
  siteGapMs: 30_000,
  siteBurst: 3,
  siteWindowMs: 15 * 60_000,
};

/** What the runner has started and ended, for pacing. */
export class Pace {
  lastStart = -Infinity;
  /** Each shared platform's last start. */
  readonly platformStarts = new Map<string, number>();
  /** Each site's starts, oldest first. */
  readonly siteStarts = new Map<string, number[]>();
  /** Each site's last end. */
  readonly siteEnds = new Map<string, number>();
  /** Sites in a row that met a bot wall, and until when no site starts because of them. */
  walls = 0;
  wallUntil = 0;
  wallReason = "";

  started(entry: SpoolEntry, now: number): void {
    this.lastStart = now;
    if (entry.platform.shared) this.platformStarts.set(entry.platform.id, now);
    this.siteStarts.set(entry.job.site, [...(this.siteStarts.get(entry.job.site) ?? []), now]);
  }

  /** A site's run ended, at a bot wall or not: after one, no site starts for a while, longer with each in a row. */
  ended(entry: SpoolEntry, settled: Settled, now: number, waitMs: (walls: number) => number = wallWaitMs): void {
    this.siteEnds.set(entry.job.site, now);
    this.walls = settled.wall ? this.walls + 1 : 0;
    if (!settled.wall) return;
    this.wallUntil = Math.max(this.wallUntil, now + waitMs(this.walls));
    this.wallReason = this.walls === 1
      ? `${entry.job.site} ${settled.wall}, so the next site waits a while, in case sites are flagging this network.`
      : `${this.walls} sites in a row met a bot wall (${entry.job.site} ${settled.wall}), so the next site waits longer.`;
  }
}

/** Whether a platform will send an address a code now, `pending` being asked for meanwhile (codeQuota.ts). */
export type QuotaOf = (platform: Platform, email: string, pending: number) => QuotaState;

/**
 * The job to start now, of those waiting (`queued`, oldest first), beside those running: or why
 * none. Across every profile: no site twice at once, nor two whose emails could be taken for each
 * other's; sites start `spacingMs` apart, two of a shared platform `platformSpacingMs` apart, a
 * site again only `siteGapMs` after its last run ended and no more than `siteBurst` times in
 * `siteWindowMs`, and none during the wait after a bot wall. A site whose platform won't send its
 * profile's address another code (with those of its platform running for that address) waits.
 * Of the jobs that may start, the one whose task has the fewest running goes first, so no worker's
 * jobs wait behind another's.
 */
export function nextJob(queued: readonly SpoolEntry[], running: readonly SpoolEntry[], pace: Pace, rules: PaceRules, now: number, quota: QuotaOf): { start: SpoolEntry } | { wait: string } {
  if (!queued.length) return { wait: "no jobs" };
  if (running.length >= rules.parallel) return { wait: `all ${rules.parallel} lanes busy` };
  if (pace.wallUntil > now) return { wait: `${Math.ceil((pace.wallUntil - now) / 1000)} s after a bot wall: ${pace.wallReason}` };
  if (pace.lastStart + rules.spacingMs > now) return { wait: "spacing sites' starts" };
  const tasks = new Map<string, number>();
  for (const r of running) tasks.set(r.job.task, (tasks.get(r.job.task) ?? 0) + 1);
  const order = [...queued].sort((a, b) => (tasks.get(a.job.task) ?? 0) - (tasks.get(b.job.task) ?? 0));
  let why = "";
  for (const entry of order) {
    const { site } = entry.job;
    const held = (reason: string) => {
      why ||= `${site}: ${reason}`;
    };
    if (running.some((r) => r.job.site === site)) {
      held("it is running for another job");
      continue;
    }
    if (running.some((r) => sendersOverlap(r.senders, entry.senders))) {
      held("a running site's emails could be taken for its");
      continue;
    }
    if ((pace.siteEnds.get(site) ?? -Infinity) + rules.siteGapMs > now) {
      held("its last run ended moments ago");
      continue;
    }
    const recent = (pace.siteStarts.get(site) ?? []).filter((at) => at > now - rules.siteWindowMs);
    if (recent.length >= rules.siteBurst) {
      held(`it ran ${recent.length} times in ${Math.round(rules.siteWindowMs / 60_000)} minutes`);
      continue;
    }
    if (entry.platform.shared && (pace.platformStarts.get(entry.platform.id) ?? -Infinity) + rules.platformSpacingMs > now) {
      held(`a ${entry.platform.name} site started moments ago`);
      continue;
    }
    const alone = quota(entry.platform, entry.email, 0);
    if (!alone.open) {
      held(alone.reason);
      continue;
    }
    const pending = running.filter((r) => r.platform.id === entry.platform.id && r.email === entry.email).length;
    if (pending && !quota(entry.platform, entry.email, pending).open) {
      held(`${entry.platform.name} codes are being asked for this address`);
      continue;
    }
    return { start: entry };
  }
  return { wait: why };
}

/** A job that logs no RUN, TEST or YOLO line for this long is ended: its run is stuck. */
export const NO_PROGRESS_MS = 5 * 60_000;
/** The most a job may run, progress or not; a drain never waits on a job past it. */
export const JOB_CEILING_MS = 12 * 60_000;

/** A job's progress lines, as its run says them: the run's status and outcome lines. */
const PROGRESS = /^(RUN|TEST|YOLO) /;

/**
 * Why a running job must be ended now, or null: it has said no progress line (PROGRESS) for
 * `noProgressMs` since it started or its last one, or it has run `ceilingMs` in all.
 */
export function overdue(now: number, job: { startedMs: number; progressMs: number }, limits: { noProgressMs: number; ceilingMs: number }): string | null {
  const minutes = (ms: number) => `${Math.round(ms / 6000) / 10} min`;
  if (now - job.startedMs >= limits.ceilingMs) return `No result after ${minutes(limits.ceilingMs)}, the most a job may run: it was ended and its lane freed. Its site may be part done; check it before running it again.`;
  if (now - job.progressMs >= limits.noProgressMs) return `No progress for ${minutes(limits.noProgressMs)}: the job's run said nothing more, so it was ended and its lane freed. Its site may be part done; check it before running it again.`;
  return null;
}

/** What a spool runner runs with, so a test can stand in for the app's sites and runs. */
export interface SpoolDeps {
  /** The spool folder. */
  dir: string;
  /** The jobs it runs: another mode's are turned away. */
  mode: SpoolMode;
  rules: PaceRules;
  /** The job's site's platform and senders, and its profile's address: throws for a site or profile it can't find. */
  resolve(job: SpoolJob): Promise<SpoolEntry>;
  quota: QuotaOf;
  /**
   * Runs the job's site; its lines go to `say`. Returns how it left the site, and what the page
   * showed. `stop` is aborted when the job is ended for its time (overdue): the run should then
   * end, though the job's result and lane don't wait for it.
   */
  run(entry: SpoolEntry, say: (line: string) => void, files: { screenshot: string; stop: AbortSignal }): Promise<Settled & { evidence?: string[] }>;
  /** Why no job may start now (the captain's own app is open), or null. */
  paused(): Promise<string | null>;
  /** The runner's own lines. */
  log(line: string): void;
  /** How long to wait after the n-th bot wall in a row (wallWaitMs). */
  wallWaitMs?(walls: number): number;
  /** How often it looks for jobs. */
  tickMs?: number;
  /** How often it asks `paused`. */
  pauseCheckMs?: number;
  /** NO_PROGRESS_MS and JOB_CEILING_MS, for a test. */
  noProgressMs?: number;
  jobCeilingMs?: number;
}

/** How long a job whose site or profile can't be found yet (a build being written) is tried before it fails. */
const RESOLVE_GRACE_MS = 30_000;

/** Writes `file` whole or not at all. */
function writeAtomic(file: string, text: string): void {
  writeFileSync(`${file}.tmp`, text);
  renameSync(`${file}.tmp`, file);
}

/**
 * The runner: looks for new jobs every tick, starts them as nextJob allows, and writes each one's
 * result as it ends. Runs until drain() is called and its running jobs have ended.
 */
export class Spool {
  private readonly pace = new Pace();
  /** Waiting jobs, by id, once resolved; with the first time and last reason one couldn't be. */
  private readonly queued = new Map<string, { job: SpoolJob; entry?: SpoolEntry; failing?: { since: number; reason: string } }>();
  private readonly running = new Map<string, { entry: SpoolEntry; startedAt: string; startedMs: number; progressMs: number; stop: AbortController }>();
  private draining = false;
  private pausedFor: string | null = null;
  private pauseCheckedAt = -Infinity;
  private waiting = "";
  private lastState = "";
  private wake: () => void = () => {};

  constructor(private readonly deps: SpoolDeps) {
    for (const sub of ["jobs", "running", "results", "logs"]) mkdirSync(path.join(deps.dir, sub), { recursive: true });
  }

  /** No new job starts; the loop ends once those running have. */
  drain(): void {
    if (this.draining) return;
    this.draining = true;
    this.deps.log(`SPOOL draining: ${this.running.size} running ${this.running.size === 1 ? "job ends" : "jobs end"} first, no new job starts`);
    this.wake();
  }

  get isDraining(): boolean {
    return this.draining;
  }

  /**
   * A site runs, or no new one may start (the captain's app is open, sharing the browser storage),
   * or that hasn't been asked yet.
   */
  get busy(): boolean {
    return this.running.size > 0 || !!this.pausedFor || this.pauseCheckedAt === -Infinity;
  }

  /** Runs the spool until drained. Jobs left running by a runner that ended are reported as stopped first. */
  async loop(): Promise<void> {
    this.recover();
    this.deps.log(`SPOOL ready: ${this.deps.mode} jobs, ${this.deps.rules.parallel} at once, in ${this.deps.dir}`);
    for (;;) {
      // Before the drain check: a stuck job is ended at its time, so a drain never waits past it.
      this.endOverdue();
      if (this.draining && !this.running.size) break;
      if (!this.draining) await this.tick();
      this.writeState();
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, this.deps.tickMs ?? 1000);
        this.wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
    this.writeState();
    this.deps.log("SPOOL drained");
  }

  private file(sub: string, id: string, ext = "json"): string {
    return path.join(this.deps.dir, sub, `${id}.${ext}`);
  }

  /** A previous runner's jobs that were running as it ended: their sites may be part done, so they are reported, not run again. */
  private recover(): void {
    for (const name of readdirSync(path.join(this.deps.dir, "running")).filter((f) => f.endsWith(".json"))) {
      const id = name.slice(0, -".json".length);
      try {
        const job = parseJob(id, readFileSync(this.file("running", id), "utf8"));
        this.finish(job, { state: "stopped", reason: "The spool runner ended during this job's run, so its site may be part done. Check it before running it again.", evidence: [] });
      } catch (err) {
        this.deps.log(`SPOOL ${id} left running by the last runner, unreadable: ${err instanceof Error ? err.message : err}`);
        rmSync(this.file("running", id), { force: true });
      }
    }
  }

  private async tick(): Promise<void> {
    this.readJobs();
    const now = Date.now();
    if (now - this.pauseCheckedAt >= (this.deps.pauseCheckMs ?? 10_000)) {
      this.pauseCheckedAt = now;
      const paused = await this.deps.paused().catch((err) => `the pause check failed (${err instanceof Error ? err.message : err})`);
      if (paused !== this.pausedFor) this.deps.log(paused ? `SPOOL paused: ${paused}` : "SPOOL going on");
      this.pausedFor = paused;
    }
    if (this.pausedFor) {
      this.waiting = `paused: ${this.pausedFor}`;
      return;
    }
    await this.resolveQueued();
    // As many as may start now, each spaced from the last by nextJob's rules.
    for (;;) {
      const queued = [...this.queued.values()].filter((q) => q.entry).map((q) => q.entry!);
      queued.sort((a, b) => a.job.submittedAt.localeCompare(b.job.submittedAt) || a.job.id.localeCompare(b.job.id));
      const step = nextJob(queued, [...this.running.values()].map((r) => r.entry), this.pace, this.deps.rules, Date.now(), this.deps.quota);
      if ("wait" in step) {
        this.waiting = step.wait;
        return;
      }
      this.start(step.start);
    }
  }

  /** New job files, in jobs/; one taken back (its file removed) before it started is dropped. */
  private readJobs(): void {
    const names = new Set(readdirSync(path.join(this.deps.dir, "jobs")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -".json".length)));
    for (const id of this.queued.keys()) if (!names.has(id)) this.queued.delete(id);
    for (const id of names) {
      if (this.queued.has(id) || this.running.has(id)) continue;
      let job: SpoolJob;
      try {
        job = parseJob(id, readFileSync(this.file("jobs", id), "utf8"));
      } catch (err) {
        // Its result says why, so a worker waiting for it isn't left waiting.
        renameSync(this.file("jobs", id), this.file("jobs", id, "rejected"));
        this.finish({ id, task: "", profile: "", site: "", mode: this.deps.mode, submittedAt: "" }, { state: "failed", reason: `Not a job: ${err instanceof Error ? err.message : err}`, evidence: [] });
        continue;
      }
      if (job.mode !== this.deps.mode) {
        this.reject(job, `This runner runs ${this.deps.mode} jobs, not ${job.mode} ones: submit it to the ${job.mode} spool.`);
        continue;
      }
      this.queued.set(id, { job });
      this.deps.log(`SPOOL ${id} queued: ${job.site} for ${job.task}`);
    }
  }

  private async resolveQueued(): Promise<void> {
    for (const q of this.queued.values()) {
      if (q.entry) continue;
      try {
        q.entry = await this.deps.resolve(q.job);
        delete q.failing;
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        q.failing ??= { since: Date.now(), reason };
        q.failing.reason = reason;
        if (Date.now() - q.failing.since >= RESOLVE_GRACE_MS) this.reject(q.job, reason);
      }
    }
  }

  /** Ends a job that never started, saying why. */
  private reject(job: SpoolJob, reason: string): void {
    this.queued.delete(job.id);
    rmSync(this.file("jobs", job.id), { force: true });
    this.finish(job, { state: "failed", reason, evidence: [] });
  }

  private start(entry: SpoolEntry): void {
    const { job } = entry;
    // The move is the claim: a job taken back just now is gone.
    try {
      renameSync(this.file("jobs", job.id), this.file("running", job.id));
    } catch {
      this.queued.delete(job.id);
      return;
    }
    this.queued.delete(job.id);
    const startedAt = new Date().toISOString();
    this.pace.started(entry, Date.now());
    const logFile = this.file("logs", job.id, "log");
    const stop = new AbortController();
    const running = { entry, startedAt, startedMs: Date.now(), progressMs: Date.now(), stop };
    const say = (line: string) => {
      if (PROGRESS.test(line)) running.progressMs = Date.now();
      try {
        appendFileSync(logFile, `${line}\n`);
      } catch (err) {
        this.deps.log(`SPOOL ${job.id} couldn't write its log: ${err instanceof Error ? err.message : err}`);
      }
      this.deps.log(`JOB ${job.id} ${line}`);
    };
    say(`SPOOL ${job.site} for ${job.task} in profile ${job.profile}, ${job.mode}, started ${startedAt}`);
    const screenshot = this.file("logs", job.id, "png");
    this.running.set(job.id, running);
    void (async () => {
      let settled: Settled & { evidence?: string[] };
      try {
        settled = await this.deps.run(entry, say, { screenshot, stop: stop.signal });
      } catch (err) {
        settled = { state: "failed", reason: err instanceof Error ? err.message : String(err) };
      }
      // Ended for its time already (endOverdue): its result is written and its lane is free.
      if (stop.signal.aborted) {
        this.deps.log(`SPOOL ${job.id} ended for its time; its run returned later: ${settled.state}: ${settled.reason}`);
        return;
      }
      say(`YOLO ${job.site} ${settled.state}: ${settled.reason}${settled.wall ? ` (bot wall: ${settled.wall})` : ""}`);
      this.pace.ended(entry, settled, Date.now(), this.deps.wallWaitMs);
      if (settled.wall) say(`YOLO waiting ${Math.round((this.pace.wallUntil - Date.now()) / 1000)} s: ${this.pace.wallReason}`);
      this.finish(job, { ...settled, evidence: settled.evidence ?? [], ...(existsSync(screenshot) ? { screenshot } : {}), startedAt });
      this.running.delete(job.id);
      this.wake();
    })();
  }

  /**
   * Ends each running job that is overdue: its run is told to stop, it is recorded as failed with
   * why, and its lane is freed now, whether or not its run ever returns.
   */
  private endOverdue(): void {
    const limits = { noProgressMs: this.deps.noProgressMs ?? NO_PROGRESS_MS, ceilingMs: this.deps.jobCeilingMs ?? JOB_CEILING_MS };
    for (const [id, r] of [...this.running]) {
      const now = Date.now();
      const reason = overdue(now, r, limits);
      if (!reason) continue;
      r.stop.abort(new Error(reason));
      this.running.delete(id);
      const settled: Settled = { state: "failed", reason };
      this.pace.ended(r.entry, settled, now, this.deps.wallWaitMs);
      try {
        appendFileSync(this.file("logs", id, "log"), `YOLO ${r.entry.job.site} failed: ${reason}\n`);
      } catch {
        // Its result says it all the same.
      }
      this.finish(r.entry.job, { ...settled, evidence: [], startedAt: r.startedAt });
    }
  }

  /** Writes the job's result, and takes its file out of running/. */
  private finish(job: SpoolJob, outcome: Omit<SpoolResult, "id" | "task" | "profile" | "site" | "mode" | "log" | "endedAt">): void {
    const { state, reason, evidence, need, wall, screenshot, startedAt } = outcome;
    const result: SpoolResult = {
      id: job.id, task: job.task, profile: job.profile, site: job.site, mode: job.mode, state, reason,
      ...(need ? { need } : {}), ...(wall ? { wall } : {}), evidence, log: this.file("logs", job.id, "log"),
      ...(screenshot ? { screenshot } : {}), ...(startedAt ? { startedAt } : {}), endedAt: new Date().toISOString(),
    };
    writeAtomic(this.file("results", job.id), `${JSON.stringify(result, null, 2)}\n`);
    rmSync(this.file("running", job.id), { force: true });
    this.deps.log(`SPOOL ${job.id} ${state}: ${reason}`);
  }

  /** state.json: what the runner is doing, when that changes. */
  private writeState(): void {
    const state = {
      pid: process.pid,
      mode: this.deps.mode,
      parallel: this.deps.rules.parallel,
      draining: this.draining,
      paused: this.pausedFor,
      running: [...this.running.entries()].map(([id, r]) => ({ id, task: r.entry.job.task, profile: r.entry.job.profile, site: r.entry.job.site, startedAt: r.startedAt })),
      queued: this.queued.size,
      waiting: this.queued.size ? this.waiting : "",
    };
    const text = JSON.stringify(state, null, 2);
    if (text === this.lastState) return;
    this.lastState = text;
    writeAtomic(path.join(this.deps.dir, "state.json"), `${JSON.stringify({ ...state, updatedAt: new Date().toISOString() }, null, 2)}\n`);
  }
}
