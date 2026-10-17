import { app, type BrowserWindow } from "electron";

/**
 * The flags of a launch by a script rather than by the user: command-line runs, and the app opened
 * for a script to drive (--isolated, --remote-debugging-port). See inBackground.
 */
const SCRIPTED = ["--yolo", "--yolo-spool", "--test-run", "--test-yolo", "--isolated", "--health-check", "--list-sites", "--snapshot", "--count-emails", "--explore", "--dump-site", "--skip-site", "--unskip-site", "--export-ledger", "--remote-debugging-port"];

/**
 * Whether this launch runs in the background: never in front, never focused, no Dock icon and none
 * in the Cmd-Tab switcher, so the user can go on working while scripts launch the app many times an
 * hour. A launch with any SCRIPTED flag does, and any launch with PQ_BACKGROUND=1 (the e2e tests'
 * own); PQ_BACKGROUND=0 opens it as usual. The user's own launch, with none of these, is as usual.
 */
export function inBackground(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): boolean {
  if (env.PQ_BACKGROUND === "1") return true;
  if (env.PQ_BACKGROUND === "0") return false;
  return argv.some((arg) => SCRIPTED.some((flag) => arg === flag || arg.startsWith(`${flag}=`)));
}

/** This launch's: see inBackground. */
export const background = inBackground(process.argv, process.env);

/**
 * Whether this is the user's own launch, which runs one copy of the app at a time (main.ts's
 * single-instance lock): none of the SCRIPTED flags, and no PQ_BACKGROUND either way, as
 * PQ_BACKGROUND=0 brings a script's launch to the front but leaves it a script's. Scripts run many
 * copies at once, each in the background or in a folder of its own.
 */
export function userLaunch(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): boolean {
  if (env.PQ_BACKGROUND !== undefined) return false;
  return !argv.some((arg) => SCRIPTED.some((flag) => arg === flag || arg.startsWith(`${flag}=`)));
}

/**
 * Keeps the app out of the way from its start: on macOS an accessory app, which never activates
 * and has no Dock icon or Cmd-Tab entry. Called before ready.
 */
export function keepInBackground(platform = process.platform): void {
  if (platform !== "darwin") return;
  app.setActivationPolicy("accessory");
  void app.whenReady().then(() => app.dock?.hide());
}

/**
 * Shows `window` for a background launch: on screen to the window server, so the pages in its views
 * paint and run their animation frames, and capturePage works (a window never shown leaves a
 * WebContentsView in it unpainted), but fully transparent, click-through, shown without being
 * focused, and out of Mission Control on macOS and the taskbar on Windows.
 */
export function showInBackground(window: BrowserWindow, platform = process.platform): void {
  window.setOpacity(0);
  window.setIgnoreMouseEvents(true);
  if (platform === "darwin") window.setHiddenInMissionControl(true);
  else window.setSkipTaskbar(true);
  window.showInactive();
}

/**
 * The Chromium switches every launch needs, set before ready. On Windows, Chromium's occlusion
 * tracking treats a window other windows cover as hidden and can stop painting it, and with it
 * its pages' animation frames and capturePage, whatever backgroundThrottling says: a run in the
 * site panel would stall while the user works in front of it, and a background launch's
 * transparent window, under everything, would not paint at all.
 */
export function chromiumSwitches(platform = process.platform): Array<[name: string, value: string]> {
  return platform === "win32" ? [["disable-features", "CalculateNativeWinOcclusion"]] : [];
}
