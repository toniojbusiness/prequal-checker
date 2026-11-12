// Launching the app so it can never be seen: scripts/hidden-launch.mjs for agents, and the e2e
// suites' launches (test/appDriver.ts, test/background.e2e.ts). The app is started in the
// background (src/main/background.ts) with a mock keychain, and while it runs a watcher looks at
// the screen ten times a second: a window of the app's that a person could see, or the app in
// front, and the app's whole process tree is killed at once. Plain TypeScript Node runs as it is
// (types only, no enums), so the launcher needs no build of its own.
import { execFile, spawn } from "node:child_process";

/** A window on screen, as macOS's window server lists it (CGWindowListCopyWindowInfo). */
export interface ScreenWindow {
  pid: number;
  owner: string;
  name: string;
  alpha: number;
  layer: number;
  onscreen: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One look at the screen: its windows, front to back, and the app in front (its pid). */
export interface ScreenLook {
  windows: ScreenWindow[];
  front: number | null;
}

/** A process and its parent, as `ps -axo pid=,ppid=` lists them. */
export interface ProcessRow {
  pid: number;
  ppid: number;
}

/** The rows of `ps -axo pid=,ppid=`. */
export function parsePs(text: string): ProcessRow[] {
  return text.split("\n").flatMap((line) => {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    return pid !== undefined && ppid !== undefined && Number.isInteger(pid) && Number.isInteger(ppid) ? [{ pid, ppid }] : [];
  });
}

/** `root` and every process under it. */
export function processTree(root: number, rows: readonly ProcessRow[]): Set<number> {
  const tree = new Set([root]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const { pid, ppid } of rows) {
      if (tree.has(ppid) && !tree.has(pid)) {
        tree.add(pid);
        grew = true;
      }
    }
  }
  return tree;
}

/**
 * The windows of `tree` that a person could see: on screen, not fully transparent, at the normal
 * window layer (not the menu bar's or the Dock's) and bigger than a point.
 */
export function seenWindows(look: ScreenLook, tree: ReadonlySet<number>): ScreenWindow[] {
  return look.windows.filter((w) => tree.has(w.pid) && w.onscreen && w.alpha > 0 && w.layer === 0 && w.width > 1 && w.height > 1);
}

/** What of `tree` showed itself in `look`, said for a person, or null where nothing did. */
export function shownItself(look: ScreenLook, tree: ReadonlySet<number>): string | null {
  const said = seenWindows(look, tree).map((w) => `a window of ${w.owner} (pid ${w.pid})${w.name ? ` "${w.name}"` : ""} at ${w.x},${w.y} ${w.width}x${w.height}, opacity ${w.alpha}`);
  if (look.front !== null && tree.has(look.front)) said.push(`the app (pid ${look.front}) came in front`);
  return said.length ? said.join("; ") : null;
}

/** The app's environment for a hidden launch: in the background whatever the caller's says (src/main/background.ts). */
export function hiddenEnv(env: Readonly<Record<string, string | undefined>>): Record<string, string | undefined> {
  return { ...env, PQ_BACKGROUND: "1" };
}

/** The app's arguments for a hidden launch: the app's folder, a mock keychain (no keychain dialog can ask), then the caller's. */
export function hiddenArgs(app: string, args: readonly string[]): string[] {
  return [app, "--use-mock-keychain", ...args.filter((arg) => arg !== "--use-mock-keychain")];
}

/**
 * Looks at the screen every `everyMs`, in one osascript (JavaScript for Automation) process that
 * asks the window server and NSWorkspace, and runs a run loop between looks so the app in front
 * stays current. `ready` resolves at its first look.
 */
export function watchScreen(onLook: (look: ScreenLook) => void, everyMs = 100): { ready: Promise<void>; stop(): void } {
  const script = `
ObjC.import("CoreGraphics"); ObjC.import("AppKit");
const out = $.NSFileHandle.fileHandleWithStandardOutput;
for (;;) {
  const list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly | $.kCGWindowListExcludeDesktopElements, $.kCGNullWindowID))) || [];
  const front = $.NSWorkspace.sharedWorkspace.frontmostApplication;
  const look = {
    front: front.isNil() ? null : front.processIdentifier,
    windows: list.map((w) => ({ pid: w.kCGWindowOwnerPID, owner: w.kCGWindowOwnerName || "", name: w.kCGWindowName || "", alpha: w.kCGWindowAlpha, layer: w.kCGWindowLayer, onscreen: !!w.kCGWindowIsOnscreen, x: w.kCGWindowBounds.X, y: w.kCGWindowBounds.Y, width: w.kCGWindowBounds.Width, height: w.kCGWindowBounds.Height })),
  };
  out.writeData($(JSON.stringify(look) + "\\n").dataUsingEncoding($.NSUTF8StringEncoding));
  $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(${everyMs / 1000}));
}`;
  const child = spawn("osascript", ["-l", "JavaScript", "-e", script], { stdio: ["ignore", "pipe", "pipe"] });
  let buffer = "";
  let looked: () => void = () => {};
  let failed: (err: Error) => void = () => {};
  let errors = "";
  const ready = new Promise<void>((resolve, reject) => ((looked = resolve), (failed = reject)));
  child.stdout!.setEncoding("utf8");
  child.stdout!.on("data", (chunk: string) => {
    buffer += chunk;
    for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
      const line = buffer.slice(0, at);
      buffer = buffer.slice(at + 1);
      if (!line) continue;
      onLook(JSON.parse(line) as ScreenLook);
      looked();
    }
  });
  child.stderr!.on("data", (chunk) => (errors += chunk));
  let stopped = false;
  child.on("exit", (code) => {
    if (!stopped) failed(new Error(`The screen watcher (osascript) ended with ${code}: ${errors.trim()}`));
  });
  return {
    ready,
    stop: () => {
      stopped = true;
      child.kill("SIGKILL");
    },
  };
}

/** Every process in the tree under `root`, now. */
export function treeNow(root: number): Promise<Set<number>> {
  return new Promise((resolve) => execFile("ps", ["-axo", "pid=,ppid="], (err, stdout) => resolve(err ? new Set([root]) : processTree(root, parsePs(stdout)))));
}

/** Kills `root`'s process group and every process under it, at once. */
export function killTree(root: number, tree: Iterable<number> = [root]): void {
  try {
    process.kill(-root, "SIGKILL");
  } catch {}
  for (const pid of tree) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {}
  }
}

/**
 * Guards an app about to be launched: once its process (started `detached`, so it leads its own
 * process group) is given to `watch`, each look at the screen that finds a window of its tree a
 * person could see, or the app in front, kills the whole tree at once and calls `shown` with what
 * appeared. Start it, wait for `ready` (its first look), then start the app, so even the app's
 * first window is seen. Off macOS there is no window server to ask: `ready` resolves and nothing is
 * watched. Call `stop` once the app has exited.
 */
export function guardLaunch(shown: (what: string) => void, everyMs = 100): { ready: Promise<void>; watch(pid: number): void; stop(): void } {
  if (process.platform !== "darwin") return { ready: Promise.resolve(), watch: () => {}, stop: () => {} };
  let root: number | null = null;
  let tree = new Set<number>();
  let fired = false;
  let checking = false;
  const watcher = watchScreen((look) => {
    if (fired || root === null) return;
    const app = root;
    // The tree as last known, at once; a fresh one for the next look.
    const what = shownItself(look, tree);
    if (what) {
      fired = true;
      killTree(app, tree);
      watcher.stop();
      shown(what);
      return;
    }
    if (checking) return;
    checking = true;
    void treeNow(app).then((now) => {
      tree = now;
      checking = false;
    });
  }, everyMs);
  return {
    ready: watcher.ready,
    watch: (pid) => {
      root = pid;
      tree = new Set([pid]);
    },
    stop: () => watcher.stop(),
  };
}
