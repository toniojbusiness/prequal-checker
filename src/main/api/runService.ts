import { msg } from "../../shared/i18n";
import { createHmac, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { PlanView, RunPaymentView } from "../../shared/types";
import { updateShared, writeAtomic } from "../files";
import { ApiError, type ApiClient } from "./apiClient";
import type { RunStart, RunStarted, TrialSignupStart, TrialSignupTaken } from "./contract";

/** How long the backend may take to say whether a run may start: it charges a new one on the card first. */
const RUN_TIMEOUT_MS = 15_000;

/** How long it may take to hear that a run's first site is starting, or that a run failed to start. */
const BEGIN_TIMEOUT_MS = 10_000;

/** How many times a run, its first site or its failure is said before it is given up on: the same run id each time, so it is still one run, charged once. */
const ATTEMPTS = 3;

/** The wait before saying it again, ms, a second more each time; a 429's or 503's Retry-After where it asks for longer, up to MAX_WAIT_MS. */
const WAIT_MS = 1000;
const MAX_WAIT_MS = 5000;

/** A profile's or a site's code: 16 bytes of the HMAC, base64url (22 characters). */
const CODE_BYTES = 16;

/** The key's file's contents: 32 random bytes, base64url. */
const KEY = /^[A-Za-z0-9_-]{43}$/;

/** How long the app's words on a run that failed to start may be: the backend keeps 200 characters. */
const DETAIL_LENGTH = 200;

export interface RunServiceOptions {
  /** Whether someone is signed in here: signed out, nothing is said. */
  signedIn: () => boolean;
  /** The account's plan as the backend last said it (SubscriptionService.last): a run on OneProfile Run waits on the backend's answer. */
  plan: () => PlanView["plan"];
  /** Tells the Account card again what the account is, once a run was charged or began (its runs this month), or a trial's sign-up taken (those left). */
  billed?: () => void;
  /** Waits `ms` before a request is said again: setTimeout's, by default. */
  wait?: (ms: number) => Promise<void>;
}

/**
 * A run as the app starts it: a YOLO start for the profile `profileId`, or the site `siteId` run
 * alone; with the fingerprint of the person the profile is, as claimed (ProfileService.claimProfile),
 * or null where it couldn't be (the backend not reached).
 */
export type RunAsk = ({ runId: string; profileId: string; kind: "yolo" } | { runId: string; profileId: string; kind: "site"; siteId: string }) & { fingerprint: string | null };

/**
 * A run the backend let start: its answer (null where none was asked: signed out, or no backend
 * in the build), and what the app says of it next. `begin` is awaited as its first site starts,
 * and throws why it must not go on (refunded meanwhile, or the backend not reached); `failed` says
 * it failed to start before then, so a charged run is refunded at once.
 */
export interface StartedRun {
  answer: RunStarted | null;
  begin(): Promise<void>;
  failed(why: unknown): Promise<void>;
}

/** A run that nothing was said of, or that isn't charged: its first site needs nothing, and nothing is refunded. */
export const UNCHARGED: StartedRun = { answer: null, begin: async () => undefined, failed: async () => undefined };

/**
 * OneProfile Run's runs (docs/aws-architecture.md, "OneProfile Run, charged as each run starts"):
 * one run is a YOLO pass over every section for one profile, or one site run alone, charged on
 * the account's saved card as it starts. Each YOLO start from the sidebar (a section's YOLO, an
 * Everything run of every section's, their Continue, a pass over Needs you) and each site run
 * alone is said to the backend before it starts (POST /runs), once, which alone decides whether it
 * is charged: within 24 hours of a charged
 * pass, the same profile's YOLO starts and sites are part of it, while it is the same person. The
 * app says only which run it is, by an id it makes, whether it is a YOLO start or a site alone,
 * codes of the profile and the site: HMACs with a key made here, kept in userData/run-key.json,
 * that never leaves this computer, so the backend can tell profiles and sites apart, but never
 * which they are; and the fingerprint of the person the profile is (profileService.ts), which the
 * backend refuses on any plan unless the account claimed it (409 profile_not_claimed).
 *
 * A run the backend charged, or a retry of one, waits on the backend again as its first site
 * starts (POST /runs/{runId}/begin): from then on it isn't refunded. One that fails to start
 * before then is said (POST /runs/{runId}/refund) and refunded at once.
 *
 * Only a run on OneProfile Run waits on the answer: should the backend not answer, or refuse it,
 * it doesn't start, as it couldn't be charged. A card refused, none saved, or its bank asking the
 * customer to confirm the payment on Stripe's page is a payment problem (`payment()`), which the
 * Account card shows with the button that helps; after the bank's confirmation, the same run
 * started again keeps its id, so the payment confirmed is the one it is charged. Any other
 * account's run goes on whatever the answer, as the app gates no run by the account's state (the
 * backend answers those `not_charged`).
 */
export class RunService {
  private key: Buffer | undefined;
  /** The run whose bank asked the customer to confirm its payment, and Stripe's page for it: started again, it keeps its id. */
  private confirming: (RunAsk & { url: string }) | null = null;
  private problem: RunPaymentView | null = null;
  private readonly listeners = new Set<(view: RunPaymentView | null) => void>();

  constructor(
    private readonly userData: string,
    private readonly api: ApiClient | null,
    private readonly options: RunServiceOptions,
  ) {}

  get file(): string {
    return path.join(this.userData, "run-key.json");
  }

  /** The profile `profileId`'s code: never its id. */
  profileCode(profileId: string): string {
    return this.code(`oneprofile-run-profile|${profileId}`);
  }

  /** A site's code for the profile `profileId`: never the site's id, nor the profile's. */
  siteCode(profileId: string, siteId: string): string {
    return this.code(`oneprofile-run-site|${profileId}|${siteId}`);
  }

  /** Why the last run couldn't be paid for, and what helps, for the Account card; null once a run starts, or signed out. */
  payment(): RunPaymentView | null {
    return this.options.signedIn() ? this.problem : null;
  }

  /** Stripe's page where the customer confirms the payment their bank asked about, while there is one. */
  confirmationUrl(): string | null {
    return this.confirming?.url ?? null;
  }

  /** Tells `listener` of each payment problem, and of its end (null). */
  onPayment(listener: (view: RunPaymentView | null) => void): void {
    this.listeners.add(listener);
  }

  /** Forgets the payment problem and the page: signed out, they were another account's. */
  reset(): void {
    this.confirming = null;
    this.show(null);
  }

  /**
   * Says the run `run` is starting: the backend's answer, and what to say of it next (StartedRun),
   * or UNCHARGED where there is none to ask (signed out, or no backend in the build). Throws why
   * the run can't start: on OneProfile Run where it couldn't be said, and for any account where
   * the backend refused it (a payment problem, or a run settled already).
   */
  async start(run: RunAsk): Promise<StartedRun> {
    const { api } = this;
    if (!api || !this.options.signedIn()) return UNCHARGED;
    // The person couldn't be claimed (the backend not reached): as if the run couldn't be said.
    if (!run.fingerprint) {
      if (this.options.plan() === "run") throw new Error(msg("This run didn't start: {@why}", { why: problemOf(new ApiError("network", "unreached")) }));
      return UNCHARGED;
    }
    // The run whose payment the customer was asked to confirm, started again: its own id, so the payment confirmed is its charge.
    const confirming = this.confirming;
    const runId = confirming && sameRun(confirming, run) ? confirming.runId : run.runId;
    const body: RunStart = { runId, kind: run.kind, profile: this.profileCode(run.profileId), ...(run.kind === "site" ? { site: this.siteCode(run.profileId, run.siteId) } : {}), fingerprint: run.fingerprint };
    let answer: RunStarted;
    try {
      answer = await this.say<RunStarted>(api, "/runs", body);
    } catch (failure) {
      const refused = refusalOf(failure);
      if (refused) {
        if (refused.problem.action === "confirm-payment" && refused.url) this.confirming = { ...run, runId, url: refused.url };
        else this.confirming = null;
        this.show(refused.problem);
        throw new Error(msg("This run didn't start. {@why}", { why: refused.problem.text }));
      }
      if (failure instanceof ApiError && (failure.code === "run_refunded" || failure.code === "run_ended")) {
        this.confirming = null;
        throw new Error(msg("This run didn't start: it ended before its first site, and its payment was refunded or never taken. Start it again."));
      }
      // Any plan's: the profile is a person the account hasn't claimed (edited into one past the plan's).
      if (failure instanceof ApiError && failure.code === "profile_not_claimed") throw new Error(msg("This run didn't start: {@why}", { why: NOT_CLAIMED }));
      if (this.options.plan() === "run") throw new Error(msg("This run didn't start: {@why}", { why: problemOf(failure) }));
      return UNCHARGED;
    }
    this.confirming = null;
    this.show(null);
    if (answer?.run?.charged) this.options.billed?.();
    const metered = answer?.run?.charged === true || answer?.run?.reason === "retry";
    return {
      answer,
      begin: metered ? () => this.begin(runId) : UNCHARGED.begin,
      failed: answer?.run?.charged === true ? (why) => this.refund(runId, why) : UNCHARGED.failed,
    };
  }

  /** Says the run `runId`'s first site is starting, and waits for the backend to have it: throws why the run must not go on. */
  private async begin(runId: string): Promise<void> {
    try {
      await this.say(this.api!, `/runs/${runId}/begin`, {}, BEGIN_TIMEOUT_MS);
      this.options.billed?.();
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === "run_refunded") throw new Error(msg("This run stopped before its first site: its payment was refunded, as it hadn't started. Start it again."));
      throw new Error(msg("This run stopped before its first site: {@why} Start it again: within 24 hours it starts without another charge, and a run whose first site never starts is refunded.", { why: problemOf(failure) }));
    }
  }

  /** Says the charged run `runId` failed to start before its first site, so it is refunded at once; should the backend not hear, its hourly sweep refunds it within a day. */
  private async refund(runId: string, why: unknown): Promise<void> {
    const detail = (why instanceof Error ? why.message : String(why)).replace(/\s+/g, " ").trim().slice(0, DETAIL_LENGTH);
    await this.say(this.api!, `/runs/${runId}/refund`, { reason: "start_failed", ...(detail ? { detail } : {}) }, BEGIN_TIMEOUT_MS).catch(() => undefined);
  }

  /**
   * Takes one of the free trial's sign-ups for the site `siteId`, of the profile `profileId`,
   * before it runs (POST /trial/signups), for the person `fingerprint` is: one a site, profile and
   * person, so a site run again takes none. Null where it may run (a sign-up taken, or taken
   * before), or why it can't, in words: the trial's sign-ups used, another profile's, a person not
   * claimed, or the backend not reached to count it.
   */
  async trialSignup(profileId: string, siteId: string, fingerprint: string | null): Promise<string | null> {
    const { api } = this;
    if (!api || !this.options.signedIn()) return null;
    if (!fingerprint) return trialProblemOf(new ApiError("network", "unreached"));
    const body: TrialSignupStart = { profile: this.profileCode(profileId), site: this.siteCode(profileId, siteId), fingerprint };
    try {
      const answer = await this.say<TrialSignupTaken>(api, "/trial/signups", body);
      if (answer?.signup?.taken) this.options.billed?.();
      return null;
    } catch (failure) {
      // Refused: what the Account card says is now old, too.
      this.options.billed?.();
      return trialProblemOf(failure);
    }
  }

  /**
   * Posts `body` to `path` (the same each time, so it is still the one run or sign-up), and again
   * after a wait where the failure may pass by itself, ATTEMPTS times in all: the answer, or the
   * last failure thrown.
   */
  private async say<T>(api: ApiClient, path: string, body: object, timeoutMs = RUN_TIMEOUT_MS): Promise<T> {
    const wait = this.options.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    for (let attempt = 1; ; attempt++) {
      try {
        return await api.post<T>(path, body, { timeoutMs });
      } catch (err) {
        if (attempt >= ATTEMPTS || !passing(err)) throw err;
        await wait(Math.min(MAX_WAIT_MS, Math.max(WAIT_MS * attempt, (err as ApiError).retryAfterMs ?? 0)));
      }
    }
  }

  private show(view: RunPaymentView | null): void {
    if (this.problem === view) return;
    this.problem = view;
    for (const listener of this.listeners) listener(view);
  }

  private code(text: string): string {
    return createHmac("sha256", this.siteKey()).update(text).digest().subarray(0, CODE_BYTES).toString("base64url");
  }

  /** The key the codes are made with: the saved one, or one made now and saved, with the file's lock held, as the app and a spool runner share userData. */
  private siteKey(): Buffer {
    this.key ??= saved(this.file) ?? updateShared(this.file, () => saved(this.file) ?? make(this.file));
    return this.key;
  }
}

/** Whether two runs are the same run started again: the same profile, as the same person, kind and site. */
function sameRun(a: RunAsk, b: RunAsk): boolean {
  return a.profileId === b.profileId && a.fingerprint === b.fingerprint && a.kind === b.kind && (a.kind !== "site" || (b.kind === "site" && a.siteId === b.siteId));
}

/** Why a run or a sign-up can't start for a profile whose person the account didn't claim: edited into another person past the plan's. */
export const NOT_CLAIMED = msg("this profile is now a person your plan doesn't cover. Replace a person from your Account, or change the profile back.");

/** Whether `err` may pass by itself (no answer, too many requests at once, or the backend's own failure), so saying it again may get one. */
function passing(err: unknown): boolean {
  return err instanceof ApiError && (err.kind === "network" || err.kind === "timeout" || (err.kind === "http" && ((err.status ?? 0) >= 500 || err.status === 429)));
}

/** A run refused for its payment (402): what the Account card says, and for a bank's confirmation, Stripe's page for it. */
function refusalOf(err: unknown): { problem: RunPaymentView; url: string | null } | null {
  if (!(err instanceof ApiError) || err.status !== 402) return null;
  const said = typeof err.details.declineMessage === "string" ? err.details.declineMessage : null;
  if (err.code === "payment_needs_authentication") {
    const url = typeof err.details.url === "string" && /^https:\/\//.test(err.details.url) ? err.details.url : null;
    return {
      problem: { kind: "authentication", title: msg("Confirm this run's payment"), text: msg("Your card's bank asks you to confirm this payment. Confirm it on Stripe's page, then start the run again: it starts on the payment you confirmed."), action: "confirm-payment" },
      url,
    };
  }
  if (err.code === "payment_method_missing") {
    return { problem: { kind: "no-card", title: msg("Add a card for OneProfile Run"), text: msg("There's no card on your account for OneProfile Run, which charges each run as it starts. Add one, then start the run again."), action: "update-card" }, url: null };
  }
  const why = said ?? msg("Your card was declined.");
  return { problem: { kind: "declined", title: msg("Card declined"), text: msg("{@why}, so nothing was charged. Update your card, then start the run again.", { why: why.replace(/\.$/, "") }), action: "update-card" }, url: null };
}

/** Why a run on OneProfile Run couldn't be said, in words. */
function problemOf(err: unknown): string {
  if (err instanceof ApiError && (err.kind === "network" || err.kind === "timeout")) return msg("OneProfile's server couldn't be reached, and OneProfile Run charges each run before it starts. Check your internet connection and try again.");
  if (err instanceof ApiError && err.code === "account_expired") return msg("your OneProfile plan has ended. Choose a plan to keep running sites.");
  if (err instanceof ApiError && err.code === "account_disabled") return msg("this account is turned off.");
  if (err instanceof ApiError && err.code === "terms_required") return msg("accept the Terms of Service and Privacy Policy first.");
  if (err instanceof ApiError && (err.code === "session_in_use" || err.code === "session_taken_over")) return msg("OneProfile is in use on another computer.");
  if (err instanceof ApiError && (err.code === "device_unregistered" || err.code === "review_required")) return msg("this computer isn't one of your account's computers yet. Sign in on it again.");
  return msg("OneProfile's server couldn't take it, and OneProfile Run charges each run before it starts. Try again in a moment.");
}

/** Why a trial's sign-up can't run, in words. */
function trialProblemOf(err: unknown): string {
  if (err instanceof ApiError && err.code === "trial_signups_used") return TRIAL_USED_UP;
  if (err instanceof ApiError && err.code === "profile_not_claimed") return msg("This sign-up didn't start: {@why}", { why: NOT_CLAIMED });
  if (err instanceof ApiError && err.code === "account_expired") return msg("Your free trial is over. Choose a plan to keep using OneProfile.");
  if (err instanceof ApiError && (err.kind === "network" || err.kind === "timeout")) return msg("OneProfile's server couldn't be reached to count this sign-up, and your free trial counts each one. Check your internet connection and try again.");
  if (err instanceof ApiError && err.code === "account_disabled") return msg("This account is turned off.");
  if (err instanceof ApiError && err.code === "terms_required") return msg("Accept the Terms of Service and Privacy Policy first.");
  if (err instanceof ApiError && (err.code === "session_in_use" || err.code === "session_taken_over")) return msg("OneProfile is in use on another computer.");
  if (err instanceof ApiError && (err.code === "device_unregistered" || err.code === "review_required")) return msg("This computer isn't one of your account's computers yet. Sign in on it again.");
  return msg("OneProfile's server couldn't count this sign-up, and your free trial counts each one. Try again in a moment.");
}

/** Why a sign-up can't start once the trial's sign-ups are all used. */
export const TRIAL_USED_UP = msg("You've used your free trial's 30 sign-ups. Choose a plan to keep signing up.");

function saved(file: string): Buffer | undefined {
  try {
    const { key } = JSON.parse(readFileSync(file, "utf8")) as { key?: unknown };
    return typeof key === "string" && KEY.test(key) ? Buffer.from(key, "base64url") : undefined;
  } catch {
    return undefined;
  }
}

function make(file: string): Buffer {
  const key = randomBytes(32);
  writeAtomic(file, `${JSON.stringify({ key: key.toString("base64url"), createdAt: new Date().toISOString() }, null, 2)}\n`);
  return key;
}
