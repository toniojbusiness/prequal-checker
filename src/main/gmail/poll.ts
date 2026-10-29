import { msgn } from "../../shared/i18n";
/**
 * How a run's wait for an email looks in Gmail: at once, then every POLL_MS until the wait's end.
 * Each look is a search and the new messages it finds (5 quota units each), so even six sites
 * waiting at once ask well under Gmail's 250 units a second per user; a look Gmail answers with
 * "too many requests" makes the next one wait longer (GmailBusy).
 */
export const POLL_MS = 2000;

/** How long a run waits for a site's email: codes come within about 30 s, so a site that sent none by then moves on. */
export const WAIT_MS = 45_000;

/** WAIT_MS in words, for the run's log and the hand-off: "45 seconds". */
export function waitWords(ms = WAIT_MS): string {
  const seconds = Math.round(ms / 1000);
  if (seconds % 60) return msgn(seconds, "{n} second", "{n} seconds");
  const minutes = seconds / 60;
  return msgn(minutes, "{n} minute", "{n} minutes");
}

/** The first wait after Gmail says it is asked too often, doubling each time it says so again, to BUSY_MAX_MS. */
const BUSY_MS = 4000;
const BUSY_MAX_MS = 30_000;

/** Gmail's answer that it is asked too often (429, or 403 for a rate limit), with when to ask again where it says. */
export class GmailBusy extends Error {
  constructor(readonly retryAfterMs?: number) {
    super("Gmail is asked too often");
  }
}

/**
 * Whether a Gmail API reply that isn't ok says it is asked too often, and if so the GmailBusy for
 * it: a 429, or a 403 whose reason is a rate limit; its Retry-After, in seconds, when it gives one.
 */
export function busyReply(status: number, body: string, retryAfter: string | null): GmailBusy | null {
  if (status !== 429 && !(status === 403 && /"(rateLimitExceeded|userRateLimitExceeded)"/.test(body))) return null;
  const seconds = Number(retryAfter);
  return new GmailBusy(retryAfter && Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : undefined);
}

/**
 * Calls `look` until it finds something (not undefined), `deadline` (ms) passes or `signal` is
 * aborted: at once, then POLL_MS after each look. A look that Gmail answers with GmailBusy waits
 * BUSY_MS before the next, twice that after each such answer in a row, up to BUSY_MAX_MS, or as
 * long as Gmail says if longer; a look that gets through goes back to every POLL_MS. Any other
 * error ends the wait with it.
 */
export async function pollUntil<T>(
  look: () => Promise<T | undefined>,
  deadline: number,
  signal: AbortSignal,
  sleep: (ms: number, signal: AbortSignal) => Promise<void>,
  now: () => number = Date.now,
): Promise<T | undefined> {
  let busyMs = 0;
  while (!signal.aborted && now() < deadline) {
    let waitMs = POLL_MS;
    try {
      const found = await look();
      if (found !== undefined) return found;
      busyMs = 0;
    } catch (err) {
      if (!(err instanceof GmailBusy)) throw err;
      busyMs = Math.min(busyMs ? busyMs * 2 : BUSY_MS, BUSY_MAX_MS);
      waitMs = Math.max(busyMs, err.retryAfterMs ?? 0);
    }
    await sleep(Math.min(waitMs, Math.max(0, deadline - now())), signal);
  }
  return undefined;
}

/**
 * `call`'s answer, asked again while Gmail says it is asked too often (GmailBusy): after BUSY_MS,
 * twice that after each such answer in a row, up to BUSY_MAX_MS, or as long as Gmail says if
 * longer, `tries` times in all, then failing with the last GmailBusy. For the inbox cleanup's
 * reads, one after another, which wait on Gmail rather than give up on a site.
 */
export async function unlessBusy<T>(call: () => Promise<T>, signal: AbortSignal, sleep: (ms: number, signal: AbortSignal) => Promise<void>, tries = 5): Promise<T> {
  let busyMs = 0;
  for (let tried = 1; ; tried++) {
    signal.throwIfAborted();
    try {
      return await call();
    } catch (err) {
      if (!(err instanceof GmailBusy) || tried >= tries) throw err;
      busyMs = Math.min(busyMs ? busyMs * 2 : BUSY_MS, BUSY_MAX_MS);
      await sleep(Math.max(busyMs, err.retryAfterMs ?? 0), signal);
    }
  }
}
