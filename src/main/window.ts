import { app, screen, type BrowserWindow, type Rectangle } from "electron";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { writeAtomic } from "./files";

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
