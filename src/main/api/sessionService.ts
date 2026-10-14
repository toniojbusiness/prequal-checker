import type { SessionHolder as HolderView, SessionView } from "../../shared/types";
import { ApiError, type ApiClient, type Answer, type Detail } from "./apiClient";
import { backendNeeded } from "./backendNeeded";
import type { Lease, LeaseRequest, SessionHolder, TakeOverPending } from "./contract";
import { codeProblem, problemOf, when } from "./deviceService";

/** Nothing known: signed out, not asked, or this computer can't take the session (yet). */
export const NO_SESSION: SessionView = { state: "unknown", heldBy: null, code: null, screen: false, problem: null, notice: null };

/** How soon a renewal that got no answer (offline, a server error) is tried again, ms: the lease lasts 5 minutes. */
const RETRY_MS = 30_000;
/** How often a computer told another has the session asks again by itself (the window coming back), at most, ms. */
const ASK_AGAIN_MS = 60_000;
/** How long giving the session up may take as the app quits, ms. */
const RELEASE_MS = 3000;

/** What says the session is back here, once another computer had it. */
export const BACK_HERE = "OneProfile is in use on this computer now.";

export interface SessionServiceOptions {
  /** Whether someone is signed in here: signed out, nothing is asked. */
  signedIn?: () => boolean;
  /** Runs `work` in `ms`: setTimeout, unref'd, by default, so a command-line run isn't kept going by it. */
  schedule?: (work: () => void, ms: number) => { cancel(): void };
  now?: () => number;
}

/**
 * The account's one session at a time (docs/api-contract.md, POST and DELETE /sessions/lease), as
 * this installation holds it: taken as the app starts and on sign-in, renewed every 2 minutes while
 * it runs, given up as it quits. The lease is the installation's: the app, a spool runner and
 * command-line runs share it, and each renewal from any of them passes, so they never fight over
 * it. A process that never took it (a command-line run) takes it the first time a route needs it
 * (ApiClient's `retake`).
 *
 * Held by another computer, the view says which ("In use on another computer"), and "Use it here
 * instead" emails the account a code that moves the session here at once. The computer that had it
 * is told at its next renewal or request (409 session_taken_over), and its runs stop (main.ts). A
 * display of the backend's answers: what this computer may do is the backend's to decide. Offline,
 * a held session is kept as held, and asked again soon: the backend's 5 minutes decide.
 */
export class SessionService {
  private view: SessionView = NO_SESSION;
  /** The holding this process last had, sent with each renewal. */
  private sessionId: string | null = null;
  private renewal: { cancel(): void } | null = null;
  private taking: Promise<SessionView> | null = null;
  private lastAsked = 0;
  private readonly listeners = new Set<(view: SessionView) => void>();

  constructor(
    private readonly api: ApiClient | null,
    private readonly options: SessionServiceOptions = {},
  ) {}

  /** POST /sessions/lease: takes, renews, or takes over the session (LeaseRequest). */
  async lease(request: LeaseRequest = {}): Promise<Lease | TakeOverPending> {
    return backendNeeded(this.api).post("/sessions/lease", request);
  }

  /** DELETE /sessions/lease: gives the session up. */
  async release(timeoutMs?: number): Promise<void> {
    return backendNeeded(this.api).delete("/sessions/lease", timeoutMs ? { timeoutMs } : {});
  }

  /** The last view, without asking the backend. */
  current(): SessionView {
    return this.view;
  }

  /** Whether this process holds the session: it renews it, and gives it up as it quits. */
  holds(): boolean {
    return this.view.state === "held" && this.sessionId !== null;
  }

  /** Tells `listener` of each new view. */
  onChange(listener: (view: SessionView) => void): void {
    this.listeners.add(listener);
  }

  /** Takes the session if nothing is known of it yet: as the app starts, and once this computer is one of the account's after a sign-in. */
  async start(): Promise<SessionView> {
    return this.view.state === "unknown" ? this.take() : this.view;
  }

  /**
   * Takes the session for this installation, or renews it: held here then, or another computer
   * has it (the view says which). Never throws: offline, a held session stays held and is asked
   * again in a moment; otherwise the view is as it was.
   */
  async take(): Promise<SessionView> {
    if (!this.api || !this.options.signedIn?.()) return this.set(NO_SESSION);
    this.taking ??= this.takeOnce().finally(() => (this.taking = null));
    return this.taking;
  }

  /** For ApiClient's `retake`: takes the session, resolving to whether this installation holds it now. */
  async ensure(): Promise<boolean> {
    return (await this.take()).state === "held";
  }

  /** Asks again whether another computer still has the session, at most once a minute: the window came back, the other may have quit. */
  retry(): void {
    if (this.view.state !== "elsewhere" && this.view.state !== "taken-over") return;
    if (this.now() - this.lastAsked < ASK_AGAIN_MS) return;
    void this.take();
  }

  /** Renews now, where this process holds the session: the computer woke from sleep, and its timer may be long overdue. */
  renewNow(): void {
    if (this.holds()) void this.take();
  }

  /**
   * "Use it here instead": emails the account a code that moves the session here. A session that is
   * free by now is just taken. Refused, it throws, in words.
   */
  async takeOver(): Promise<SessionView> {
    return this.askForCode({ takeOver: true });
  }

  /** Emails another code for the takeover. Too soon after the last, it throws, in words. */
  async resendCode(): Promise<SessionView> {
    return this.askForCode({ takeOver: true, resend: true });
  }

  /** Enters the takeover's code: the session is here at once. A wrong one throws, in words. */
  async confirm(code: string): Promise<SessionView> {
    const digits = String(code ?? "").replace(/\s/g, "");
    if (!/^\d{6}$/.test(digits)) throw new Error("Enter the 6-digit code from the email.");
    try {
      return this.held((await this.lease({ takeOver: true, code: digits })) as Lease, true);
    } catch (err) {
      if (err instanceof ApiError && err.kind === "http" && this.elsewhere(err)) return this.view;
      throw new Error(codeProblem(err));
    }
  }

  /** Closes the in-use screen: the Account card says the session is elsewhere, and opens it again. */
  dismiss(): SessionView {
    return this.set({ ...this.view, screen: false, problem: null });
  }

  /** Opens the in-use screen again, while another computer has the session. */
  show(): SessionView {
    return this.view.state === "elsewhere" || this.view.state === "taken-over" ? this.set({ ...this.view, screen: true, notice: null }) : this.view;
  }

  /** Gives the session up, where this process holds it: as the app quits, or signs out. Within a few seconds, and never throws. */
  async end(): Promise<void> {
    const held = this.holds();
    this.stopRenewing();
    this.sessionId = null;
    this.set(NO_SESSION);
    if (!held) return;
    await this.release(RELEASE_MS).catch(() => undefined);
  }

  /** Forgets the session: signed out, or this computer removed. */
  reset(): void {
    this.stopRenewing();
    this.sessionId = null;
    this.set(NO_SESSION);
  }

  /** An answer of any route but the session's own: 409 session_taken_over says another computer took the session from this one. */
  observe(answer: Answer): void {
    if (answer.path.startsWith("/sessions/") || answer.code !== "session_taken_over") return;
    this.lost("taken-over", takerOf(answer.details?.takenBy));
  }

  private async takeOnce(): Promise<SessionView> {
    this.lastAsked = this.now();
    try {
      return this.held((await this.lease(this.sessionId ? { sessionId: this.sessionId } : {})) as Lease, false);
    } catch (err) {
      if (err instanceof ApiError && err.kind === "http") {
        if (this.elsewhere(err)) return this.view;
        // Not one of the account's computers yet, signed out, or the account's state: nothing to hold.
        if (err.status === 401 || err.status === 403) {
          this.reset();
          return this.view;
        }
      }
      // No answer: a session held here stays so, and is asked again soon; the backend's 5 minutes decide.
      if (this.view.state === "held") this.renewIn(RETRY_MS);
      return this.view;
    }
  }

  /** Emails the code that moves the session here (`request`), or takes it where it is free by now. */
  private async askForCode(request: LeaseRequest): Promise<SessionView> {
    try {
      const answer = await this.lease(request);
      if ("session" in answer) return this.held(answer, true);
      const pending = answer as TakeOverPending;
      return this.set({
        ...this.view,
        // Asked before anything was known of it: another computer has it, as the answer says.
        state: this.view.state === "taken-over" ? "taken-over" : "elsewhere",
        heldBy: holderOf(pending.heldBy) ?? this.view.heldBy,
        code: { sentTo: typeof pending.takeOver?.codeSentTo === "string" ? pending.takeOver.codeSentTo : null, expiresAt: typeof pending.takeOver?.codeExpiresAt === "string" ? pending.takeOver.codeExpiresAt : null },
        screen: true,
        problem: null,
        notice: null,
      });
    } catch (err) {
      if (err instanceof ApiError && err.code === "code_rate_limited") throw new Error(`Wait until ${when(err.details.retryAt)} to ask for another code.`);
      if (err instanceof ApiError && err.code === "code_not_sent") throw new Error("The code couldn't be emailed. Try again in a minute.");
      if (err instanceof ApiError && err.code === "email_unverified") throw new Error("Your account's email isn't confirmed, so no code can be sent to it.");
      throw new Error(problemOf(err));
    }
  }

  /** The session held here, as `answer` says: renewed in its `renewEverySeconds`. */
  private held(answer: Lease, moved: boolean): SessionView {
    const session = answer?.session;
    if (typeof session?.sessionId !== "string") throw new ApiError("invalid-response", "POST /sessions/lease answered without a session");
    const back = moved || this.view.state === "elsewhere" || this.view.state === "taken-over";
    this.sessionId = session.sessionId;
    const every = Number(session.renewEverySeconds);
    this.renewIn((Number.isFinite(every) && every >= 10 ? every : 120) * 1000);
    return this.set({ ...NO_SESSION, state: "held", notice: back ? BACK_HERE : null });
  }

  /** Whether `err` says another computer has the session (in use, lost, taken over): the view then says so. */
  private elsewhere(err: ApiError): boolean {
    if (err.code === "session_taken_over") {
      this.lost("taken-over", takerOf(err.details.takenBy));
      return true;
    }
    if (err.code === "session_in_use" || err.code === "session_lost") {
      this.lost("elsewhere", holderOf(err.details.heldBy));
      return true;
    }
    return false;
  }

  /** Another computer has the session: renewals stop, and the in-use screen shows, unless it was closed already for the same. */
  private lost(state: "elsewhere" | "taken-over", heldBy: HolderView | null): void {
    this.stopRenewing();
    this.sessionId = null;
    const same = this.view.state === state;
    this.set({ ...this.view, state, heldBy: heldBy ?? this.view.heldBy, code: same ? this.view.code : null, screen: same ? this.view.screen : true, problem: null, notice: null });
  }

  private renewIn(ms: number): void {
    this.stopRenewing();
    const schedule = this.options.schedule ?? defaultSchedule;
    this.renewal = schedule(() => {
      this.renewal = null;
      void this.take();
    }, ms);
  }

  private stopRenewing(): void {
    this.renewal?.cancel();
    this.renewal = null;
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  private set(view: SessionView): SessionView {
    this.view = view;
    for (const listener of this.listeners) listener(view);
    return view;
  }
}

function defaultSchedule(work: () => void, ms: number): { cancel(): void } {
  const timer = setTimeout(work, ms);
  timer.unref?.();
  return { cancel: () => clearTimeout(timer) };
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const time = (value: unknown): string | null => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null);

/** The computer holding the session, as an answer named it (SessionHolder), for the view. */
function holderOf(value: Detail | SessionHolder | undefined): HolderView | null {
  if (!value || typeof value !== "object") return null;
  const holder = value as Record<string, unknown>;
  return { label: text(holder.label).slice(0, 64), platform: text(holder.platform), since: time(holder.since), lastSeenAt: time(holder.lastSeenAt) };
}

/** The computer that took the session over, as a session_taken_over named it (`takenBy`: when is `at`). */
function takerOf(value: Detail | undefined): HolderView | null {
  if (!value || typeof value !== "object") return null;
  const taker = value as Record<string, unknown>;
  return { label: text(taker.label).slice(0, 64), platform: text(taker.platform), since: time(taker.at), lastSeenAt: null };
}
