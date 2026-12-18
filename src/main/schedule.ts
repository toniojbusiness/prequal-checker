import { msg, msgn } from "../shared/i18n";
import { renameSync } from "node:fs";
import path from "node:path";
import { SITE_SECTIONS, type ProfileRef, type Schedule, type ScheduledPass, type ScheduledRun, type SiteSection, type YoloRun, type YoloSite } from "../shared/types";
import { whyNotSaved } from "./files";
import type { Vault } from "./profiles";
import { type Kind, readResult, vaultUnavailable, writeSealed } from "./sealed";
import { PACE } from "./spool";
import { MAX_PARALLEL, retryTime as queueRetryTime, toRetry } from "./yoloQueue";
import { splitShares } from "../shared/shares";

export { toRetry };

/**
 * A scheduled YOLO run: at a time of day, once or every day, while the app is open (it can open
 * itself at login, see main.ts), a YOLO run of each of its sections for each of its profiles, one
 * after another, each as one the user starts: the plan's rules apply, a Run account's charged as
 * it starts. There is no service beside the app: closed, or the computer asleep, at its time, it
 * is missed, and the card says so.
 *
 * Its sites that failed (a page that didn't load, a timeout) are run once more, in the same
 * scheduled run, once RETRY_AFTER_MS has passed since the last of them failed: no site is loaded
 * more often than the spool runner's pace allows (PACE, 3 runs of a site in 15 minutes). A site
 * skipped for a bot check, and one set aside under Needs you, stay as they are: running them
 * again would meet the same wall, or wait for the same answer.
 */

/** How late a scheduled run may start: a run due while a site ran, or the computer slept a minute past it. */
export const GRACE_MS = 30 * 60_000;

/** How long after a site failed its scheduled run runs it again: PACE's window, so the retry never makes a burst. */
export const RETRY_AFTER_MS = PACE.siteWindowMs;

/** The saved scheduled run of one account: what to run, the last time it was due that was dealt with, and the last run. */
export interface ScheduleRecord {
  schedule: Schedule | null;
  /** The last time it was due that started, was missed or didn't start, ISO: it isn't due again before its next time. */
  handled?: string;
  last?: ScheduledRun;
}

/** Hours 0 to 23 and minutes, "HH:MM". */
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** A schedule's sites at once, no more than this computer takes (MAX_PARALLEL): one saved on a bigger computer runs here with fewer. */
export function parallelHere(parallel: number): number {
  return Math.min(parallel, MAX_PARALLEL);
}

/** The schedule asked for, checked (an IPC request's), or why not. */
export function checkSchedule(input: unknown, profiles: readonly ProfileRef[]): Omit<Schedule, "savedAt"> {
  const s = input as Partial<Schedule> | null;
  if (!s || typeof s !== "object") throw new Error("Bad schedule request");
  if (typeof s.time !== "string" || !TIME.test(s.time)) throw new Error(msg("Pick a time for the scheduled run"));
  if (s.repeat !== "once" && s.repeat !== "daily") throw new Error("Bad schedule request");
  if (!Number.isInteger(s.parallel) || s.parallel! < 1) throw new Error("Bad schedule request");
  if (!Array.isArray(s.sections) || !s.sections.every((x) => SITE_SECTIONS.includes(x))) throw new Error("Bad schedule request");
  if (!Array.isArray(s.profiles) || !s.profiles.every((x) => typeof x === "string")) throw new Error("Bad schedule request");
  const sections = SITE_SECTIONS.filter((x) => s.sections!.includes(x));
  const chosen = profiles.filter((p) => s.profiles!.includes(p.id)).map((p) => p.id);
  if (!sections.length) throw new Error(msg("Pick at least one section of sites to run"));
  if (!chosen.length) throw new Error(msg("Pick at least one profile to run"));
  if (s.together !== undefined && typeof s.together !== "boolean") throw new Error("Bad schedule request");
  const together = !!s.together && chosen.length > 1;
  if (together && chosen.length > MAX_PARALLEL) throw new Error(msg("This computer runs at most {count} sites at once, so at most {count} profiles at the same time.", { count: MAX_PARALLEL }));
  return { sections, profiles: chosen, time: s.time, repeat: s.repeat, parallel: parallelHere(together ? Math.max(s.parallel!, chosen.length) : s.parallel!), ...(together ? { together } : {}) };
}

/**
 * Each profile's sites at once in a scheduled run's YOLO runs of `profiles` (each at once, as a
 * section's runs of a `together` schedule are; one alone otherwise): the schedule's Sites at once
 * on this computer (parallelHere), split evenly between them (splitShares).
 */
export function sharesOf(schedule: Schedule, profiles: number): number[] {
  return profiles > 1 ? splitShares(parallelHere(schedule.parallel), profiles) : [parallelHere(schedule.parallel)];
}

/** The first time after `after` (ms) that the clock reads `time` ("HH:MM"), in the computer's time zone. */
export function timeAfter(time: string, after: number): number {
  const [, hours, minutes] = TIME.exec(time) ?? [];
  const at = new Date(after);
  at.setHours(Number(hours), Number(minutes), 0, 0);
  // A day on by the calendar, not 24 hours, so a change to or from summer time keeps the time of day.
  while (at.getTime() <= after) at.setDate(at.getDate() + 1);
  return at.getTime();
}

/** When the schedule is next due, after the last time `handled` (ms, or null for none): null once a once run's time has been. */
export function nextDue(schedule: Schedule, handled: number | null): number | null {
  const saved = Date.parse(schedule.savedAt);
  const first = timeAfter(schedule.time, saved);
  if (schedule.repeat === "once") return handled !== null && handled >= first ? null : first;
  return timeAfter(schedule.time, Math.max(saved, handled ?? -Infinity));
}

/**
 * The time the schedule is due at, if it is by `now`: its latest time not after `now` (a daily one
 * the app was closed for days past is due once, at its last), and whether it was `missed`, too
 * long ago (GRACE_MS) to start now.
 */
export function dueAt(schedule: Schedule, handled: number | null, now: number): { at: number; missed: boolean } | null {
  let at = nextDue(schedule, handled);
  if (at === null || at > now) return null;
  if (schedule.repeat === "daily") for (let later = timeAfter(schedule.time, at); later <= now; later = timeAfter(schedule.time, at)) at = later;
  return { at, missed: now - at > GRACE_MS };
}

/** How a YOLO run left its sites, for a pass's tally. */
export function tallyOf(run: YoloRun): Required<Pick<ScheduledPass, "done" | "needsYou" | "failed" | "skipped">> {
  const count = (state: YoloSite["state"]) => run.sites.filter((s) => s.state === state).length;
  return { done: count("done"), needsYou: count("needs-user"), failed: count("failed"), skipped: count("skipped") };
}

/** When the scheduled run may run these runs' failed sites again (toRetry): RETRY_AFTER_MS after the last of them failed. */
export function retryTime(runs: readonly YoloRun[], now: number): number {
  return queueRetryTime(runs, now, RETRY_AFTER_MS);
}

/** What a scheduled run runs with, so a test can stand in for the app's profiles and YOLO runs. */
export interface ScheduledDeps {
  /** The account's profiles now, in the menu's order. */
  profiles(): ProfileRef[];
  /** The profile in use. */
  inUse(): string;
  /** Makes profile `id` the one in use, once nothing runs (with `wait`, waiting for that; without, only if nothing does). Throws why it couldn't. */
  use(id: string, wait: boolean): Promise<void>;
  /**
   * Starts a YOLO run of `section`'s sites not done for each profile `shares` names, at once (one,
   * the profile in use, for a schedule that isn't `together`), each its share of the sites at
   * once, and resolves once it ends: each profile's run, in order, null where it had none to run.
   * Throws why it couldn't start.
   */
  yolo(section: SiteSection, shares: ReadonlyArray<{ profile: string; parallel: number }>): Promise<Array<YoloRun | null>>;
  /**
   * Runs the sites `ids` of `section`'s last YOLO run of each profile `items` names (the one started
   * at its `startedAt`) again, at once, and resolves once they end: each profile's run, in order,
   * null where none of them is still failed.
   */
  retry(section: SiteSection, items: ReadonlyArray<{ profile: string; startedAt: string; ids: string[]; parallel: number }>): Promise<Array<YoloRun | null>>;
  /** Why the YOLO run that just ended stopped before its last site, as it was stopped (Stop, the session going to another computer). */
  stopped(): string;
  /** Waits until `until` (ms), or `signal` aborts. */
  sleep(until: number, signal: AbortSignal): Promise<void>;
  /**
   * Once a profile's passes have run, while it is still in use: its inbox cleanup, where it is set
   * to follow scheduled runs (inboxCleanup.ts), resolving once it ends. Ended by `signal`.
   */
  afterProfile?(id: string, signal: AbortSignal): Promise<void>;
  /** Whether profile `id` has anything to do after its passes (afterProfile), so a `together` run makes it the one in use for it. */
  hasAfter?(id: string): boolean;
  /** Saves and shows the run, after every change. */
  publish(run: ScheduledRun): void;
  now(): number;
}

/** Why a pass didn't run, from what its start threw. */
function noteOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Runs a scheduled run: a YOLO run of each section for each profile, one after another, the
 * profile in use changed between them as needed, each profile's inbox cleanup after its passes
 * where it is set to follow them (afterProfile); or, `together`, each section's YOLO runs for all
 * its profiles at once, then each profile's inbox cleanup. Then, once RETRY_AFTER_MS has passed,
 * their failed sites again, once (a `together` schedule's, of each section, at once). A pass that
 * can't start says why, and the next goes on. A YOLO run stopped part way (Stop, the session going
 * to another computer), or `signal` (the card's Stop), ends it there. The profile in use at its
 * start is in use again at its end, where nothing runs.
 */
export async function runScheduled(run: ScheduledRun, schedule: Schedule, deps: ScheduledDeps, signal: AbortSignal): Promise<void> {
  const before = deps.inUse();
  const profiles = deps.profiles().filter((p) => schedule.profiles.includes(p.id));
  const together = !!schedule.together && profiles.length > 1;
  run.passes = profiles.flatMap((p) => schedule.sections.map((section): ScheduledPass => ({ profile: p.id, name: p.name, section, state: "queued" })));
  if (!run.passes.length) run.note = "None of its profiles is saved any more.";
  deps.publish(run);
  // What runs at once: each pass alone, profile by profile; or each section's passes together.
  const steps: ScheduledPass[][] = together
    ? schedule.sections.map((section) => run.passes.filter((p) => p.section === section))
    : run.passes.map((pass) => [pass]);
  /** The passes whose run ended, with it, by the step they ran in. */
  const ran: Array<Array<{ pass: ScheduledPass; yolo: YoloRun }>> = [];
  /** The profile of the last pass that started alone, in use still, whose inbox cleanup follows its passes. */
  let last: string | null = null;
  const afterProfile = async (profile = last) => {
    last = null;
    if (!profile || !deps.afterProfile || signal.aborted || run.note || deps.inUse() !== profile) return;
    await deps.afterProfile(profile, signal).catch(() => undefined);
  };
  /** Ends a pass, saying why where it ran no site. */
  const end = (pass: ScheduledPass, note?: string) => {
    pass.state = "ended";
    if (note) pass.note = note;
    deps.publish(run);
  };
  try {
    for (const step of steps) {
      if (signal.aborted) break;
      if (!together && last !== null && last !== step[0]!.profile) await afterProfile();
      for (const pass of step) pass.state = "running";
      deps.publish(run);
      let yolos: Array<YoloRun | null>;
      try {
        if (!together) {
          await deps.use(step[0]!.profile, true);
          last = step[0]!.profile;
        }
        const shares = sharesOf(schedule, step.length);
        yolos = await deps.yolo(step[0]!.section, step.map((pass, i) => ({ profile: pass.profile, parallel: shares[i]! })));
      } catch (err) {
        for (const pass of step) end(pass, noteOf(err));
        continue;
      }
      const ended: Array<{ pass: ScheduledPass; yolo: YoloRun }> = [];
      for (const [i, pass] of step.entries()) {
        const yolo = yolos[i];
        if (!yolo) {
          end(pass, msg("Every site is done."));
          continue;
        }
        Object.assign(pass, tallyOf(yolo));
        ended.push({ pass, yolo });
        // Stopped by itself (the free trial's sign-ups used), or ended with sites left for its next
        // time, their platform taking none now: the next pass may still run.
        const left = yolo.sites.filter((s) => s.state === "queued").length;
        end(pass, yolo.stoppedFor ?? (yolo.leftFor ? msgn(left, "Left {n} site for its next run, as its platform takes no more sign-ups yet.", "Left {n} sites for its next run, as their platform takes no more sign-ups yet.") : undefined));
      }
      ran.push(ended);
      if (ended.some(({ yolo }) => yolo.stopping && !yolo.stoppedFor)) {
        run.note = deps.stopped();
        break;
      }
    }
    if (together) {
      // Each profile's inbox cleanup, in use for it, once its passes are over.
      for (const profile of profiles) {
        if (signal.aborted || run.note) break;
        if (!deps.afterProfile || deps.hasAfter?.(profile.id) === false) continue;
        await deps.use(profile.id, true).then(() => afterProfile(profile.id), () => undefined);
      }
    } else await afterProfile();
    for (const pass of run.passes) if (pass.state === "queued") end(pass, msg("Not run: the scheduled run was stopped."));
    const failed = ran.map((step) => step.filter(({ yolo }) => toRetry(yolo).length)).filter((step) => step.length);
    if (run.note || signal.aborted || !failed.length) return;
    run.retryAt = new Date(retryTime(failed.flat().map(({ yolo }) => yolo), deps.now())).toISOString();
    deps.publish(run);
    await deps.sleep(Date.parse(run.retryAt), signal);
    delete run.retryAt;
    deps.publish(run);
    for (const step of failed) {
      if (signal.aborted) break;
      const ids = step.map(({ yolo }) => toRetry(yolo).map((s) => s.id));
      for (const { pass } of step) pass.state = "running";
      deps.publish(run);
      try {
        if (!together) await deps.use(step[0]!.pass.profile, true);
        const shares = sharesOf(schedule, step.length);
        const again = await deps.retry(step[0]!.pass.section, step.map(({ pass, yolo }, i) => ({ profile: pass.profile, startedAt: yolo.startedAt, ids: ids[i]!, parallel: shares[i]! })));
        for (const [i, { pass }] of step.entries()) {
          const yolo = again[i];
          if (yolo) Object.assign(pass, tallyOf(yolo), { retried: yolo.sites.filter((s) => s.retried && ids[i]!.includes(s.id)).length });
          end(pass);
        }
        if (again.some((yolo) => yolo?.stopping && !yolo.stoppedFor)) {
          run.note = deps.stopped();
          break;
        }
      } catch (err) {
        for (const { pass } of step) end(pass, msg("Its failed sites weren't run again. {@why}", { why: noteOf(err) }));
      }
    }
  } finally {
    if (signal.aborted && !run.note) run.note = "You stopped it.";
    delete run.retryAt;
    // Back to the profile the user had, where it is still saved and nothing runs.
    if (deps.inUse() !== before && deps.profiles().some((p) => p.id === before)) await deps.use(before, false).catch(() => undefined);
    run.endedAt = new Date(deps.now()).toISOString();
    deps.publish(run);
  }
}

/** The saved scheduled runs, by account, as a sealed record. */
const SCHEDULES: Kind<Record<string, ScheduleRecord>> = {
  valid: (data): data is Record<string, ScheduleRecord> => !!data && typeof data === "object" && !Array.isArray(data),
  merge: (sealed) => sealed,
};

/** userData's scheduled runs: one file for every account, each its own. */
export function scheduleFile(userData: string): string {
  return path.join(userData, "schedules.bin");
}

/** The scheduled runs saved in userData, sealed: each account's, by its id. */
export class ScheduleStore {
  /** `warn` hears what couldn't be read or saved, in words for the user. */
  constructor(private readonly file: () => string, private readonly vault: Vault, private readonly warn: (message: string) => void = () => undefined) {}

  private all(): Record<string, ScheduleRecord> {
    const file = this.file();
    try {
      return readResult(file, this.vault, SCHEDULES) ?? {};
    } catch (err) {
      if (vaultUnavailable(err)) throw err;
      console.error("Could not read the scheduled runs; starting again with none", err);
      const aside = `${file}.unreadable-${Date.now()}`;
      try {
        renameSync(file, aside);
        this.warn(msg("The scheduled run couldn't be read, so none is set now (the old record is kept as {file}). Schedule it again.", { file: path.basename(aside) }));
      } catch (renameErr) {
        console.error("Could not set the unreadable scheduled runs aside", renameErr);
      }
      return {};
    }
  }

  /** `account`'s, a run left going cut short by the app closing, unless it is `going`, the one going on. */
  load(account: string, going?: ScheduledRun | null): ScheduleRecord {
    const record = this.all()[account] ?? { schedule: null };
    const last = record.last;
    if (last && !last.endedAt && last.dueAt !== going?.dueAt) {
      last.interrupted = true;
      delete last.retryAt;
      delete last.stopping;
      for (const pass of last.passes) if (pass.state !== "ended") pass.state = "ended";
    }
    return record;
  }

  save(account: string, record: ScheduleRecord): void {
    const file = this.file();
    try {
      const all = this.all();
      all[account] = record;
      writeSealed(file, this.vault, all);
    } catch (err) {
      if (vaultUnavailable(err)) throw err;
      console.error("Could not save the scheduled run", err);
      this.warn(msg("The scheduled run couldn't be saved: {@why}.", { why: whyNotSaved(err) }));
    }
  }
}
