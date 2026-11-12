import { app, dialog, Notification, shell, type BrowserWindow } from "electron";

/**
 * The flags of a launch by a script rather than by the user: command-line runs, and the app opened
 * for a script to drive (--isolated, --remote-debugging-port). See inBackground.
 */
const SCRIPTED = ["--yolo", "--yolo-spool", "--test-run", "--test-yolo", "--isolated", "--health-check", "--list-sites", "--snapshot", "--count-emails", "--explore", "--dump-site", "--skip-site", "--unskip-site", "--export-ledger", "--remote-debugging-port"];

/**
 * Whether this launch runs in the background: never in front, never focused, no Dock icon and none
 * in the Cmd-Tab switcher, so the user can go on working while scripts launch the app many times an
 * hour. A launch with any SCRIPTED flag does, and any launch with PQ_BACKGROUND=1 (the e2e tests'
 * and scripts/hidden-launch.mjs's). The user's own launch, with none of these, is as usual.
 *
 * PQ_BACKGROUND=0 opens a script's launch as the user's, in front, on Windows only: the installer
 * check on GitHub's Windows runner (test/windows/installer.ps1) needs a customer's launch it can
 * reach over a debugging port. On a Mac, where people work while agents launch the app, nothing
 * brings a script's launch in front: agents set PQ_BACKGROUND=0 there for screenshots, and their
 * windows came in front of the user's work.
 */
export function inBackground(argv: readonly string[], env: Readonly<Record<string, string | undefined>>, platform: NodeJS.Platform = process.platform): boolean {
  if (env.PQ_BACKGROUND === "1") return true;
  if (env.PQ_BACKGROUND === "0" && platform !== "darwin") return false;
  return argv.some((arg) => SCRIPTED.some((flag) => arg === flag || arg.startsWith(`${flag}=`)));
}

/** This launch's: see inBackground. */
export const background = inBackground(process.argv, process.env);

/**
 * Whether this is the user's own launch, which runs one copy of the app at a time (main.ts's
 * single-instance lock): none of the SCRIPTED flags, and no PQ_BACKGROUND either way, as
 * PQ_BACKGROUND=0 (on Windows) brings a script's launch to the front but leaves it a script's.
 * Scripts run many copies at once, each in the background or in a folder of its own.
 */
export function userLaunch(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): boolean {
  if (env.PQ_BACKGROUND !== undefined) return false;
  return !argv.some((arg) => SCRIPTED.some((flag) => arg === flag || arg.startsWith(`${flag}=`)));
}

/** The parts of Electron that holdInBackground holds back: the app's own, given so tests can give stand-ins. */
export interface BackgroundParts {
  app: {
    setActivationPolicy(policy: "regular" | "accessory" | "prohibited"): void;
    focus(options?: { steal: boolean }): void;
    show(): void;
    hide(): void;
    whenReady(): Promise<unknown>;
    on(event: string, listener: (...args: any[]) => void): unknown;
    dock?: { show(): Promise<void>; hide(): void; bounce(type?: "critical" | "informational"): number };
  };
  shell: { openExternal(url: string, options?: unknown): Promise<void>; openPath(path: string): Promise<string>; showItemInFolder(path: string): void };
  dialog: Record<"showOpenDialog" | "showOpenDialogSync" | "showSaveDialog" | "showSaveDialogSync" | "showMessageBox" | "showMessageBoxSync" | "showErrorBox" | "showCertificateTrustDialog", (...args: any[]) => unknown>;
  /** Notification.prototype: every notification's show. */
  notification: { show(): void };
}

/** A window's methods that holdWindow holds back: those that would show it, raise it or focus it. */
export interface HeldWindow {
  show(): void;
  showInactive(): void;
  focus(): void;
  moveTop(): void;
  focusOnWebView(): void;
  restore(): void;
  setOpacity(opacity: number): void;
  setIgnoreMouseEvents(ignore: boolean, options?: unknown): void;
  setFocusable(focusable: boolean): void;
  setAlwaysOnTop(flag: boolean, ...rest: any[]): void;
  setFullScreen(flag: boolean): void;
  setSimpleFullScreen(flag: boolean): void;
  setKiosk(flag: boolean): void;
  flashFrame(flag: boolean): void;
  setHiddenInMissionControl(hidden: boolean): void;
  setSkipTaskbar(skip: boolean): void;
  isVisible(): boolean;
  getOpacity(): number;
}

/** Says what the background guard held back, on stderr, where a script reads the app's output. */
const warn = (line: string) => console.warn(`BACKGROUND ${line}`);

const held = new WeakSet<object>();

/**
 * Holds `window` in the background for good: shown, it is only ever shown as showInBackground
 * shows it (transparent, click-through, unfocused, out of Mission Control and the taskbar), and
 * whatever would raise it, focus it, make it seen or fill the screen does nothing but say so. Every
 * window of a background launch is held as it is made (holdInBackground), so no code path, today's
 * or a later one, can bring one in front.
 */
export function holdWindow(window: HeldWindow, platform = process.platform, log = warn): void {
  if (held.has(window)) return;
  held.add(window);
  const setOpacity = window.setOpacity.bind(window);
  const setIgnoreMouseEvents = window.setIgnoreMouseEvents.bind(window);
  const showInactive = window.showInactive.bind(window);
  const setFocusable = window.setFocusable.bind(window);
  const unseen = () => {
    setOpacity(0);
    setIgnoreMouseEvents(true);
    if (platform === "darwin") window.setHiddenInMissionControl(true);
    else window.setSkipTaskbar(true);
    showInactive();
  };
  const refuse = (what: string) => () => log(`kept a window from ${what}`);
  /** `set(flag)`, where only false is let through. */
  const onlyOff = (set: (flag: boolean, ...rest: any[]) => void, what: string) => {
    const original = set.bind(window);
    return (flag: boolean, ...rest: any[]) => (flag ? log(`kept a window from ${what}`) : original(false, ...rest));
  };
  window.show = unseen;
  window.showInactive = unseen;
  window.setOpacity = (opacity) => {
    if (opacity !== 0) log(`kept a window at opacity 0, not ${opacity}`);
    setOpacity(0);
  };
  window.setIgnoreMouseEvents = (ignore) => {
    if (!ignore) log("kept a window click-through");
    setIgnoreMouseEvents(true);
  };
  window.focus = refuse("taking focus");
  window.focusOnWebView = refuse("taking focus");
  window.moveTop = refuse("coming in front");
  window.restore = refuse("being restored in front");
  window.setFocusable = (focusable) => (focusable ? log("kept a window from becoming focusable") : setFocusable(false));
  window.setAlwaysOnTop = onlyOff(window.setAlwaysOnTop, "staying on top");
  window.setFullScreen = onlyOff(window.setFullScreen, "going full screen");
  window.setSimpleFullScreen = onlyOff(window.setSimpleFullScreen, "going full screen");
  window.setKiosk = onlyOff(window.setKiosk, "going full screen");
  window.flashFrame = onlyOff(window.flashFrame, "flashing");
}

/**
 * Holds a background launch back from everything that would come in front of the user, in one
 * place: its windows (holdWindow, each as it is made; one already showing as made is made
 * transparent at once), a page's focus (on macOS WebContents.focus focuses its window, which
 * activates the app), the app's focus and activation, the Dock, notifications, native dialogs
 * (answered as if cancelled) and the system browser (the URL is printed instead). An app that comes
 * in front anyway hides at once, handing the front back. Each says on stderr what it held back.
 */
export function holdInBackground(parts: BackgroundParts, platform = process.platform, log = warn): void {
  const { app: electronApp, shell: electronShell, dialog: electronDialog, notification } = parts;
  if (held.has(electronApp)) return;
  held.add(electronApp);
  electronApp.on("browser-window-created", (_event: unknown, window: HeldWindow) => {
    const showing = window.isVisible() && window.getOpacity() > 0;
    holdWindow(window, platform, log);
    if (showing) {
      log("made a window that showed as it was made transparent");
      window.show();
    }
  });
  electronApp.on("web-contents-created", (_event: unknown, contents: { focus(): void }) => {
    contents.focus = () => log("kept a page from taking focus");
  });
  if (platform === "darwin") {
    electronApp.on("did-become-active", () => {
      log("came in front: hid at once, handing the front back");
      electronApp.hide();
    });
  }
  const setActivationPolicy = electronApp.setActivationPolicy.bind(electronApp);
  electronApp.setActivationPolicy = (policy) => (policy === "accessory" ? setActivationPolicy(policy) : log(`kept the app an accessory app, not ${policy}`));
  electronApp.focus = () => log("kept the app from taking focus");
  electronApp.show = () => log("kept the app from coming in front");
  if (electronApp.dock) {
    electronApp.dock.show = async () => log("kept the Dock icon hidden");
    electronApp.dock.bounce = () => {
      log("kept the Dock icon from bouncing");
      return 0;
    };
  }
  notification.show = () => log("kept a notification from showing");
  electronShell.openExternal = async (url) => log(`kept the system browser from opening ${url}`);
  electronShell.openPath = async (path) => {
    log(`kept ${path} from opening`);
    return "";
  };
  electronShell.showItemInFolder = (path) => log(`kept ${path} from being shown in its folder`);
  const dialogTitle = (args: unknown[]) => {
    const options = args.find((arg): arg is { title?: string; message?: string } => typeof arg === "object" && arg !== null && ("title" in arg || "message" in arg));
    return options?.title ?? options?.message ?? "";
  };
  /** The options of a dialog call, given with or without its window first. */
  const optionsOf = (args: unknown[]) => (args.length > 1 ? args[1] : args[0]) as { cancelId?: number } | undefined;
  const refused = <T>(answer: (args: unknown[]) => T) => (...args: unknown[]) => {
    log(`answered a dialog as cancelled: ${dialogTitle(args)}`);
    return answer(args);
  };
  Object.assign(electronDialog, {
    showOpenDialog: refused(async () => ({ canceled: true, filePaths: [] })),
    showOpenDialogSync: refused(() => undefined),
    showSaveDialog: refused(async () => ({ canceled: true, filePath: "" })),
    showSaveDialogSync: refused(() => ""),
    showMessageBox: refused(async (args) => ({ response: optionsOf(args)?.cancelId ?? 0, checkboxChecked: false })),
    showMessageBoxSync: refused((args) => optionsOf(args)?.cancelId ?? 0),
    showErrorBox: (title: string, content: string) => log(`kept an error box from showing: ${title}: ${content}`),
    showCertificateTrustDialog: refused(async () => undefined),
  });
}

/**
 * Keeps the app out of the way from its start: on macOS an accessory app, which never activates
 * and has no Dock icon or Cmd-Tab entry, and on every platform held back from anything that would
 * come in front (holdInBackground). Called before ready, before any window is made.
 */
export function keepInBackground(platform = process.platform, parts: BackgroundParts = { app, shell, dialog, notification: Notification.prototype }): void {
  if (platform === "darwin") {
    parts.app.setActivationPolicy("accessory");
    void parts.app.whenReady().then(() => parts.app.dock?.hide());
  }
  holdInBackground(parts, platform);
}

/**
 * Shows `window` for a background launch: on screen to the window server, so the pages in its views
 * paint and run their animation frames, and capturePage works (a window never shown leaves a
 * WebContentsView in it unpainted), but fully transparent, click-through, shown without being
 * focused, and out of Mission Control on macOS and the taskbar on Windows. The window is held so
 * (holdWindow) for as long as it lives.
 */
export function showInBackground(window: HeldWindow | BrowserWindow, platform = process.platform): void {
  holdWindow(window, platform);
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
