import { createHmac, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { PlanView } from "../../shared/types";
import { updateShared, writeAtomic } from "../files";
import { ApiError, type ApiClient } from "./apiClient";
import type { RunStart, RunStarted, TrialSignupStart, TrialSignupTaken } from "./contract";

/** How long the backend may take to say whether a run bills: it tells Stripe of a new one first. */
const RUN_TIMEOUT_MS = 15_000;

/** How many times a run is said before it is given up on: the same run id each time, so it is still one run. */
const ATTEMPTS = 3;

/** The wait before saying it again, ms, a second more each time; a 429's or 503's Retry-After where it asks for longer, up to MAX_WAIT_MS. */
const WAIT_MS = 1000;
const MAX_WAIT_MS = 5000;

/** A profile's or a site's code: 16 bytes of the HMAC, base64url (22 characters). */
const CODE_BYTES = 16;

/** The key's file's contents: 32 random bytes, base64url. */
const KEY = /^[A-Za-z0-9_-]{43}$/;

export interface RunServiceOptions {
  /** Whether someone is signed in here: signed out, nothing is said. */
  signedIn: () => boolean;
  /** The account's plan as the backend last said it (SubscriptionService.last): a run on OneProfile Run waits on the backend's answer. */
  plan: () => PlanView["plan"];
  /** Tells the Account card again what the account is, once a run was billed (its runs this month), or a trial's sign-up taken (those left). */
  billed?: () => void;
  /** Waits `ms` before a request is said again: setTimeout's, by default. */
  wait?: (ms: number) => Promise<void>;
}

/**
 * OneProfile Run's runs (docs/aws-architecture.md, "OneProfile Pro and Run"): one run is a YOLO
 * pass over every section for one profile, or one site run alone. Each YOLO start from the sidebar
 * (a section's YOLO, its Continue, a pass over Needs you) and each site run alone (from the list,
 * or a spool runner's job) is said to the backend before it starts (POST /runs), which alone
 * decides whether it bills: within 24 hours of a billed pass, the same profile's YOLO starts and
 * sites are part of it. The app says only which run it is, by an id it makes, whether it is a YOLO
 * start or a site alone, and codes of the profile and the site: HMACs with a key made here, kept in
 * userData/run-key.json, that never leaves this computer, so the backend can tell profiles and
 * sites apart, but never which they are.
 *
 * Only a run on OneProfile Run waits on the answer: should the backend not answer, or refuse it,
 * it doesn't start, as it couldn't be billed. Any other account's run goes on whatever the answer,
 * as the app gates no run by the account's state (the backend answers those `not_metered`).
 */
export class RunService {
  private key: Buffer | undefined;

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

  /**
   * Says the run `runId` is starting, for the profile `profileId`: a YOLO start, or the site
   * `siteId` run alone. The backend's answer, or null where there is none to ask (signed out, or no
   * backend in the build). Throws why the run can't start, on OneProfile Run, where it couldn't be
   * said or was refused.
   */
  async start(run: { runId: string; profileId: string; kind: "yolo" } | { runId: string; profileId: string; kind: "site"; siteId: string }): Promise<RunStarted | null> {
    const { api } = this;
    if (!api || !this.options.signedIn()) return null;
    const body: RunStart = { runId: run.runId, kind: run.kind, profile: this.profileCode(run.profileId), ...(run.kind === "site" ? { site: this.siteCode(run.profileId, run.siteId) } : {}) };
    try {
      const answer = await this.say<RunStarted>(api, "/runs", body);
      if (answer?.run?.billed) this.options.billed?.();
      return answer;
    } catch (failure) {
      if (this.options.plan() === "run") throw new Error(`This run didn't start: ${problemOf(failure)}`);
      return null;
    }
  }

  /**
   * Takes one of the free trial's sign-ups for the site `siteId`, of the profile `profileId`,
   * before it runs (POST /trial/signups): one a site and profile, so a site run again takes none.
   * Null where it may run (a sign-up taken, or taken before), or why it can't, in words: the
   * trial's sign-ups used, another profile's, or the backend not reached to count it.
   */
  async trialSignup(profileId: string, siteId: string): Promise<string | null> {
    const { api } = this;
    if (!api || !this.options.signedIn()) return null;
    const body: TrialSignupStart = { profile: this.profileCode(profileId), site: this.siteCode(profileId, siteId) };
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
  private async say<T>(api: ApiClient, path: string, body: object): Promise<T> {
    const wait = this.options.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
    for (let attempt = 1; ; attempt++) {
      try {
        return await api.post<T>(path, body, { timeoutMs: RUN_TIMEOUT_MS });
      } catch (err) {
        if (attempt >= ATTEMPTS || !passing(err)) throw err;
        await wait(Math.min(MAX_WAIT_MS, Math.max(WAIT_MS * attempt, (err as ApiError).retryAfterMs ?? 0)));
      }
    }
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

/** Whether `err` may pass by itself (no answer, too many requests at once, or the backend's own failure), so saying it again may get one. */
function passing(err: unknown): boolean {
  return err instanceof ApiError && (err.kind === "network" || err.kind === "timeout" || (err.kind === "http" && ((err.status ?? 0) >= 500 || err.status === 429)));
}

/** Why a run on OneProfile Run couldn't be said, in words. */
function problemOf(err: unknown): string {
  if (err instanceof ApiError && (err.kind === "network" || err.kind === "timeout")) return "OneProfile's server couldn't be reached to count it, and OneProfile Run bills each run. Check your internet connection and try again.";
  if (err instanceof ApiError && err.code === "account_expired") return "your OneProfile Run subscription has ended. Subscribe again to keep running sites.";
  if (err instanceof ApiError && err.code === "account_disabled") return "this account is turned off.";
  if (err instanceof ApiError && err.code === "terms_required") return "accept the Terms of Service and Privacy Policy first.";
  if (err instanceof ApiError && (err.code === "session_in_use" || err.code === "session_taken_over")) return "OneProfile is in use on another computer.";
  if (err instanceof ApiError && (err.code === "device_unregistered" || err.code === "review_required")) return "this computer isn't one of your account's computers yet. Sign in on it again.";
  return "OneProfile's server couldn't count it, and OneProfile Run bills each run. Try again in a moment.";
}

/** Why a trial's sign-up can't run, in words. */
function trialProblemOf(err: unknown): string {
  if (err instanceof ApiError && err.code === "trial_signups_used") return TRIAL_USED_UP;
  if (err instanceof ApiError && err.code === "trial_one_profile") return "Your free trial is for one profile, and it's another of yours. Choose a plan to sign this profile up too.";
  if (err instanceof ApiError && err.code === "account_expired") return "Your free trial is over. Choose a plan to keep using OneProfile.";
  if (err instanceof ApiError && (err.kind === "network" || err.kind === "timeout")) return "OneProfile's server couldn't be reached to count this sign-up, and your free trial counts each one. Check your internet connection and try again.";
  if (err instanceof ApiError && err.code === "account_disabled") return "This account is turned off.";
  if (err instanceof ApiError && err.code === "terms_required") return "Accept the Terms of Service and Privacy Policy first.";
  if (err instanceof ApiError && (err.code === "session_in_use" || err.code === "session_taken_over")) return "OneProfile is in use on another computer.";
  if (err instanceof ApiError && (err.code === "device_unregistered" || err.code === "review_required")) return "This computer isn't one of your account's computers yet. Sign in on it again.";
  return "OneProfile's server couldn't count this sign-up, and your free trial counts each one. Try again in a moment.";
}

/** Why a sign-up can't start once the trial's sign-ups are all used. */
export const TRIAL_USED_UP = "You've used your free trial's 30 sign-ups. Choose a plan to keep signing up.";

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
