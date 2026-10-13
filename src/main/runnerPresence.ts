import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { BACKGROUND_RECENT, type BackgroundView, type YoloState } from "../shared/types";
import { alive, writeAtomic } from "./files";

/**
 * A spool runner (spool.ts) says it is there by a file in the userData it runs in, so the app the
 * captain opens there can show what it is doing: its spool folder's state.json and results. The
 * file goes when the runner quits; one left by a runner that died is told by its pid.
 */
interface Presence {
  pid: number;
  /** The spool folder. */
  dir: string;
  mode: BackgroundView["mode"];
  startedAt: string;
}

export function presenceFile(userData: string): string {
  return path.join(userData, "background-runner.json");
}

/** Says this process is a spool runner of `dir`; returns what takes it back, as the runner quits. */
export function announceRunner(userData: string, dir: string, mode: Presence["mode"]): () => void {
  const file = presenceFile(userData);
  const presence: Presence = { pid: process.pid, dir, mode, startedAt: new Date().toISOString() };
  try {
    writeAtomic(file, JSON.stringify(presence, null, 2), 0o644);
  } catch (err) {
    console.error("Could not say the spool runner is there", err);
  }
  return () => {
    try {
      const now = JSON.parse(readFileSync(file, "utf8")) as Presence;
      // Another runner's since: it is that one's to take back.
      if (now.pid === process.pid) rmSync(file, { force: true });
    } catch {
      // Gone already.
    }
  };
}

/** The live spool runner of this userData, or null: none says it is there, or the one that did is gone. */
export function liveRunner(userData: string): Presence | null {
  try {
    const presence = JSON.parse(readFileSync(presenceFile(userData), "utf8")) as Presence;
    if (!Number.isInteger(presence.pid) || typeof presence.dir !== "string") return null;
    return presence.pid !== process.pid && alive(presence.pid) ? presence : null;
  } catch {
    return null;
  }
}

const DAY_MS = 24 * 60 * 60_000;
const STATES: YoloState[] = ["queued", "running", "done", "needs-user", "failed", "stopped"];

/**
 * What the live spool runner of this userData is doing, for the app's overview: its state.json,
 * and its last day's results, newest first. Null when no runner is there.
 */
export function runnerView(userData: string, now = Date.now()): BackgroundView | null {
  const runner = liveRunner(userData);
  if (!runner) return null;
  type State = { paused?: unknown; draining?: unknown; running?: unknown; queued?: unknown; waiting?: unknown; updatedAt?: unknown };
  let state: State = {};
  try {
    state = JSON.parse(readFileSync(path.join(runner.dir, "state.json"), "utf8")) as State;
  } catch {
    // Not written yet: the runner has just started.
  }
  const results = path.join(runner.dir, "results");
  // By the time each was written: only the last day's are read.
  const files = existsSync(results)
    ? readdirSync(results).filter((f) => f.endsWith(".json")).map((f) => {
      try {
        return { file: path.join(results, f), at: statSync(path.join(results, f)).mtimeMs };
      } catch {
        return { file: "", at: 0 };
      }
    }).filter((f) => now - f.at < DAY_MS).sort((a, b) => b.at - a.at)
    : [];
  const recent: BackgroundView["recent"] = [];
  const today: BackgroundView["today"] = {};
  for (const { file } of files) {
    try {
      const r = JSON.parse(readFileSync(file, "utf8")) as { site?: unknown; profile?: unknown; state?: unknown; reason?: unknown; endedAt?: unknown };
      if (typeof r.site !== "string" || !r.site || !STATES.includes(r.state as YoloState)) continue;
      const entry = { site: r.site, profile: String(r.profile ?? ""), state: r.state as YoloState, reason: String(r.reason ?? ""), endedAt: String(r.endedAt ?? "") };
      today[entry.state] = (today[entry.state] ?? 0) + 1;
      recent.push(entry);
    } catch {
      // Being written, or not a result.
    }
  }
  // By when each ended, which a file's time only nears.
  recent.sort((a, b) => b.endedAt.localeCompare(a.endedAt));
  recent.splice(BACKGROUND_RECENT);
  const running = Array.isArray(state.running) ? state.running : [];
  return {
    mode: runner.mode === "test" ? "test" : "create-accounts",
    startedAt: runner.startedAt,
    paused: typeof state.paused === "string" ? state.paused : null,
    draining: state.draining === true,
    running: running.flatMap((r: { site?: unknown; profile?: unknown; startedAt?: unknown }) => (typeof r?.site === "string" ? [{ site: r.site, profile: String(r.profile ?? ""), startedAt: String(r.startedAt ?? "") }] : [])),
    queued: typeof state.queued === "number" ? state.queued : 0,
    waiting: typeof state.waiting === "string" ? state.waiting : "",
    recent,
    today,
    updatedAt: typeof state.updatedAt === "string" ? state.updatedAt : runner.startedAt,
  };
}
