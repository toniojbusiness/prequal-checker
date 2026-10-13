import { processAlive } from "./isolated";

/**
 * How this process tells that the process that started it (`ppid`) has exited, or null where it
 * isn't watched (startup.ts). On macOS its ppid changes once that process is gone, to launchd's 1;
 * an app launchd started itself is not watched. Windows keeps a process's ppid when its parent
 * exits, so there it is whether that process still runs; the packaged app, opened from Explorer,
 * is not watched.
 */
export function parentWatch(
  platform: NodeJS.Platform,
  ppid: number,
  packaged: boolean,
  currentPpid = () => process.ppid,
  alive = processAlive,
): (() => boolean) | null {
  if (platform === "win32") return packaged ? null : () => !alive(ppid);
  if (ppid === 1) return null;
  return () => currentPpid() !== ppid;
}
