import { lstatSync, readdirSync, rmSync, statSync } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import path from "node:path";

/**
 * What the app keeps of its own debugging records, so userData doesn't grow without end: every
 * run once wrote its page shapes, and a YOLO run its summary, for good. Outcomes (the ledgers),
 * profiles, Gmail connections, code quotas and the health check are never pruned.
 */
export const KEEP = {
  /** A site's page shapes: its last few runs', enough to compare a changed form with. */
  pageShapeRuns: 5,
  /** Page shapes, dumps, explore dumps and blocked-host logs older than this go, but a site's latest run's shapes. */
  maxAgeMs: 30 * 24 * 60 * 60_000,
  /** A profile's YOLO run summaries, of each section: only the latest is shown, the rest are history. */
  yoloRunsPerKind: 50,
  /** A temp file a write cut short left (files.ts writeAtomic): never one being written, which takes moments. */
  tempAgeMs: 24 * 60 * 60_000,
};

/** What a prune removed. */
export interface Pruned {
  files: number;
  bytes: number;
}

/** The size of a file, or of a folder and all in it. */
export function sizeOf(target: string): number {
  try {
    const stat = lstatSync(target);
    if (!stat.isDirectory()) return stat.size;
    return readdirSync(target).reduce((sum, name) => sum + sizeOf(path.join(target, name)), 0);
  } catch {
    return 0;
  }
}

/** sizeOf without holding up the thread, for folders of thousands of files (a browser's storage). */
export async function sizeOfAsync(target: string): Promise<number> {
  try {
    const stat = await lstat(target);
    if (!stat.isDirectory()) return stat.size;
    let sum = 0;
    for (const name of await readdir(target)) sum += await sizeOfAsync(path.join(target, name));
    return sum;
  } catch {
    return 0;
  }
}

function remove(target: string, into: Pruned): void {
  const bytes = sizeOf(target);
  try {
    rmSync(target, { recursive: true, force: true });
    into.files++;
    into.bytes += bytes;
  } catch (err) {
    console.error(`Could not remove ${target}`, err);
  }
}

function entries(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function modified(target: string): number {
  try {
    return statSync(target).mtimeMs;
  } catch {
    return Infinity;
  }
}

/**
 * page-shapes/<site>/<run>: each site's newest `keep` runs, less those older than `maxAgeMs`, but
 * always its newest. Run folders are named by their start time, so they sort by it.
 */
export function prunePageShapes(dir: string, now = Date.now(), keep = KEEP.pageShapeRuns, maxAgeMs = KEEP.maxAgeMs): Pruned {
  const pruned: Pruned = { files: 0, bytes: 0 };
  for (const site of entries(dir)) {
    const runs = entries(path.join(dir, site)).sort().reverse();
    runs.forEach((run, i) => {
      const target = path.join(dir, site, run);
      if (i > 0 && (i >= keep || now - modified(target) > maxAgeMs)) remove(target, pruned);
    });
  }
  return pruned;
}

/** A folder's entries older than `maxAgeMs`: dumps, explore dumps, blocked-host logs. */
export function pruneOlderThan(dir: string, now = Date.now(), maxAgeMs = KEEP.maxAgeMs): Pruned {
  const pruned: Pruned = { files: 0, bytes: 0 };
  for (const name of entries(dir)) {
    const target = path.join(dir, name);
    if (now - modified(target) > maxAgeMs) remove(target, pruned);
  }
  return pruned;
}

/**
 * A profile's yolo-runs/: the newest `keep` summaries of each section. Their names are
 * `<start time>-<section>.bin` (sealed; `.json` as older versions wrote them), so they sort by
 * start time; a run continued keeps its name.
 */
export function pruneYoloRuns(dir: string, keep = KEEP.yoloRunsPerKind): Pruned {
  const pruned: Pruned = { files: 0, bytes: 0 };
  const byKind = new Map<string, string[]>();
  for (const name of entries(dir).filter((f) => /\.(bin|json)$/.test(f)).sort().reverse()) {
    const kind = /-([a-z]+)\.(bin|json)$/.exec(name)?.[1] ?? "";
    byKind.set(kind, [...(byKind.get(kind) ?? []), name]);
  }
  for (const names of byKind.values()) for (const name of names.slice(keep)) remove(path.join(dir, name), pruned);
  return pruned;
}

/** Temp files writes cut short left in `dir` (`<file>.<pid>-<random>.tmp`), a day old. */
export function pruneTemps(dir: string, now = Date.now()): Pruned {
  const pruned: Pruned = { files: 0, bytes: 0 };
  for (const name of entries(dir).filter((f) => /\.\d+-[0-9a-f]{8}\.tmp$/.test(f))) {
    const target = path.join(dir, name);
    if (now - modified(target) > KEEP.tempAgeMs) remove(target, pruned);
  }
  return pruned;
}

/** Prunes everything above in a userData folder and each of its profiles' folders; returns what went, by kind. */
export function pruneUserData(userData: string, now = Date.now()): Record<string, Pruned> {
  const profiles = path.join(userData, "profiles");
  const profileDirs = entries(profiles).map((id) => path.join(profiles, id));
  const sum = (list: Pruned[]): Pruned => list.reduce((a, b) => ({ files: a.files + b.files, bytes: a.bytes + b.bytes }), { files: 0, bytes: 0 });
  return {
    pageShapes: prunePageShapes(path.join(userData, "page-shapes"), now),
    dumps: sum(["dumps", "explore", "blocked-hosts"].map((name) => pruneOlderThan(path.join(userData, name), now))),
    yoloRuns: sum(profileDirs.map((dir) => pruneYoloRuns(path.join(dir, "yolo-runs")))),
    temps: sum([userData, ...profileDirs].map((dir) => pruneTemps(dir, now))),
  };
}
