import { EVERYTHING, SITE_SECTIONS, type SiteSection, type YoloPlan, type YoloRun, type YoloScope, type YoloStart } from "../shared/types";
import type { StartedRun } from "./api/runService";
import { MAX_PARALLEL } from "./yoloQueue";

/**
 * Starting a YOLO run: of one section's sites, or of every section's at once (EVERYTHING), for the
 * profile in use. An Everything run is one YOLO run, its sites in one queue (yoloQueue.ts
 * runQueue), so it keeps the same pace, spacing, bot-wall skips and Sites at once from its first
 * site to its last, and is said to the backend once, as one run (main.ts chargedForRun): one
 * OneProfile Run charge, as a section's is. Every caller starts one the same way (startYolo): the
 * sidebar's YOLO, a scheduled run's passes (schedule.ts), and the phone's relay.
 */

/**
 * The order an Everything run takes the sections in: the simple sign-ups first, which ask for no
 * ID and need no emailed code, so are the quickest; then the other sign-ups and the quotes; the
 * prequalifications, soft pulls on the SSN, last. A run stopped part way, or the free trial's
 * sign-ups used up, has the quick ones behind it.
 */
export const EVERYTHING_ORDER: readonly SiteSection[] = ["simple", "signup", "quote", "prequal"];

/** Whether `scope` is what a YOLO run may take: a section, or every section. */
export function isScope(scope: unknown): scope is YoloScope {
  return scope === EVERYTHING || SITE_SECTIONS.includes(scope as SiteSection);
}

/** The YOLO start asked for (an IPC request's, the phone relay's), checked, or why not; its sites at once no more than this computer takes (MAX_PARALLEL). */
export function checkYoloStart(input: unknown): YoloStart {
  const s = input as Partial<YoloStart> | null;
  if (!s || typeof s !== "object") throw new Error("Bad YOLO request");
  if (!isScope(s.scope)) throw new Error(`Unknown section of sites "${String(s.scope)}"`);
  if (!Number.isInteger(s.count) || s.count! < 0 || typeof s.includeDone !== "boolean") throw new Error("Bad YOLO request");
  if (!Number.isInteger(s.parallel) || s.parallel! < 1) throw new Error("Bad YOLO request");
  // More at once than this computer takes (the phone's relay doesn't know it) is as many as it does.
  return { scope: s.scope, count: s.count!, includeDone: s.includeDone, parallel: Math.min(s.parallel!, MAX_PARALLEL) };
}

/**
 * An Everything run's sites, in its order (EVERYTHING_ORDER): each site once, under the section
 * `sectionOf` says it is in, in list order within it.
 */
export function everythingOrder<S>(sites: readonly S[], sectionOf: (site: S) => SiteSection): Array<{ site: S; section: SiteSection }> {
  const placed = sites.map((site) => ({ site, section: sectionOf(site) }));
  return EVERYTHING_ORDER.flatMap((section) => placed.filter((p) => p.section === section));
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

/** What a YOLO start runs with, so a test can stand in for the app's checks, sites, backend and queue. */
export interface StartDeps<S extends { id: string; name: string }> {
  /** Throws why no YOLO run of `scope` may start now: an update required, a run going on, the free trial. */
  check(scope: YoloScope): void;
  /** Throws why the profile in use can't run now (the session elsewhere, the profile not saved or not claimed); else the person's fingerprint, as claimed. */
  ready(): Promise<string | null>;
  /** The sites a run of `scope` takes, in its order: those not done or with an account, or with `includeDone` those too. */
  queue(scope: YoloScope, includeDone: boolean): Promise<S[]>;
  /** How many sites a run of `scope` could take: its queue with those done, and none left out for the profile. */
  total(scope: YoloScope): number;
  /** The section an Everything run runs a site under. */
  sectionOf(site: S): SiteSection;
  /** Says the run to the backend, which charges it where it is to be (main.ts chargedForRun): once a run. */
  charge(fingerprint: string | null): Promise<StartedRun>;
  /** Whether it is a test run. */
  test: boolean;
  /** Shows the run and runs its queue, its first site waiting on `charge` (main.ts runYolo). */
  begin(run: YoloRun, charge: StartedRun): void;
  now(): number;
}

/**
 * Starts a YOLO run of `start.scope` for the profile in use, validated up front (its confirmation's
 * count still the sites it takes), said to the backend once (deps.charge), and its queue begun;
 * resolves with the run once it has begun, its queue going on. Throws why it couldn't start, before
 * anything is said to the backend where it can tell.
 */
export async function startYolo<S extends { id: string; name: string }>(start: YoloStart, deps: StartDeps<S>): Promise<YoloRun> {
  const { scope, count, includeDone, parallel } = start;
  deps.check(scope);
  const fingerprint = await deps.ready();
  const queue = await deps.queue(scope, includeDone);
  if (queue.length !== count) throw new Error("The list of sites changed. Click YOLO again.");
  if (!queue.length) throw new Error("There are no sites to run");
  const charge = await deps.charge(fingerprint);
  const run: YoloRun = {
    kind: scope,
    test: deps.test,
    startedAt: new Date(deps.now()).toISOString(),
    stopping: false,
    skipped: deps.total(scope) - queue.length,
    ...(parallel > 1 ? { parallel } : {}),
    sites: queue.map((site) => ({ id: site.id, name: site.name, state: "queued", reason: "", ...(scope === EVERYTHING ? { section: deps.sectionOf(site) } : {}) })),
  };
  deps.begin(run, charge);
  return run;
}
