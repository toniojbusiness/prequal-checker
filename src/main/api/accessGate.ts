import { msg } from "../../shared/i18n";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { NO_PROFILE_LIMIT, profileLimitOf } from "../../shared/plan";
import type { GateView, PlanView, ProfileLimit } from "../../shared/types";
import { stamp, writeAtomic } from "../files";
import type { Vault } from "../profiles";
import type { AuthService } from "./authService";
import type { BackendConfig } from "./config";
import type { SubscriptionService } from "./subscriptionService";

/**
 * Whether the app opens (GateView): the window shows a profile, its sites, runs, Activity and Gmail,
 * and the main process answers them to it, only while an account is signed in here and the backend
 * said, within the last day, that it may use the app (a trial, a plan, the owner's or a tester's). A
 * trial whose sign-ups are all used shows the plan choice as soon as no site is running: the backend
 * lets the account in a while longer only so those running then can finish.
 *
 * The backend's last word is GET /me's, whoever asked it (SubscriptionService's answers). An answer
 * that lets the account in is kept, encrypted, in userData/access-check.bin, with when it came, for
 * the account and user pool it was for, with the plan's limit on profiles then: the app, a spool runner and command-line runs share it, as
 * they share the sign-in (authService.ts), so each opens on it without asking again for a day, the
 * same day the site catalog may be used offline (sitesService.ts). A process's own answer counts
 * for its day too, whatever the file says since: another process may have kept another account's
 * answer there, or removed it. Past the day, the backend is asked; unreachable, the gate stays shut
 * and says so. An answer that doesn't let the account in removes it at once.
 *
 * "Checking" without a problem always has a request under way: a gate that finds itself shut on no
 * answer asks, and an ask that ends with no answer for the account says so, with Try again.
 *
 * It only keeps what the backend answered from showing where it said no: every request is still
 * the backend's to allow.
 */

/** How long the backend's last answer lets an account in without asking again: a day, as the catalog's offline use. */
export const OFFLINE_GRACE_MS = 24 * 60 * 60_000;
/** How often an open gate asks again by itself, so a long-running process keeps its day fresh. */
const ASK_EVERY_MS = 30 * 60_000;
/** How far the clock may be behind the answer kept before the answer is no longer trusted. */
const CLOCK_SLACK_MS = 5 * 60_000;

/** What the gate says while the backend can't be reached and the last answer is over a day old. */
export const UNREACHABLE = msg("OneProfile's server can't be reached to check your account, and it was last checked over a day ago. Connect to the internet and try again.");
/** What it says while the backend can't be reached and has never let the account in on this computer. */
export const UNREACHABLE_UNCHECKED = msg("OneProfile's server can't be reached to check your account. Connect to the internet and try again.");

/** Why a request for an account's data is refused while the gate is shut. */
export const LOCKED = msg("Sign in to your OneProfile account first.");

export interface AccessGateOptions {
  auth: Pick<AuthService, "signedIn" | "userId" | "onChange" | "signedUpHere">;
  subscription: Pick<SubscriptionService, "current" | "onAnswer">;
  config: BackendConfig;
  /** userData/access-check.bin: the real userData's, as the sign-in is. */
  file: string;
  vault: Vault;
  now?: () => number;
  /** Whether a site's run is going, which a trial's last sign-ups finish in before the plan choice shows. */
  busy?: () => boolean;
  /** Runs `work` in `ms`: setTimeout, unref'd, so a command-line run isn't kept going by it. */
  schedule?: (work: () => void, ms: number) => { cancel(): void };
}

/** The answer kept: the account it let in, when (this computer's clock, ms), and the plan's limit on profiles then. */
interface Checked {
  pool: string;
  userId: string;
  at: number;
  /** Absent in one kept by a version before it. */
  profiles?: ProfileLimit;
}

/** The backend's last answer for the account signed in, this process's own, and when it came (this computer's clock, ms). */
interface Answer {
  userId: string;
  view: PlanView;
  at: number;
}

export class AccessGate {
  private answer: Answer | null = null;
  private asking: Promise<GateView> | null = null;
  /** The last ask's failure, for the account it was for: the backend unreachable, or no answer for the account. */
  private unreachable: string | null = null;
  /** A new account's trial step, gone on from. */
  private welcomed: string | null = null;
  private last: string | null = null;
  private timer: { cancel(): void } | null = null;
  /** The answer kept, as last read, and the file's stamp then: read again only once it changed. */
  private kept: { stamp: string; checked: Checked | null } | null = null;
  private readonly listeners = new Set<(view: GateView) => void>();

  constructor(private readonly options: AccessGateOptions) {
    options.subscription.onAnswer((view, userId) => this.answered(view, userId));
    options.auth.onChange(() => this.authChanged());
  }

  /** The gate now, without asking the backend. */
  view(): GateView {
    const userId = this.options.auth.signedIn() ? this.options.auth.userId() : null;
    if (!userId) return { state: "signed-out", offline: false, problem: null };
    const answer = this.answer?.userId === userId ? this.answer.view : null;
    if (answer && answer.state !== "unknown") {
      if (answer.reason === "terms_required") return { state: "terms", offline: false, problem: null };
      if (!answer.allowed) return { state: "plan", offline: false, problem: null };
      if (answer.state === "TRIAL" && answer.trialSignupsLeft === 0 && !this.options.busy?.()) return { state: "plan", offline: false, problem: null };
    }
    if (!this.letIn(userId)) {
      const problem = this.unreachable !== userId ? null : this.checkedBefore(userId) ? UNREACHABLE : UNREACHABLE_UNCHECKED;
      // Shut on no answer, with nothing asked (the day kept over, or another process's answer on
      // disk): asked now, so the screen that says it is checking is.
      if (!problem && !this.asking) queueMicrotask(() => void this.check());
      return { state: "checking", offline: false, problem };
    }
    if (this.options.auth.signedUpHere() && this.welcomed !== userId && answer?.state === "TRIAL") return { state: "welcome", offline: false, problem: null };
    return { state: "open", offline: this.unreachable === userId, problem: null };
  }

  /** Whether the app is open: the account's data may be shown and answered. */
  isOpen(): boolean {
    return this.view().state === "open";
  }

  /** The account whose data may be shown, or null while the gate is shut. */
  account(): string | null {
    return this.isOpen() ? this.options.auth.userId() : null;
  }

  /**
   * How many profiles the signed-in account's plan covers: as the backend's last answer said, or
   * offline, as the one kept for the day said; no limit where neither says.
   */
  profileLimit(): ProfileLimit {
    const userId = this.options.auth.signedIn() ? this.options.auth.userId() : null;
    if (!userId) return NO_PROFILE_LIMIT;
    if (this.answer?.userId === userId) return profileLimitOf(this.answer.view);
    const kept = this.keptFor(userId)?.profiles;
    return kept ?? NO_PROFILE_LIMIT;
  }

  /** Tells `listener` each time the gate's view changes. */
  onChange(listener: (view: GateView) => void): void {
    this.listeners.add(listener);
  }

  /**
   * Asks the backend whether the account may use the app (GET /me), once at a time, and resolves to
   * the gate then. `whenNeeded` asks only where the answer kept is over its day: a command-line
   * run's, which opens on the app's last answer as the app does.
   */
  check(whenNeeded = false): Promise<GateView> {
    const userId = this.options.auth.signedIn() ? this.options.auth.userId() : null;
    if (!userId) return Promise.resolve(this.emit());
    if (whenNeeded && this.answer === null && this.keptFor(userId)) return Promise.resolve(this.emit());
    this.asking ??= this.options.subscription
      .current({ timeoutMs: 8000, retries: 1 })
      .then(
        () => {
          // An answer that doesn't say what the account is (or says it of another) was no answer.
          if (this.answer?.userId !== userId && this.options.auth.userId() === userId) this.unreachable = userId;
        },
        () => {
          if (this.options.auth.userId() === userId) this.unreachable = userId;
        },
      )
      .then(() => this.emit())
      .finally(() => (this.asking = null));
    return this.asking;
  }

  /** Goes on from a new account's trial step. */
  continue(): GateView {
    const userId = this.options.auth.userId();
    if (userId) this.welcomed = userId;
    return this.emit();
  }

  /** GET /me answered, whoever asked: kept for the account it was for; one that lets it in, kept on disk for a day. */
  private answered(view: PlanView, userId: string): void {
    const signedIn = this.options.auth.signedIn() ? this.options.auth.userId() : null;
    if (!signedIn || (userId && userId !== signedIn) || view.state === "unknown") return;
    this.answer = { userId: signedIn, view, at: this.now() };
    if (this.unreachable === signedIn) this.unreachable = null;
    if (view.allowed) this.save(signedIn, profileLimitOf(view));
    else this.forget();
    // Told once the request that asked has its answer: the caller may be the gate's own check.
    queueMicrotask(() => this.emit());
  }

  /**
   * Signed in or out (a request's answer, or a sign-in that ended by itself), or the terms
   * accepted: what was known of another account goes, and a signed-in account is asked about.
   */
  authChanged(): void {
    const userId = this.options.auth.signedIn() ? this.options.auth.userId() : null;
    if (this.answer && this.answer.userId !== userId) this.answer = null;
    if (this.unreachable !== userId) this.unreachable = null;
    if (!userId) this.welcomed = null;
    this.emit();
    if (userId) void this.check();
  }

  /** Tells the listeners where the view changed, and asks again in a while, or once the day kept is over. */
  private emit(): GateView {
    const view = this.view();
    const key = JSON.stringify(view);
    if (key !== this.last) {
      this.last = key;
      for (const listener of this.listeners) listener(view);
    }
    this.timer?.cancel();
    this.timer = null;
    const userId = view.state === "signed-out" ? null : this.options.auth.userId();
    if (userId) {
      const at = this.letInAt(userId);
      const dayLeft = at === null ? ASK_EVERY_MS : at + OFFLINE_GRACE_MS - this.now();
      const schedule = this.options.schedule ?? defaultSchedule;
      this.timer = schedule(() => void this.check(), Math.max(1000, Math.min(ASK_EVERY_MS, dayLeft + 1000)));
    }
    return view;
  }

  /** Whether the backend let `userId` in within the last day: this process's own answer, or the one kept on disk. */
  private letIn(userId: string): boolean {
    return this.letInAt(userId) !== null;
  }

  /** When the backend last let `userId` in, within the last day (its own answer, or the one kept on disk, the later), or null. */
  private letInAt(userId: string): number | null {
    const own = this.answer?.userId === userId && this.answer.view.allowed && this.fresh(this.answer.at) ? this.answer.at : null;
    const kept = this.keptFor(userId)?.at ?? null;
    return own === null ? kept : kept === null ? own : Math.max(own, kept);
  }

  /** Whether the backend ever let `userId` in here, however long ago: this process's own answer, or the one kept on disk. */
  private checkedBefore(userId: string): boolean {
    return (this.answer?.userId === userId && this.answer.view.allowed) || this.read()?.userId === userId;
  }

  /** The answer kept on disk, where it let `userId` in within the last day. */
  private keptFor(userId: string): Checked | null {
    const checked = this.read();
    return checked?.userId === userId && this.fresh(checked.at) ? checked : null;
  }

  /** Whether an answer that came at `at` is within its day, by a clock not set back past it. */
  private fresh(at: number): boolean {
    const now = this.now();
    return now >= at - CLOCK_SLACK_MS && now - at < OFFLINE_GRACE_MS;
  }

  private pool(): string | null {
    return this.options.config.state === "configured" ? this.options.config.userPoolId : null;
  }

  private read(): Checked | null {
    const { file } = this.options;
    const now = stamp(file);
    if (this.kept?.stamp !== now) this.kept = { stamp: now, checked: this.load() };
    return this.kept.checked;
  }

  private load(): Checked | null {
    const { file, vault } = this.options;
    const pool = this.pool();
    if (!pool || !existsSync(file)) return null;
    try {
      const checked = JSON.parse(vault.decrypt(readFileSync(file))) as Partial<Checked>;
      if (checked.pool !== pool || typeof checked.userId !== "string" || typeof checked.at !== "number" || !Number.isFinite(checked.at)) return null;
      const limit = checked.profiles;
      const max = limit?.max;
      const used = limit?.used;
      const profiles = limit && (max === null || (typeof max === "number" && Number.isSafeInteger(max) && max >= 0)) ? { max: max ?? null, tester: limit.tester === true, used: typeof used === "number" && Number.isSafeInteger(used) && used >= 0 ? used : null } : undefined;
      return { pool, userId: checked.userId, at: checked.at, ...(profiles ? { profiles } : {}) };
    } catch {
      // Sealed with another key, or damaged: as good as none.
      return null;
    }
  }

  private save(userId: string, profiles: ProfileLimit): void {
    const pool = this.pool();
    if (!pool) return;
    try {
      writeAtomic(this.options.file, this.options.vault.encrypt(JSON.stringify({ pool, userId, at: this.now(), profiles } satisfies Checked)));
      this.kept = null;
    } catch {
      // Not kept: the next start asks the backend again.
    }
  }

  private forget(): void {
    rmSync(this.options.file, { force: true });
    this.kept = null;
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }
}

function defaultSchedule(work: () => void, ms: number): { cancel(): void } {
  const timer = setTimeout(work, ms);
  timer.unref?.();
  return { cancel: () => clearTimeout(timer) };
}
