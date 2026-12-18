import { mark, msg, msgn } from "../shared/i18n";
import { availableParallelism, totalmem } from "node:os";
import type { Need, YoloRun, YoloSite, YoloState } from "../shared/types";
import type { Adapter } from "./adapters/types";
import type { QuotaState } from "./codeQuota";
import type { Platform } from "./platforms";

/** The most sites a YOLO run takes at once on any computer, and the least any computer's limit is. */
export const PARALLEL_CEILING = 8;
export const PARALLEL_FLOOR = 2;

/**
 * The most sites a YOLO run takes at once on a computer with `memory` bytes of memory and `cores`
 * processor cores: 2, and 1 more for each 4 GB, but no more than two thirds of its cores, and from
 * PARALLEL_FLOOR to PARALLEL_CEILING. So 4 on an 8 GB computer, 6 on 16 GB with 9 cores or more,
 * and 8 on 24 GB or more with 12 cores or more. Measured on a 36 GB, 12-core Apple M3 Pro: 6 at
 * once kept it at about 40% memory and 31% of its processor on average (68% at the peak), the run
 * itself about 1.7 GB, and it takes 8; the cores' share keeps the peak within a smaller processor.
 * Memory is counted in whole GB, rounded, as a computer sold with 8 GB may report a little less.
 */
export function parallelLimit(memory: number, cores: number): number {
  const gb = Math.round(memory / 2 ** 30);
  return Math.max(PARALLEL_FLOOR, Math.min(PARALLEL_CEILING, 2 + Math.floor(gb / 4), Math.floor((cores * 2) / 3)));
}

/** The most sites a YOLO run takes at once on this computer (parallelLimit). */
export const MAX_PARALLEL = parallelLimit(totalmem(), availableParallelism());

/** The least time between two sites of a parallel YOLO run starting, so loads stay spaced. */
export const START_SPACING_MS = 2000;

/** The least time between two sites of one shared platform starting in a parallel YOLO run. */
export const PLATFORM_SPACING_MS = 5000;

/** Where a run leaves its site in a YOLO run, and why; what for, if it needs the user; and the bot wall it met, if any. */
export interface Settled {
  state: YoloState;
  reason: string;
  need?: Need;
  /** What the site did, after its name: "showed a bot check", "blocked the connection (ERR_CONNECTION_RESET)". */
  wall?: string;
  /** Done as the site has the account already, for this email or this person (YoloSite.account). */
  account?: "existing";
  /** The site didn't run, and no other is to start (`reason` says why: the free trial's sign-ups used); it stays queued, for Continue. */
  stop?: boolean;
  /**
   * Its platform refused the account, and makes the address no new ones until `until` (ISO): the
   * site goes back in the queue, waiting for it (YoloSite.deferred), rather than under Needs you.
   * It runs again in this run only if the platform reopens while other sites still run.
   */
  deferred?: { until: string; reason: string };
}

/** What a YOLO run's queue runs with, so a test can stand in for the sites and the clock's waits. */
export interface QueueDeps<L> {
  /** The site of a queue entry: throws for one no longer in the app. */
  adapter(id: string): Adapter;
  platformOf(adapter: Adapter): Platform;
  /**
   * Whether the site's platform will send the run's address a code now, `pending` codes being asked
   * for meanwhile with it, and `pendingHere` with any address on this computer (every profile's
   * queue): a limit per computer counts those (CodeLimit.per).
   */
  quota(adapter: Adapter, pending: number, pendingHere: number): Promise<QuotaState> | QuotaState;
  /** Runs one site, in one of the lanes, and says how it left it; `entry` is its place in the run. */
  runSite(adapter: Adapter, lane: L, entry: YoloSite): Promise<Settled>;
  /** Where sites run, one at a time each: as many as the run takes at once. The first may be the site panel. */
  lanes: L[];
  /**
   * What it shares with the queues of the other profiles of a YOLO run of several at once
   * (QueueGroup): none for a run of one profile, which has one of its own.
   */
  group?: QueueGroup;
  /**
   * The inbox its sites' emails are read from (main.ts runInbox: the Gmail connected, else the
   * address its profile fills in), for the queues of a group that read the same one (QueueGroup.busy).
   */
  inbox?: string;
  /** The least time between a site's run ending and the next starting. */
  gapMs: number;
  /** The least time between two sites starting. */
  spacingMs: number;
  /** The least time between two sites of one shared platform starting. */
  platformSpacingMs: number;
  /** Saves and shows the run, after every change. */
  publish(run: YoloRun): void;
  /** A command-line run's lines. */
  log?(line: string): void;
  /** Given what ends the wait going on early (Go on now), or null once there is none. */
  onWait?(end: (() => void) | null): void;
  /** How long the queue waits after a site met a bot wall (WALL_WAIT_MS). */
  wallWaitMs?: number;
  /**
   * A run the user started: once its queue is through, its failed sites that may go better a second
   * time (toRetry) run once more, this long after the last of them failed, so no site is loaded
   * more often than the spool runner's pace allows. Unset: none is (a scheduled run retries its
   * own, a pass over Needs you waits for the user).
   */
  retryAfterMs?: number;
  /**
   * Whether the email with the site's code or link (`kind`) has reached Gmail since `since` (ms):
   * a sweep at the run's end, for each site left under Needs you as its email didn't come in the
   * site's own wait (lateEmailSites). Unset: no sweep (a test run reads no Gmail).
   */
  emailCame?(adapter: Adapter, kind: "code" | "link", since: number): Promise<boolean>;
}

/** A site's run left under Needs you as its emailed code or link didn't reach Gmail in its wait (gmailReader's words). */
const EMAIL_MISSING = /\bNo email from .+ with a (code|link) reached your Gmail\b/;

/**
 * The sites of a run, with what their site emails, that the sweep at its end looks for in Gmail
 * once more: those under Needs you for an emailed code or link that didn't come in the site's own
 * wait (WAIT_MS), once each, so a late one is used rather than left for the user.
 */
export function lateEmailSites(run: YoloRun, adapter: (id: string) => Adapter | null): Array<{ entry: YoloSite; adapter: Adapter; kind: "code" | "link" }> {
  return run.sites.flatMap((entry) => {
    if (entry.state !== "needs-user" || entry.lateEmail || !EMAIL_MISSING.test(entry.reason)) return [];
    const site = adapter(entry.id);
    if (!site?.emailed) return [];
    return [{ entry, adapter: site, kind: "link" in site.emailed ? ("link" as const) : ("code" as const) }];
  });
}

/**
 * A failure that a second try won't change: the site's certificate expired or its name no longer
 * found (mapleblockmeat's ERR_CERT_DATE_INVALID), the site gone from the app, a script error in
 * the run itself (iprefer's ".trim is not a function"), or the profile's own data, which only the
 * user can change.
 */
const PERMANENT_FAILURE = /\bERR_(CERT_[A-Z_]+|SSL_[A-Z_]+|NAME_NOT_RESOLVED|ADDRESS_INVALID)\b|\bUnknown site "|\b(TypeError|ReferenceError|SyntaxError)\b|\bis not a function\b|\bCannot read properties of\b|\byour profile\b|\bsave your profile\b/i;

/**
 * The sites of a run that are run once more at its end: those that failed, but not twice (one
 * retried already), nor for a reason a second try won't change (PERMANENT_FAILURE). A site
 * skipped (a bot check, one account per person) or under Needs you isn't: it would meet the same
 * wall, or wait for the same answer.
 */
export function toRetry(run: YoloRun): YoloSite[] {
  return run.sites.filter((s) => s.state === "failed" && !s.retried && !PERMANENT_FAILURE.test(s.reason));
}

/** When a run's failed sites may run again: `afterMs` after the last of them failed. */
export function retryTime(runs: readonly YoloRun[], now: number, afterMs: number): number {
  const ends = runs.flatMap((run) => toRetry(run).map((s) => (s.endedAt ? Date.parse(s.endedAt) : now)));
  return Math.max(now, ...ends) + afterMs;
}

/** Why a run waits before running its failed sites again, until `until`. */
export function retryWaitReason(count: number, until: number): string {
  const clock = new Date(until).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return msgn(count, "The site that failed runs once more at {time}, so no site is loaded too often.", "The {n} sites that failed run once more at {time}, so no site is loaded too often.", { time: clock });
}

/**
 * How long a YOLO run waits before its next site after one met a bot wall: a few seconds, the same
 * after every wall. A bot check concerns only the site that showed it, which is skipped for the
 * rest of the run (skipWall), not all sites, so there is nothing to wait out longer.
 */
export const WALL_WAIT_MS = 6000;

/** Why a site that showed a bot wall is skipped for the rest of the run. */
export const WALL_SKIP_REASON = mark("bot check");

/**
 * Where a run that met a bot wall leaves its site: skipped for the rest of the run (it isn't run
 * again in it), its bot wall kept. Any other run as it was.
 */
export function skipWall<S extends Settled>(settled: S): S {
  if (!settled.wall) return settled;
  const { need: _, ...rest } = settled;
  return { ...rest, state: "skipped", reason: WALL_SKIP_REASON } as S;
}

/** Why the queue waits after `site` met a bot wall (`wall`, what it did), for `ms`. */
export function wallWaitReason(site: string, wall: string, ms: number): string {
  return msg("{site} {@wall}, so it is skipped for this run, and the next site starts in {seconds} s.", { site, wall, seconds: Math.ceil(ms / 1000) });
}

/** The senders a site's emailed code or link comes from, lower-cased: none for a site that emails none. */
export function sendersOf(adapter: Adapter): string[] {
  return adapter.emailed ? adapter.emailed.from.map((s) => s.trim().toLowerCase()) : [];
}

/** The domain of a sender: an address's, or the domain itself. */
function senderDomain(sender: string): string {
  return sender.includes("@") ? sender.slice(sender.lastIndexOf("@") + 1) : sender;
}

/**
 * Whether an email from one of `a`'s senders could be one of `b`'s: the same address or domain,
 * or one's domain at or under the other's ("mail.shop.com" under "shop.com"). Two sites that can
 * get the same email never wait for one at once, so each code or link goes to the site that asked.
 */
export function sendersOverlap(a: readonly string[], b: readonly string[]): boolean {
  const under = (x: string, y: string) => x === y || x.endsWith(`.${y}`);
  return a.some((x) => b.some((y) => {
    if (x.includes("@") && y.includes("@")) return x === y;
    const dx = senderDomain(x), dy = senderDomain(y);
    return under(dx, dy) || under(dy, dx);
  }));
}

/** A platform that takes none of a queue's sites now: until when (ms), and why, with until when (`reason`) and without (`cause`). */
export interface PlatformWait {
  until: number;
  reason: string;
  cause: string;
}

/**
 * What the queue does next: start an entry, wait for a running site to end or a platform's
 * spacing, or ("codes") nothing: every entry that isn't held back by a running site is on a
 * platform that sends the address no code, or makes it no account, yet. `until` and `reason` are
 * the platform's that reopens soonest, and `waits` each such platform's, once, soonest first, with
 * its limit alone (`cause`, QuotaState.cause).
 */
export type NextStep =
  | { start: YoloSite; adapter: Adapter | null }
  | { wait: "running" }
  | { wait: "codes"; until: number; reason: string; waits: PlatformWait[] }
  | { wait: "spaced"; until: number }
  | { wait: "none" };

/**
 * The queue's next step, its entries in order: the first that may start beside those running
 * (`running`, those of its inbox), and those running for other profiles' inboxes (`elsewhere`):
 * not the same site as any, no sender one of `running` may also get an email from, and its
 * platform able to send the address one more code than those running on it may be asking for
 * (for a limit per computer, those running on it in every queue).
 * An entry whose platform won't send the address a code even with none asked for is marked as
 * waiting for codes (`deferred`), with why; one held back only by a running site isn't. One whose
 * shared platform had a site start less than `platformSpacingMs` ago (`platformStarts`) waits
 * that out, and the next one may start in its place.
 */
export async function nextStep<L>(run: YoloRun, running: readonly Adapter[], deps: Pick<QueueDeps<L>, "adapter" | "platformOf" | "quota"> & Partial<Pick<QueueDeps<L>, "platformSpacingMs">>, platformStarts: ReadonlyMap<string, number> = new Map(), elsewhere: readonly Adapter[] = []): Promise<NextStep> {
  const queued = run.sites.filter((s) => s.state === "queued");
  if (!queued.length) return { wait: "none" };
  /** Each platform that won't take a site of the queue now: until when, and why. */
  const closed = new Map<string, PlatformWait>();
  let spaced = Infinity;
  let held = false;
  for (const entry of queued) {
    let adapter: Adapter;
    try {
      adapter = deps.adapter(entry.id);
    } catch {
      // Gone from the app: its run fails, saying so.
      return { start: entry, adapter: null };
    }
    if (running.some((a) => a.id === adapter.id) || elsewhere.some((a) => a.id === adapter.id) || running.some((a) => sendersOverlap(sendersOf(a), sendersOf(adapter)))) {
      held = true;
      continue;
    }
    const platform = deps.platformOf(adapter);
    const platformFree = (platformStarts.get(platform.id) ?? -Infinity) + (deps.platformSpacingMs ?? 0);
    if (platform.shared && platformFree > Date.now()) {
      spaced = Math.min(spaced, platformFree);
      continue;
    }
    const alone = await deps.quota(adapter, 0, 0);
    if (!alone.open) {
      const params = { platform: platform.name, time: new Date(alone.until).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) };
      const reason = alone.computer ? msg("Waits for {platform} to make new accounts on this computer again, about {time}.", params)
        : alone.accounts ? msg("Waits for {platform} to make this address new accounts again, about {time}.", params)
        : msg("Waits for {platform} to send this address codes again, about {time}.", params);
      entry.deferred = { until: new Date(alone.until).toISOString(), reason };
      if (!closed.has(platform.id)) closed.set(platform.id, { until: alone.until, reason: alone.reason, cause: alone.cause ?? alone.reason.replace(/\.$/, "") });
      continue;
    }
    const pending = running.filter((a) => deps.platformOf(a).id === platform.id).length;
    const pendingHere = pending + elsewhere.filter((a) => deps.platformOf(a).id === platform.id).length;
    if (pendingHere && !(await deps.quota(adapter, pending, pendingHere)).open) {
      held = true;
      continue;
    }
    return { start: entry, adapter };
  }
  if (spaced < Infinity) return { wait: "spaced", until: spaced };
  const waits = [...closed.values()].sort((a, b) => a.until - b.until);
  if (held || !waits.length) return { wait: "running" };
  return { wait: "codes", until: waits[0]!.until, reason: waits[0]!.reason, waits };
}

/**
 * What the queues of a YOLO run of several profiles at once share (docs/multi-profile-runs.md),
 * each profile's its own: the sites running in every queue, so none runs twice at once in any of
 * them, and two that may get the same email never wait for one at once in queues that read one
 * inbox; the last start and each shared platform's last, so starts stay spaced as one queue's
 * are, the queues ready to start taking turns at them; and each site's start and end, which may
 * free the next site of another queue. A run of one profile has one of its own.
 */
export class QueueGroup {
  /** The sites running now, in every queue: with their queue and the inbox it reads. */
  private readonly running = new Map<YoloSite, { adapter: Adapter | null; queue: object; inbox: string | undefined }>();
  /** When the last site started, in any queue, and the last of each shared platform. */
  lastStart = -Infinity;
  readonly platformStarts = new Map<string, number>();
  /** When each queue last started a site: the one that started least lately goes first. */
  private readonly startedBy = new Map<object, number>();
  /** The queues choosing a site to start now (want), which those that started later let go first. */
  private readonly wanting = new Set<object>();
  /** How often a site started or ended, in every queue, and the queues waiting for the next. */
  private changes = 0;
  private readonly waiting = new Set<() => void>();
  /** The queues that let another go first (claim's "turn"), waiting for it to start or to stop choosing. */
  private readonly turns = new Set<() => void>();

  /** How many changes so far: what `ended` is given. */
  get seen(): number {
    return this.changes;
  }

  /** `queue` is choosing a site to start now, its claim to come (claim), or none (unwant). */
  want(queue: object): void {
    this.wanting.add(queue);
  }

  /** `queue` isn't choosing now (it has nothing to start, or let another go first): those that let it go first choose again. */
  unwant(queue: object): void {
    if (this.wanting.delete(queue)) this.wakeTurns();
  }

  /** Resolves once a queue another let go first has started a site, or stopped choosing (claim's "turn"). */
  turn(): Promise<void> {
    return new Promise<void>((resolve) => this.turns.add(resolve));
  }

  /**
   * Takes `adapter`'s site to start now for `queue` (`entry`, its place in its run), unless another
   * queue started one since `queue` chose it that it must now wait for: a start less than
   * `spacingMs` ago, the same site, one that may get the same email in a queue of `inbox`, or
   * a site of its shared `platform` less than its spacing ago ("busy": it chooses again). Or
   * ("turn") another queue is choosing too that started a site less lately: that one goes first,
   * and this one waits for it (turn). A queue alone in its group always has it.
   */
  claim(entry: YoloSite, adapter: Adapter | null, queue: object, inbox: string | undefined, rules: { spacingMs: number; platform?: Platform; platformSpacingMs: number }): "taken" | "busy" | "turn" {
    const now = Date.now();
    const last = this.startedBy.get(queue) ?? -Infinity;
    if ([...this.wanting].some((other) => other !== queue && (this.startedBy.get(other) ?? -Infinity) < last)) return "turn";
    if (now < this.lastStart + rules.spacingMs) return "busy";
    if (adapter) {
      const { running, elsewhere } = this.busy(queue, inbox);
      if (running.some((a) => a.id === adapter.id) || elsewhere.some((a) => a.id === adapter.id)) return "busy";
      if (running.some((a) => sendersOverlap(sendersOf(a), sendersOf(adapter)))) return "busy";
      if (rules.platform?.shared && now < (this.platformStarts.get(rules.platform.id) ?? -Infinity) + rules.platformSpacingMs) return "busy";
    }
    this.running.set(entry, { adapter, queue, inbox });
    this.lastStart = now;
    this.startedBy.set(queue, now);
    if (adapter && rules.platform) this.platformStarts.set(rules.platform.id, now);
    this.wanting.delete(queue);
    this.changed();
    return "taken";
  }

  /** A site's run ended: the queues waiting go on. */
  end(entry: YoloSite): void {
    this.running.delete(entry);
    this.changed();
  }

  /** Resolves once a site has started or ended, in any queue, since `seen`. */
  ended(seen: number): Promise<void> {
    return new Promise<void>((resolve) => {
      if (this.changes !== seen) resolve();
      else this.waiting.add(resolve);
    });
  }

  private changed(): void {
    this.changes++;
    for (const wake of [...this.waiting]) wake();
    this.waiting.clear();
    this.wakeTurns();
  }

  private wakeTurns(): void {
    for (const wake of [...this.turns]) wake();
    this.turns.clear();
  }

  /**
   * The sites running that `queue`'s next must wait for (nextStep): its own and those of queues of
   * the same inbox (`running`), and the others' (`elsewhere`), which only the same site waits for.
   */
  busy(queue: object, inbox: string | undefined): { running: Adapter[]; elsewhere: Adapter[] } {
    const running: Adapter[] = [];
    const elsewhere: Adapter[] = [];
    for (const site of this.running.values()) {
      if (!site.adapter) continue;
      const mine = site.queue === queue || (inbox !== undefined && site.inbox !== undefined && site.inbox.toLowerCase() === inbox.toLowerCase());
      (mine ? running : elsewhere).push(site.adapter);
    }
    return { running, elsewhere };
  }
}

/**
 * Runs a YOLO run's queued sites in order, as many at once as it has lanes, until they end or
 * Stop is clicked (run.stopping), then marks the run ended. Each site starts no sooner than
 * `spacingMs` after the last started and `gapMs` after the last ended, and `platformSpacingMs`
 * after the last of its shared platform started. A site that meets a bot wall (Settled.wall) is
 * skipped for the rest of the run (skipWall), and the queue waits `wallWaitMs` before starting
 * another. A site whose platform won't send the address another code yet waits, and the next one
 * runs in its place (nextStep), so it has its turn if the platform reopens while others run. The
 * queue itself never waits for a platform: once every site left waits so and none is running, the
 * run ends (after its late emails and its failed sites' one more run, as at any end), those sites
 * left queued for the next run or a Continue, with each platform's reason (YoloRun.leftFor). A
 * scheduled run's next time takes them, as any site not done.
 */
export async function runQueue<L>(run: YoloRun, deps: QueueDeps<L>): Promise<void> {
  const free = [...deps.lanes];
  const running = new Map<YoloSite, Adapter | null>();
  /** The other profiles' queues' sites, starts and ends, where it is one of several (QueueDeps.group). */
  const group = deps.group ?? new QueueGroup();
  /** This queue, in the group. */
  const queue = {};
  const ended = (seen: number) => group.ended(seen);
  let wallUntil = 0;
  let lastEnd = -Infinity;
  const wallMs = deps.wallWaitMs ?? WALL_WAIT_MS;
  // A run continued: what it left last time is its queue again.
  delete run.leftFor;

  /** Waits `ms`; with `endable`, or until Stop or the user's Go on now; with `seen`, or until a site's run ends since then. */
  const pause = async (ms: number, endable: boolean, seen?: number): Promise<void> => {
    let timer: NodeJS.Timeout | undefined;
    const waits: Array<Promise<void>> = [new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))];
    if (endable) waits.push(new Promise<void>((resolve) => deps.onWait?.(resolve)));
    if (seen !== undefined) waits.push(ended(seen));
    await Promise.race(waits);
    clearTimeout(timer);
    if (endable) deps.onWait?.(null);
  };

  const start = (entry: YoloSite, adapter: Adapter | null) => {
    const lane = free.shift()!;
    delete entry.deferred;
    entry.state = "running";
    entry.startedAt = new Date().toISOString();
    deps.publish(run);
    // Set first: a run that fails at once ends before the line after this one.
    running.set(entry, adapter);
    void (async () => {
      let settled: Settled;
      try {
        settled = skipWall(await deps.runSite(deps.adapter(entry.id), lane, entry));
      } catch (err) {
        settled = { state: "failed", reason: err instanceof Error ? err.message : String(err) };
      }
      if (settled.deferred) {
        // Refused by its platform, which now waits: queued again, as a site waiting for it from the
        // start is, once only (YoloSite.platformRefused).
        Object.assign(entry, { state: "queued", reason: "", deferred: settled.deferred, platformRefused: true });
        delete entry.startedAt;
        deps.log?.(`YOLO ${entry.id} deferred: ${settled.deferred.reason}`);
        running.delete(entry);
        free.push(lane);
        deps.publish(run);
        group.end(entry);
        return;
      }
      if (settled.stop) {
        // Not run: left as it was, and the queue stops, those running going on to their end.
        Object.assign(entry, { state: "queued", reason: "" });
        delete entry.startedAt;
        run.stopping = true;
        run.stoppedFor = settled.reason;
        deps.log?.(`YOLO stopped: ${settled.reason}`);
        running.delete(entry);
        free.push(lane);
        deps.publish(run);
        group.end(entry);
        return;
      }
      entry.state = settled.state;
      entry.reason = settled.reason;
      if (settled.need) entry.need = settled.need;
      else delete entry.need;
      if (settled.account) entry.account = settled.account;
      else delete entry.account;
      entry.endedAt = new Date().toISOString();
      lastEnd = Date.now();
      deps.log?.(`YOLO ${entry.id} ${entry.state}: ${entry.reason}${settled.wall ? ` (bot wall: ${settled.wall})` : ""}`);
      if (settled.wall) {
        wallUntil = Math.max(wallUntil, Date.now() + wallMs);
        run.waiting = { until: new Date(wallUntil).toISOString(), reason: wallWaitReason(entry.name, settled.wall, wallMs) };
      }
      running.delete(entry);
      free.push(lane);
      deps.publish(run);
      group.end(entry);
    })();
  };

  /** Whether the run's failed sites have had their one more run (QueueDeps.retryAfterMs). */
  let retried = deps.retryAfterMs === undefined;
  /** Whether Gmail has been looked in once more for the emails that didn't come (QueueDeps.emailCame). */
  let swept = !deps.emailCame;
  /**
   * What a run does once no site of it can start and none is running, one step a call: first Gmail
   * is looked in once more for the emails that didn't come, then its failed sites are queued once
   * more, after their wait. Whether it queued any site again, so the queue goes on.
   */
  const wrapUp = async (): Promise<boolean> => {
    if (!swept) {
      swept = true;
      // Emails that came after their site's wait: a link is opened, a code's site run once more.
      const late: YoloSite[] = [];
      for (const { entry, adapter, kind } of lateEmailSites(run, (id) => {
        try {
          return deps.adapter(id);
        } catch {
          return null;
        }
      })) {
        if (run.stopping) break;
        const since = Date.parse(entry.startedAt ?? run.startedAt);
        if (await deps.emailCame!(adapter, kind, since).catch(() => false)) {
          Object.assign(entry, { state: "queued", reason: "", lateEmail: { kind, since: new Date(since).toISOString() } });
          delete entry.need;
          delete entry.startedAt;
          delete entry.endedAt;
          late.push(entry);
        }
      }
      if (late.length) {
        deps.log?.(`YOLO late emails: ${late.map((e) => e.id).join(" ")}`);
        deps.publish(run);
        return true;
      }
    }
    if (retried) return false;
    retried = true;
    const again = toRetry(run);
    if (!again.length) return false;
    // Its failed sites, once more: after a wait that only Stop or Go on now ends early.
    const until = retryTime([run], Date.now(), deps.retryAfterMs!);
    run.waiting = { until: new Date(until).toISOString(), reason: retryWaitReason(again.length, until) };
    deps.log?.(`YOLO waiting ${Math.round((until - Date.now()) / 1000)} s: ${run.waiting.reason}`);
    deps.publish(run);
    if (until > Date.now()) await pause(until - Date.now(), true);
    delete run.waiting;
    if (run.stopping) return false;
    for (const entry of again) {
      Object.assign(entry, { state: "queued", reason: "", retried: true });
      delete entry.startedAt;
      delete entry.endedAt;
    }
    run.retriedAt = new Date().toISOString();
    deps.publish(run);
    return true;
  };
  for (;;) {
    const seen = group.seen;
    const more = run.sites.some((s) => s.state === "queued");
    // Choosing a site to start only while the spacing is waited out and the next is chosen, below.
    if (run.stopping || !more || !free.length || wallUntil > Date.now()) group.unwant(queue);
    if (run.stopping || !more) {
      if (running.size) {
        await ended(seen);
        continue;
      }
      if (run.stopping) break;
      if (await wrapUp()) continue;
      break;
    }
    if (!free.length) {
      await ended(seen);
      continue;
    }
    // After a bot wall: no site starts until the wait is over, though those running go on.
    if (wallUntil > Date.now()) {
      if (run.waiting) deps.log?.(`YOLO waiting ${Math.round((wallUntil - Date.now()) / 1000)} s: ${run.waiting.reason}`);
      deps.publish(run);
      await pause(wallUntil - Date.now(), true);
      wallUntil = 0;
      delete run.waiting;
      deps.publish(run);
      continue;
    }
    const spaced = Math.max(group.lastStart + deps.spacingMs, lastEnd + deps.gapMs) - Date.now();
    if (spaced > 0) {
      // Waiting its turn to start: a queue that started more lately lets it go first then.
      group.want(queue);
      await pause(spaced, false);
      continue;
    }
    const busy = group.busy(queue, deps.inbox);
    group.want(queue);
    let step: NextStep;
    try {
      step = await nextStep(run, busy.running, deps, group.platformStarts, busy.elsewhere);
    } catch (err) {
      // Never left choosing: the other profiles' queues would wait for it.
      group.unwant(queue);
      throw err;
    }
    if ("start" in step) {
      // Another profile's queue may have started a site it must wait for while this one chose:
      // then it chooses again. One that started less lately, choosing too, goes first.
      const rules = { spacingMs: deps.spacingMs, platformSpacingMs: deps.platformSpacingMs, ...(step.adapter ? { platform: deps.platformOf(step.adapter) } : {}) };
      const claimed = group.claim(step.start, step.adapter, queue, deps.inbox, rules);
      if (claimed === "taken") {
        start(step.start, step.adapter);
        continue;
      }
      // Not choosing while it waits: a queue that let this one go first goes on.
      group.unwant(queue);
      if (claimed === "turn") await group.turn();
      continue;
    }
    group.unwant(queue);
    if (step.wait === "none") continue;
    if (step.wait === "spaced") {
      await pause(step.until - Date.now(), false, seen);
      continue;
    }
    // Marked as waiting for codes on the way: shown at once.
    deps.publish(run);
    if (step.wait === "running") {
      await ended(seen);
      continue;
    }
    if (running.size) {
      // Codes may free up before a running site ends.
      await pause(Math.max(1000, step.until - Date.now()), false, seen);
      continue;
    }
    // Every site left waits for its platform, and none is running: the run never waits for a
    // platform. What a run does at its end comes first (wrapUp), a step at a time, as a platform
    // may reopen meanwhile, and the sites it queues again may run.
    if (!swept || !retried) {
      await wrapUp();
      continue;
    }
    // Then it ends, those sites left queued for the next run, with why: each platform's limit.
    run.leftFor = step.waits.map(({ cause, until }) => ({ cause, until: new Date(until).toISOString() }));
    deps.log?.(`YOLO left ${run.sites.filter((s) => s.state === "queued").length} for the next run: ${step.waits.map((w) => w.reason).join(" ")}`);
    break;
  }
  group.unwant(queue);
  delete run.waiting;
  run.endedAt = new Date().toISOString();
  deps.publish(run);
}
