import type { ScrubContext } from "../report";
import { type Outcome, reasonOf } from "../siteOutcomes";
import { ApiError, type ApiClient } from "./apiClient";
import type { SiteOutcomesBody, SiteOutcomesTaken } from "./contract";

/** The most outcomes a request carries: the backend's OUTCOMES_PER_REQUEST. */
export const OUTCOMES_PER_REQUEST = 50;
/** How long an outcome waits for others before they are sent together, ms. */
const BATCH_MS = 30_000;
/** The waits before a batch that couldn't be sent is tried again, ms; after the last, it is dropped. */
const RETRY_MS = [60_000, 5 * 60_000, 15 * 60_000, 30 * 60_000];
/** The most outcomes kept unsent: the oldest go first past it. */
const QUEUE_MOST = 500;
/** How long a request may take, ms. */
const SEND_TIMEOUT_MS = 15_000;

/** A site's outcome waiting to be sent: its reason still as the run left it (redacted for its profile), scrubbed as it is sent. */
interface Queued extends Outcome {
  siteId: string;
  catalog: string | null;
  test: boolean;
  /** How many times it was tried. */
  tries: number;
}

export interface SiteOutcomeServiceOptions {
  /** Whether an account is signed in: outcomes wait until one is, as the route needs its token. */
  signedIn: () => boolean;
  /**
   * Whether outcomes may be sent now: the signed-in account accepted the privacy policy that says
   * they are (config/terms.json's siteOutcomes), and Help improve sites is on. Until then none is
   * kept, and those waiting when it turns false are dropped, never sent.
   */
  allowed: () => boolean;
  /** The app's version and platform, sent with each request. */
  app: SiteOutcomesBody["app"];
  /** What every reason is scrubbed of as it is sent (report.ts' scrub): every value saved on the computer, the account's email, the home folder. */
  context: () => ScrubContext;
  /** Where a batch not sent is told, without its outcomes: the app's error log. */
  log?: (line: string) => void;
  now?: () => number;
  batchMs?: number;
}

/**
 * Telling the backend how a customer's runs' sites ended (docs/api-contract.md, POST
 * /site-outcomes; siteOutcomes.ts says what each says), for the owner's Site problems panel:
 * gathered for BATCH_MS and sent OUTCOMES_PER_REQUEST at a time, tried again a few times when the
 * backend can't be reached, and never shown to the user nor holding up a run. A request that may
 * have been taken (it timed out) isn't sent again, nor one the backend refused; an account's day
 * past its most stops them until the next day. Signed out, those waiting are forgotten: they were
 * the account's runs'.
 */
export class SiteOutcomeService {
  private queue: Queued[] = [];
  private timer: NodeJS.Timeout | null = null;
  private sending: Promise<void> | null = null;
  /** Until when (ms) the account's day is full: nothing is kept or sent before then. */
  private fullUntil = 0;

  constructor(
    private readonly api: ApiClient | null,
    private readonly options: SiteOutcomeServiceOptions,
  ) {}

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  /** Waits to send `outcome` of `siteId`, run from catalog `catalog` (a test run's when `test`). */
  add(siteId: string, catalog: string | null, test: boolean, outcome: Outcome): void {
    if (!this.api || this.now() < this.fullUntil || !this.options.allowed()) return;
    this.queue.push({ ...outcome, siteId, catalog, test, tries: 0 });
    if (this.queue.length > QUEUE_MOST) this.queue.splice(0, this.queue.length - QUEUE_MOST);
    if (this.queue.length >= OUTCOMES_PER_REQUEST) void this.flush();
    else this.wait(this.options.batchMs ?? BATCH_MS);
  }

  /** How many outcomes wait to be sent. */
  pending(): number {
    return this.queue.length;
  }

  /** Signed out: the outcomes waiting are the account's, and forgotten. */
  reset(): void {
    this.queue = [];
    this.fullUntil = 0;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Sends every outcome waiting now (the app quitting, or the batch's wait over): resolves once each request has answered or failed. */
  flush(): Promise<void> {
    this.sending ??= this.send().finally(() => {
      this.sending = null;
      // More came while it sent (sent after the batch's wait), or some wait to be tried again (after their retry's).
      if (!this.queue.length) return;
      const fresh = this.queue.some((q) => !q.tries);
      this.wait(fresh ? (this.options.batchMs ?? BATCH_MS) : RETRY_MS[Math.min(...this.queue.map((q) => q.tries)) - 1]!);
    });
    return this.sending;
  }

  private wait(ms: number): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, ms);
    this.timer.unref?.();
  }

  private async send(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.api || !this.queue.length || !this.options.signedIn()) return;
    if (!this.options.allowed()) {
      this.queue = [];
      return;
    }
    const taken = this.queue;
    this.queue = [];
    const context = this.options.context();
    const kept: Queued[] = [];
    for (const test of [false, true]) {
      const ofKind = taken.filter((q) => q.test === test);
      for (let i = 0; i < ofKind.length; i += OUTCOMES_PER_REQUEST) {
        const batch = ofKind.slice(i, i + OUTCOMES_PER_REQUEST);
        const body: SiteOutcomesBody = {
          app: this.options.app,
          test,
          outcomes: batch.map(({ siteId, catalog, kind, category, reason }) => {
            const line = reason ? reasonOf(reason, context) : "";
            return { siteId, catalog, kind, ...(category ? { category } : {}), ...(line ? { reason: line } : {}) };
          }),
        };
        const outcome = await this.post(body);
        if (outcome === "full") {
          // Nothing more today: those waiting are dropped with this batch, and any come since.
          this.queue = [];
          return;
        }
        if (outcome === "again") kept.push(...batch.map((q) => ({ ...q, tries: q.tries + 1 })).filter((q) => q.tries <= RETRY_MS.length));
      }
    }
    this.queue = [...kept, ...this.queue].slice(-QUEUE_MOST);
  }

  /** Sends one request: "sent", "again" where it surely wasn't taken and may be tried later, "dropped" otherwise, "full" for the account's day. */
  private async post(body: SiteOutcomesBody): Promise<"sent" | "again" | "dropped" | "full"> {
    try {
      await this.api!.post<SiteOutcomesTaken>("/site-outcomes", body, { timeoutMs: SEND_TIMEOUT_MS });
      return "sent";
    } catch (err) {
      if (err instanceof ApiError && err.code === "site_outcomes_limit") {
        const next = Date.parse(String(err.details.nextAt ?? ""));
        this.fullUntil = Number.isNaN(next) ? this.now() + 3_600_000 : next;
        this.log(`Site outcomes not sent: the account's day of them is full, until ${new Date(this.fullUntil).toISOString()}`);
        return "full";
      }
      // Never taken: the backend unreachable, or busy (throttled, or its function failing).
      const again = err instanceof ApiError && (err.kind === "network" || (err.kind === "http" && (err.status === 429 || (err.status ?? 0) >= 500)));
      this.log(`${body.outcomes.length} site outcomes not sent (${err instanceof ApiError ? `${err.kind}${err.status ? ` ${err.status}` : ""}${err.code ? ` ${err.code}` : ""}` : "error"})${again ? ", tried again later" : ""}`);
      return again ? "again" : "dropped";
    }
  }

  private log(line: string): void {
    this.options.log?.(line);
  }
}
