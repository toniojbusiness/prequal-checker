import { msg } from "../shared/i18n";
import { EVERYTHING, SITE_SECTIONS, type SiteSection, type YoloPlan, type YoloRun, type YoloScope, type YoloShare, type YoloStart } from "../shared/types";
import { fitShares } from "../shared/shares";
import type { StartedRun } from "./api/runService";
import { MAX_PARALLEL } from "./yoloQueue";

/**
 * Starting a YOLO run: of one section's sites, or of every section's at once (EVERYTHING), for the
 * profile in use or for several profiles at once (docs/multi-profile-runs.md). An Everything run
 * is one YOLO run, its sites in one queue (yoloQueue.ts runQueue), so it keeps the same pace,
 * spacing, bot-wall skips and Sites at once from its first site to its last, and is said to the
 * backend once, as one run (main.ts chargedForRun): one OneProfile Run charge, as a section's is.
 * A run of several profiles is one such run for each, in its own profile, the computer's Sites at
 * once shared between them: each is said to the backend as its own run. Every caller starts one
 * the same way (startYolo): the sidebar's YOLO, a scheduled run's passes (schedule.ts), and the
 * phone's relay.
 */

/**
 * The order an Everything run takes the sections in: the simple sign-ups first, which ask for no
 * ID and need no emailed code, so are the quickest; then the other sign-ups and the quotes; the
 * prequalifications, soft pulls on the SSN, after them; and the Hard pull applications last, only
 * where the start picks them (YoloStart.hardPull), as each is a hard credit check once the user
 * submits it. A run stopped part way, or the free trial's sign-ups used up, has the quick ones
 * behind it.
 */
export const EVERYTHING_ORDER: readonly SiteSection[] = ["simple", "signup", "quote", "prequal", "hardpull"];

/** The section an Everything run leaves out unless its start picks it (YoloStart.hardPull). */
export const PICKED_ONLY: SiteSection = "hardpull";

/** Whether `scope` is what a YOLO run may take: a section, or every section. */
export function isScope(scope: unknown): scope is YoloScope {
  return scope === EVERYTHING || SITE_SECTIONS.includes(scope as SiteSection);
}

/**
 * The YOLO start asked for (an IPC request's, the phone relay's), checked, or why not; its sites at
 * once no more than this computer takes (`max`, MAX_PARALLEL), shared by its profiles where it
 * names several (fitShares).
 */
export function checkYoloStart(input: unknown, max = MAX_PARALLEL): YoloStart {
  const s = input as Partial<YoloStart> | null;
  if (!s || typeof s !== "object") throw new Error("Bad YOLO request");
  if (!isScope(s.scope)) throw new Error(`Unknown section of sites "${String(s.scope)}"`);
  if (!Number.isInteger(s.count) || s.count! < 0 || typeof s.includeDone !== "boolean") throw new Error("Bad YOLO request");
  if (!Number.isInteger(s.parallel) || s.parallel! < 1) throw new Error("Bad YOLO request");
  if (s.hardPull !== undefined && typeof s.hardPull !== "boolean") throw new Error("Bad YOLO request");
  // More at once than this computer takes (the phone's relay doesn't know it) is as many as it does.
  // Only an Everything run picks Hard pull: a section's run takes its own sites.
  const start: YoloStart = { scope: s.scope, count: s.count!, includeDone: s.includeDone, parallel: Math.min(s.parallel!, max), ...(s.hardPull && s.scope === EVERYTHING ? { hardPull: true } : {}) };
  if (s.profiles === undefined) return start;
  const shares = s.profiles as unknown;
  if (!Array.isArray(shares) || !shares.length) throw new Error("Bad YOLO request");
  const ids = new Set<string>();
  for (const share of shares as Array<Partial<YoloShare> | null>) {
    if (!share || typeof share !== "object" || typeof share.profile !== "string" || !share.profile || ids.has(share.profile)) throw new Error("Bad YOLO request");
    if (!Number.isInteger(share.count) || share.count! < 0 || !Number.isInteger(share.parallel) || share.parallel! < 1) throw new Error("Bad YOLO request");
    ids.add(share.profile);
  }
  if (shares.length > max) throw new Error(msg("This computer runs at most {count} sites at once, so at most {count} profiles.", { count: max }));
  const fitted = fitShares(shares.map((share: YoloShare) => share.parallel), max);
  return { ...start, profiles: shares.map((share: YoloShare, i) => ({ profile: share.profile, count: share.count, parallel: fitted[i]! })) };
}

/**
 * An Everything run's sites, in its order (EVERYTHING_ORDER): each site once, under the section
 * `sectionOf` says it is in, in list order within it; the Hard pull applications only with
 * `hardPull`, the start's pick.
 */
export function everythingOrder<S>(sites: readonly S[], sectionOf: (site: S) => SiteSection, hardPull = false): Array<{ site: S; section: SiteSection }> {
  const placed = sites.map((site) => ({ site, section: sectionOf(site) }));
  return EVERYTHING_ORDER.filter((section) => hardPull || section !== PICKED_ONLY).flatMap((section) => placed.filter((p) => p.section === section));
}

/**
 * An Everything run's sections for its confirmation (YoloPlan.sections), in its order: of `all`
 * its sites with those done, each one's `queue` sites it runs, and those it leaves out as done.
 * A section with none of its sites is left out.
 */
export function planSections<S>(queue: readonly S[], all: readonly S[], sectionOf: (site: S) => SiteSection): NonNullable<YoloPlan["sections"]> {
  const count = (list: readonly S[], section: SiteSection) => list.filter((s) => sectionOf(s) === section).length;
  return EVERYTHING_ORDER.map((section) => ({ section, count: count(queue, section), done: count(all, section) - count(queue, section) }))
    .filter(({ count, done }) => count + done > 0);
}

/** What a YOLO start runs with, so a test can stand in for the app's checks, profiles, sites, backend and queue. */
export interface StartDeps<S extends { id: string; name: string }> {
  /** Throws why no YOLO run of `scope` may start now: an update required, a run going on, the free trial. */
  check(scope: YoloScope): void;
  /** The profile in use: a start that names no profiles is its. */
  inUse(): string;
  /** A profile's name, for what a start of several says about one of them. */
  nameOf(profile: string): string;
  /** Runs `work` in profile `profile` (profiles.ts withProfileId): each of the calls below is a profile's. */
  inProfile<T>(profile: string, work: () => Promise<T>): Promise<T>;
  /** Throws why the profile can't run now (the session elsewhere, the profile not saved or not claimed); else the person's fingerprint, as claimed. */
  ready(): Promise<string | null>;
  /** The sites a run of `scope` takes, in its order: those not done or with an account, or with `includeDone` those too; an Everything run's Hard pull applications only with `hardPull`. */
  queue(scope: YoloScope, includeDone: boolean, hardPull: boolean): Promise<S[]>;
  /** How many sites a run of `scope` could take: its queue with those done, and none left out for the profile. */
  total(scope: YoloScope, hardPull: boolean): number;
  /** The section an Everything run runs a site under. */
  sectionOf(site: S): SiteSection;
  /** Says the profile's run to the backend, which charges it where it is to be (main.ts chargedForRun): once a run. */
  charge(fingerprint: string | null): Promise<StartedRun>;
  /** Whether it is a test run. */
  test: boolean;
  /** Shows each profile's run and runs its queue, its first site waiting on its `charge` (main.ts beginYolos), `parallel` of its sites at once. */
  begin(parts: Array<{ profile: string; run: YoloRun; charge: StartedRun; parallel: number }>): void;
  now(): number;
}

/**
 * Starts a YOLO run of `start.scope`: for the profile in use, or for each profile it names at once
 * (YoloStart.profiles). Every profile's part is validated up front (its confirmation's count still
 * the sites it takes, its person claimed), then each is said to the backend (deps.charge); should
 * one fail there, those already said are told it failed (StartedRun.failed, which refunds a charged
 * run) and nothing starts. Then each part's queue is begun; resolves with the runs, in the start's
 * order, once they have begun, their queues going on. Throws why it couldn't start.
 */
export async function startYolo<S extends { id: string; name: string }>(start: YoloStart, deps: StartDeps<S>): Promise<YoloRun[]> {
  const { scope, includeDone } = start;
  const hardPull = scope === EVERYTHING && !!start.hardPull;
  deps.check(scope);
  const shares: YoloShare[] = start.profiles ?? [{ profile: deps.inUse(), count: start.count, parallel: start.parallel }];
  const several = shares.length > 1;
  const named = (profile: string, message: string) => (several ? msg("{profile}: {@problem}", { profile: deps.nameOf(profile), problem: message }) : message);
  const ready: Array<{ share: YoloShare; fingerprint: string | null; queue: S[]; skipped: number }> = [];
  for (const share of shares) {
    ready.push(await deps.inProfile(share.profile, async () => {
      const fingerprint = await deps.ready().catch((err: unknown) => {
        throw several ? new Error(named(share.profile, err instanceof Error ? err.message : String(err))) : err;
      });
      const queue = await deps.queue(scope, includeDone, hardPull);
      if (queue.length !== share.count) throw new Error(named(share.profile, msg("The list of sites changed. Click YOLO again.")));
      if (!queue.length) throw new Error(named(share.profile, msg("There are no sites to run")));
      return { share, fingerprint, queue, skipped: deps.total(scope, hardPull) - queue.length };
    }));
  }
  const charges: StartedRun[] = [];
  try {
    for (const { share, fingerprint } of ready) charges.push(await deps.inProfile(share.profile, () => deps.charge(fingerprint)));
  } catch (err) {
    for (const charge of charges) void charge.failed(err);
    throw several && ready[charges.length] ? new Error(named(ready[charges.length]!.share.profile, err instanceof Error ? err.message : String(err))) : err;
  }
  const startedAt = new Date(deps.now()).toISOString();
  const parts = ready.map(({ share, queue, skipped }, i) => {
    const run: YoloRun = {
      kind: scope,
      test: deps.test,
      startedAt,
      stopping: false,
      skipped,
      ...(share.parallel > 1 ? { parallel: share.parallel } : {}),
      ...(several ? { group: startedAt } : {}),
      sites: queue.map((site) => ({ id: site.id, name: site.name, state: "queued", reason: "", ...(scope === EVERYTHING ? { section: deps.sectionOf(site) } : {}) })),
    };
    return { profile: share.profile, run, charge: charges[i]!, parallel: share.parallel };
  });
  deps.begin(parts);
  return parts.map((part) => part.run);
}
