import { app, screen, type BrowserWindow, type Rectangle } from "electron";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeAtomic } from "./files";
import { blockedNavigation } from "./siteReplies";

/**
 * Whether `url` is the window's own page, `page` (a file: URL): the same file, whatever its query
 * or fragment, and however the two spell it (percent-encoding, and on Windows a path's case).
 */
export function onPage(url: string, page: string, platform: NodeJS.Platform = process.platform): boolean {
  const file = (address: string): string | null => {
    try {
      const u = new URL(address);
      if (u.protocol !== "file:") return null;
      const at = fileURLToPath(u, { windows: platform === "win32" });
      return platform === "win32" ? at.toLowerCase() : at;
    } catch {
      return null;
    }
  };
  const own = file(page);
  return own !== null && file(url) === own;
}

/**
 * Keeps the sidebar's window on its own page, `page`: the preload hands any page loaded in it
 * `window.api`, which answers the profile and its SSN and passwords, so no other page may load
 * there. A link, a script setting its location, or a file dropped on the window (which Chromium
 * opens in it) is refused, and so are a new window, a <webview> and any permission a page asks
 * for, none of which the sidebar uses. Its own page loaded again (a reload) is let through.
 */
export function keepOnPage(window: BrowserWindow, page: string): void {
  const contents = window.webContents;
  const guard = (event: { preventDefault(): void }, url: string) => {
    if (onPage(url, page)) return;
    event.preventDefault();
    console.warn(`The window: ${blockedNavigation(url)}`);
  };
  contents.on("will-navigate", guard);
  contents.on("will-redirect", guard);
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-attach-webview", (event) => event.preventDefault());
  contents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
}

/** The window's size and place when it was last closed, kept across restarts. */
interface SavedBounds {
  bounds: Rectangle;
  maximized: boolean;
}

function boundsPath(): string {
  return path.join(app.getPath("userData"), "window.json");
}

/**
 * The saved bounds, if any are still on a display now attached (a screen unplugged since would
 * open the window out of sight), else undefined for the default size and place.
 */
export function savedBounds(): SavedBounds | undefined {
  try {
    if (!existsSync(boundsPath())) return undefined;
    const saved = JSON.parse(readFileSync(boundsPath(), "utf8")) as SavedBounds;
    const { x, y, width, height } = saved.bounds ?? {};
    if (![x, y, width, height].every(Number.isFinite)) return undefined;
    const { workArea } = screen.getDisplayMatching(saved.bounds);
    const overlaps = x < workArea.x + workArea.width && x + width > workArea.x && y < workArea.y + workArea.height && y + height > workArea.y;
    return overlaps ? { bounds: saved.bounds, maximized: !!saved.maximized } : undefined;
  } catch (err) {
    console.warn("Couldn't read the saved window size:", err);
    return undefined;
  }
}

/** Saves the window's bounds as it closes: its normal ones, even when maximized or full screen. */
export function rememberBounds(window: BrowserWindow): void {
  window.on("close", () => {
    try {
      const saved: SavedBounds = { bounds: window.getNormalBounds(), maximized: window.isMaximized() };
      writeAtomic(boundsPath(), JSON.stringify(saved), 0o644);
    } catch (err) {
      console.warn("Couldn't save the window size:", err);
    }
  });
}
