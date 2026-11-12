import { msg } from "./i18n";
import { EVERYTHING, type SiteSection, type YoloPlan, type YoloRun, type YoloSite } from "./types";

/**
 * Where a YOLO run going on stands, for its card's progress header: worked out from the run alone
 * (each site's state and times), so it reads the same after switching tabs or reloading the
 * sidebar. Kept apart from the card (renderer.ts) so it can be tested.
 */
export interface YoloProgress {
  /** Sites the run is through with, however each ended. */
  ended: number;
  total: number;
  /** Sites still to end: running, or queued. */
  left: number;
  needs: number;
  failed: number;
  /** Sites ended a minute, at the recent rate; null until there's enough to tell. */
  perMinute: number | null;
  /** Time left at that rate, ms; null with no rate, or with sites waiting for their platform (YoloSite.deferred), whose wait the rate can't tell. */
  leftMs: number | null;
  /** The sites running now, in queue order. */
  running: YoloSite[];
  /** An Everything run's section now (sectionNow), or null for a run of one section. */
  section: SectionNow | null;
}

/** Where an Everything run is: the section it is in, and its place among the run's sections, from 1. */
export interface SectionNow {
  section: SiteSection;
  at: number;
  of: number;
}

/** Of an Everything run's sites, how many are in each section, in the order the run takes them, as its confirmation lists them. */
export function sectionsOf(sites: readonly YoloSite[]): NonNullable<YoloPlan["sections"]> {
  const counts = new Map<SiteSection, number>();
  for (const s of sites) if (s.section) counts.set(s.section, (counts.get(s.section) ?? 0) + 1);
  return [...counts].map(([section, count]) => ({ section, count, done: 0 }));
}

/**
 * The section an Everything run is in: its first site running's (several at once can straddle
 * two), or else its next queued one's, or else its last site's; null for a run of one section.
 */
export function sectionNow(run: YoloRun): SectionNow | null {
  if (run.kind !== EVERYTHING) return null;
  const sections = [...new Set(run.sites.map((s) => s.section).filter((s): s is SiteSection => !!s))];
  const site = run.sites.find((s) => s.state === "running") ?? run.sites.find((s) => s.state === "queued") ?? run.sites.at(-1);
  if (!site?.section) return null;
  return { section: site.section, at: sections.indexOf(site.section) + 1, of: sections.length };
}

/** How far back the rate looks: long enough to smooth out one slow site, short enough to follow a change of pace. */
export const RATE_WINDOW_MS = 10 * 60_000;

/**
 * The run's progress at `now`. The rate counts the sites that ran and ended in the last
 * RATE_WINDOW_MS since the run started or was last continued (a site passed by without running,
 * a bot wall's skipped ones, isn't counted), over that time, waits between sites included; with
 * fewer than two such sites there's no rate yet.
 */
export function yoloProgress(run: YoloRun, now: number): YoloProgress {
  const count = (state: YoloSite["state"]) => run.sites.filter((s) => s.state === state).length;
  const running = run.sites.filter((s) => s.state === "running");
  const left = running.length + count("queued");
  const since = Date.parse(run.resumedAt ?? run.startedAt);
  const from = Math.max(since, now - RATE_WINDOW_MS);
  const recent = run.sites.filter((s) => s.startedAt && s.endedAt && Date.parse(s.endedAt) >= from && Date.parse(s.startedAt) >= since).length;
  const minutes = (now - from) / 60_000;
  const perMinute = recent >= 2 && minutes > 0 ? recent / minutes : null;
  // A platform's wait (Koala's hour, or its pace of a few accounts an hour) is longer than the rate says.
  const deferred = run.sites.some((s) => s.state === "queued" && s.deferred && Date.parse(s.deferred.until) > now);
  return {
    ended: run.sites.length - left,
    total: run.sites.length,
    left,
    needs: count("needs-user"),
    failed: count("failed"),
    perMinute,
    leftMs: perMinute && !deferred ? (left / perMinute) * 60_000 : null,
    running,
    section: sectionNow(run),
  };
}

/** "2.4 sites a minute", or "1 site every 3 min" below one a minute: in English (the phone is told it too), shown with localize. */
export function rateText(perMinute: number): string {
  if (perMinute >= 1) return msg("{rate} sites a minute", { rate: perMinute >= 10 ? Math.round(perMinute) : Math.round(perMinute * 10) / 10 });
  const every = Math.round(10 / perMinute) / 10;
  return msg("1 site every {minutes} min", { minutes: every });
}

/** "about 35 min left", "about 2 h 10 min left", "under a minute left". */
export function leftText(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return msg("under a minute left");
  if (minutes < 60) return msg("about {minutes} min left", { minutes });
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? msg("about {hours} h {minutes} min left", { hours, minutes: rest }) : msg("about {hours} h left", { hours });
}
