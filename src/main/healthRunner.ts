import { BrowserWindow, type Session, type WebContents } from "electron";
import type { HealthCheck, HealthSite, Profile } from "../shared/types";
import { fillOrSignedIn, handOffIfBlocked, requireSoftPullDisclosure } from "./adapters/guards";
import type { PageShape } from "./adapters/stepFiller";
import type { Adapter, AdapterContext } from "./adapters/types";
import { Cdp, readPage } from "./cdp";
import type { QuotaState } from "./codeQuota";
import { asksForText, fingerprintOf, formChange, judge, keepsFingerprint, type CheckEnd, type Fingerprint } from "./healthCheck";
import type { Platform } from "./platforms";
import { watchReplies } from "./siteReplies";
import { BLOCK_PAGE, NETWORK_BLOCKS } from "./walls";
import { needOf } from "../shared/types";

/** What a health check runs with: the sites, and everything outside the run itself, so a test can stand in for it. */
export interface HealthDeps {
  /** By id: the check's sites, in its order. */
  adapters: Map<string, Adapter>;
  /** The profile it fills sites with (healthCheck.ts, healthProfile): the owner's with its test address, or a customer's own. */
  profile: Profile;
  /**
   * A customer's check (healthProfile's `withheld`): from before each site loads, no request of its
   * window's session may carry the profile's email, phone or SSN (RequestFilter.withhold); the
   * first that would is cancelled, and ends the site's check there. Returns what ends it. Unset in
   * the owner's, whose test address takes the codes.
   */
  withhold?(session: Session, held: (url: string) => void): () => void;
  /** The window the check's hidden windows belong to, so they close with it. */
  parent?: BrowserWindow;
  allowed(adapter: Adapter, url: string): boolean;
  /** Told each site's hidden window as it opens, before it loads anything. */
  opened?(contents: WebContents, adapter: Adapter): void;
  platformOf(adapter: Adapter): Platform;
  /** Whether a site's platform will send the address another code, `pending` being asked for now; and saving one asked for. */
  quota(platform: Platform, pending: number): QuotaState;
  recordCode(platform: Platform, site: string, at: number): void;
  /** Each site's form at the last check that saw it whole. */
  fingerprints: Record<string, Fingerprint>;
  concurrency: number;
  /** The least time between two sites starting. */
  gapMs: number;
  /** The longest one site's check may take. */
  timeLimitMs: number;
  /** Saves the check and shows it, after every change. */
  publish(check: HealthCheck): void;
  /** A command-line check's lines. */
  log?(line: string): void;
}

/** Network errors that are a site refusing the browser, not just slow. */
const REFUSED = new Set([...NETWORK_BLOCKS].filter((code) => !/TIMED_OUT|TIMEOUT/.test(code)));

/** Page-side: whether the page asks for a code texted to a phone, by its own words. */
const TEXTED_PAGE = `(() => /\\b(we('ve| have)? (sent|texted)|enter the (\\d-digit )?code (we )?(sent|texted))\\b[^.]{0,80}\\b(phone|mobile|number ending)\\b|\\bverify your (phone|mobile)( number)?\\b|\\btext(ed)? (you )?a (\\d-digit |verification )?code\\b/i.test((document.body?.innerText ?? "").slice(0, 5000)))()`;

/** The hand-off that ends a site's check: a test run stops at the first. */
class HandedOff extends Error {}

/** A request that would have sent the profile's details (HealthDeps.withhold), which ends a site's check before it is sent. */
class Withheld extends Error {}

let made = 0;

/**
 * One site's check: loads its start page once, in a hidden window of fresh in-memory storage,
 * and runs it as a test run (never submitting or creating anything, no Gmail), stopping at the
 * first hand-off: its code page, a bot check, a question; and in a customer's check, at the first
 * request that would send the profile's details (HealthDeps.withhold), never sent. Returns how it
 * ended and its form.
 */
export async function checkSite(adapter: Adapter, deps: HealthDeps, stop: AbortSignal): Promise<{ end: CheckEnd; shapes: PageShape[]; asked: boolean; stopped: boolean }> {
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    ...(deps.parent ? { parent: deps.parent } : {}),
    webPreferences: { partition: `health-${process.pid}-${++made}`, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  const contents = win.webContents;
  const storage = contents.session;
  storage.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  deps.opened?.(contents, adapter);
  const guard = (event: { preventDefault(): void }, url: string) => {
    if (!deps.allowed(adapter, url)) event.preventDefault();
  };
  contents.on("will-navigate", guard);
  contents.on("will-redirect", guard);
  contents.on("will-prevent-unload", (event) => event.preventDefault());

  const controller = new AbortController();
  const signal = controller.signal;
  const abort = (reason: unknown) => {
    if (!signal.aborted) controller.abort(reason);
    if (!contents.isDestroyed()) contents.stop();
  };
  const timer = setTimeout(() => abort(new Error(`Stopped at its ${deps.timeLimitMs / 1000} s time limit`)), deps.timeLimitMs);
  const onStop = () => abort(new Error("Stopped"));
  stop.addEventListener("abort", onStop, { once: true });

  const cdp = new Cdp(contents, signal, (url) => deps.allowed(adapter, url));
  const shapes: PageShape[] = [];
  const end: CheckEnd = { kind: adapter.kind ?? "prequal" };
  const unwithhold = deps.withhold?.(storage, () => {
    end.withheld = true;
    abort(new Withheld("It stopped before a request that would send your details"));
  });
  let asked = false;
  const ctx: AdapterContext = {
    cdp,
    profile: deps.profile,
    allowSubmit: false,
    testRun: true,
    hardPull: adapter.kind === "hardpull",
    log: () => {},
    siteQuestions: deps.profile.siteQuestions.filter((q) => q.site === adapter.id),
    captchaAtSubmit: !!adapter.captchaAtSubmit,
    recordPage: (shape) => shapes.push(shape),
    handOff: async (reason) => {
      signal.throwIfAborted();
      end.handOff = reason;
      if (needOf(reason) === "code") asked = true;
      abort(new HandedOff(reason));
      throw signal.reason;
    },
  };
  let replies: ReturnType<typeof watchReplies> | null = null;
  try {
    cdp.attach();
    replies = watchReplies(contents);
    ctx.replies = (at) => replies!.since(at);
    ctx.sending = () => replies!.sending();
    await cdp.goto(adapter.startUrl);
    await handOffIfBlocked(ctx);
    if (adapter.kind !== "signup") await requireSoftPullDisclosure(cdp, adapter);
    end.outcome = await fillOrSignedIn(adapter, ctx);
  } catch (err) {
    if (!(signal.reason instanceof HandedOff) && !(signal.reason instanceof Withheld)) {
      const code = (err as { code?: unknown } | null)?.code;
      if (typeof code === "string" && REFUSED.has(code)) end.blocked = `blocked the connection (${code})`;
      else end.error = signal.aborted ? (signal.reason as Error).message : err instanceof Error ? err.message : String(err);
    }
  } finally {
    clearTimeout(timer);
    stop.removeEventListener("abort", onStop);
    if (!contents.isDestroyed()) {
      // Read from the page itself: the run's cdp has stopped with it.
      const page = (script: string) => readPage(contents, script, 2000, false);
      const stuck = !end.outcome || end.outcome === "unrecognized-page";
      if (stuck && !end.blocked && (await page(BLOCK_PAGE))) end.blocked = "showed an Access Denied page";
      if ((end.handOff || stuck) && (await page(TEXTED_PAGE))) end.texted = true;
    }
    replies?.stop();
    cdp.detach();
    win.destroy();
    unwithhold?.();
    await storage.clearStorageData().catch(() => {});
    await storage.clearCache().catch(() => {});
  }
  if (end.handOff && asksForText(end.handOff)) end.texted = true;
  return { end, shapes, asked, stopped: stop.aborted && !end.outcome && !end.handOff && !end.withheld };
}

/** How long the next site waits after `walls` sites in a row met a bot wall: a minute, doubling, to 16. */
function wallWaitMs(walls: number): number {
  return 60_000 * 2 ** Math.min(walls - 1, 4);
}

/**
 * Runs a health check's queued sites, `concurrency` at once, each started no sooner than `gapMs`
 * after the last, and waiting longer after bot walls in a row. A site whose platform won't send
 * the address another code (counting the codes being asked for right now) is not checked this
 * time: it goes first next time (checkOrder). Ends once every site is checked, or Stop. Returns
 * the fingerprints to keep.
 */
export async function runHealthCheck(check: HealthCheck, deps: HealthDeps, stop: AbortSignal): Promise<Record<string, Fingerprint>> {
  const fingerprints: Record<string, Fingerprint> = {};
  /** Codes being asked for right now, by platform id. */
  const pending = new Map<string, number>();
  let nextStart = 0;
  let walls = 0;
  const sleep = (ms: number) => new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      stop.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    stop.addEventListener("abort", done, { once: true });
  });

  /** The next queued site that may run now; those whose platform won't send a code are marked skipped on the way. */
  const take = (): HealthSite | null => {
    for (const entry of check.sites) {
      if (entry.state !== "queued") continue;
      const adapter = deps.adapters.get(entry.id)!;
      const platform = deps.platformOf(adapter);
      const quota = deps.quota(platform, pending.get(platform.id) ?? 0);
      if (quota.open) return entry;
      Object.assign(entry, {
        state: "checked", outcome: "skipped", endedAt: new Date().toISOString(),
        reason: `${platform.name} won't send the test address another code for now, so it goes first next time.`,
      } satisfies Partial<HealthSite>);
      deps.log?.(`HEALTH ${entry.id} skipped: ${entry.reason} ${quota.reason}`);
      deps.publish(check);
    }
    return null;
  };

  const worker = async () => {
    for (;;) {
      // Again after each wait: another worker may have started a site meanwhile.
      for (let wait = nextStart - Date.now(); wait > 0 && !stop.aborted; wait = nextStart - Date.now()) await sleep(wait);
      if (stop.aborted) return;
      const entry = take();
      if (!entry) return;
      const adapter = deps.adapters.get(entry.id)!;
      const platform = deps.platformOf(adapter);
      nextStart = Date.now() + deps.gapMs;
      // Counted as asked for from the start: a code it asks for may come any time.
      pending.set(platform.id, (pending.get(platform.id) ?? 0) + 1);
      Object.assign(entry, { state: "running", reason: "", startedAt: new Date().toISOString() });
      deps.publish(check);
      let judged: ReturnType<typeof judge>;
      let stopped = false;
      try {
        const { end, shapes, asked, stopped: cut } = await checkSite(adapter, deps, stop);
        stopped = cut;
        // An emailed code, not a texted one, counts against the platform's codes for the address.
        if (asked && !end.texted) deps.recordCode(platform, adapter.id, Date.parse(entry.startedAt!));
        const fingerprint = fingerprintOf(shapes);
        end.change = formChange(deps.fingerprints[adapter.id], fingerprint);
        judged = judge(end);
        if (keepsFingerprint(judged.outcome, judged.reason) && fingerprint.length) fingerprints[adapter.id] = fingerprint;
      } catch (err) {
        judged = { outcome: "unreached", reason: `The check failed: ${err instanceof Error ? err.message : String(err)}` };
      } finally {
        pending.set(platform.id, (pending.get(platform.id) ?? 1) - 1);
      }
      // A site Stop cut short wasn't checked.
      if (stopped) Object.assign(entry, { state: "queued", reason: "", startedAt: undefined });
      else Object.assign(entry, { state: "checked", ...judged, endedAt: new Date().toISOString() });
      deps.log?.(`HEALTH ${entry.id} ${entry.outcome ?? "not checked"}: ${entry.reason}`);
      walls = entry.outcome === "bot-check" ? walls + 1 : 0;
      if (walls) {
        const ms = wallWaitMs(walls);
        nextStart = Math.max(nextStart, Date.now() + ms);
        check.waiting = {
          until: new Date(nextStart).toISOString(),
          reason: walls === 1 ? `${entry.name} showed a bot check, so the next site waits a while, in case sites are flagging this network.` : `${walls} sites in a row showed a bot check, so the next site waits longer.`,
        };
      } else {
        delete check.waiting;
      }
      deps.publish(check);
    }
  };
  await Promise.all(Array.from({ length: deps.concurrency }, worker));
  delete check.waiting;
  return fingerprints;
}
