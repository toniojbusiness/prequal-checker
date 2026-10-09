import { app, nativeTheme, type BrowserWindow } from "electron";
import { existsSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { Theme } from "../shared/types";

const THEMES: Theme[] = ["system", "light", "dark"];

/** The window's background before the page paints: styles.css's --bg in each theme. */
const BACKGROUNDS = { light: "#f6f7f9", dark: "#15171b" };

function themePath(): string {
  return path.join(app.getPath("userData"), "theme.json");
}

export function isTheme(theme: unknown): theme is Theme {
  return THEMES.includes(theme as Theme);
}

/**
 * Applies the saved theme. Electron's nativeTheme.themeSource is what the sidebar's
 * prefers-color-scheme follows, so "system" switches live with the OS, and the native
 * controls and window chrome match.
 */
export function loadTheme(): void {
  let theme: unknown = "system";
  try {
    if (existsSync(themePath())) theme = JSON.parse(readFileSync(themePath(), "utf8")).theme;
  } catch (err) {
    console.warn("Couldn't read the saved theme:", err);
  }
  nativeTheme.themeSource = isTheme(theme) ? theme : "system";
}

export async function saveTheme(theme: Theme): Promise<void> {
  nativeTheme.themeSource = theme;
  await writeFile(themePath(), JSON.stringify({ theme }));
}

export function windowBackground(): string {
  return nativeTheme.shouldUseDarkColors ? BACKGROUNDS.dark : BACKGROUNDS.light;
}

/** Keeps the window's background on the theme's as it changes. */
export function followTheme(window: BrowserWindow): void {
  const update = () => window.setBackgroundColor(windowBackground());
  nativeTheme.on("updated", update);
  window.on("closed", () => nativeTheme.off("updated", update));
}
