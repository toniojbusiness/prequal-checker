import type { YoloRun, YoloSite } from "../shared/types";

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
  /** Time left at that rate, ms; null with no rate. */
  leftMs: number | null;
  /** The sites running now, in queue order. */
  running: YoloSite[];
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
  return {
    ended: run.sites.length - left,
    total: run.sites.length,
    left,
    needs: count("needs-user"),
    failed: count("failed"),
    perMinute,
    leftMs: perMinute ? (left / perMinute) * 60_000 : null,
    running,
  };
}

/** "2.4 sites a minute", or "1 site every 3 min" below one a minute. */
export function rateText(perMinute: number): string {
  if (perMinute >= 1) return `${perMinute >= 10 ? Math.round(perMinute) : Math.round(perMinute * 10) / 10} sites a minute`;
  const every = Math.round(10 / perMinute) / 10;
  return `1 site every ${every} min`;
}

/** "about 35 min left", "about 2 h 10 min left", "under a minute left". */
export function leftText(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return "under a minute left";
  if (minutes < 60) return `about ${minutes} min left`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `about ${hours} h${rest ? ` ${rest} min` : ""} left`;
}
