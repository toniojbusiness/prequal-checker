import type { UpdateView } from "../shared/types";

/**
 * Updates (docs/deployment.md, "Publishing a release"): the app checks its environment's update
 * feed, `<downloadsUrl>/releases/latest.yml` (`latest-mac.yml` on a Mac), which the release
 * script uploads to the stack's CloudFront distribution. It asks with no credentials of any kind;
 * electron-updater checks each download against the SHA-512 in the feed.
 *
 * - **install** (Windows, installed with the installer): downloads the update in the background
 *   and offers "Restart to update", never while a run goes on; quitting installs it too.
 * - **notify** (macOS, whose unsigned apps can't update themselves, and the Windows zip): says a
 *   new version is available, with a link to its download.
 * - **off**: command-line, --isolated and spool runs, test runs, a build run from the checkout,
 *   and `PQ_UPDATES=0` or `--no-updates`.
 *
 * A check that fails (offline, the feed unreachable) is logged and tried again at the next one.
 */

export type UpdateMode = { mode: "install" | "notify"; feedUrl: string } | { mode: "off"; reason: string };

export interface UpdateSettings {
  /** app.isPackaged: an installed build, not `npm start`. */
  packaged: boolean;
  platform: NodeJS.Platform;
  argv: readonly string[];
  env: Readonly<Record<string, string | undefined>>;
  /** A command-line run, or one in the background (--isolated, spool, a script's launch): see background.ts. */
  scripted: boolean;
  /** The build's environment's downloads (config/backend.json), if it has any. */
  downloadsUrl: string | undefined;
  /** Windows: installed by the installer, with its update config, which a download needs (rather than the zip's copy). */
  installed: boolean;
}

/** How this launch takes updates, or why it takes none. */
export function updateMode(settings: UpdateSettings): UpdateMode {
  const off = (reason: string): UpdateMode => ({ mode: "off", reason });
  const { env, argv } = settings;
  if (env.PQ_UPDATES === "0" || argv.includes("--no-updates")) return off("turned off (PQ_UPDATES=0 or --no-updates)");
  if (settings.scripted) return off("a command-line, --isolated or spool run never updates");
  if (argv.includes("--test-mode")) return off("a --test-mode run doesn't update");
  if (!settings.packaged && env.PQ_UPDATES !== "1") return off("not an installed build (PQ_UPDATES=1 checks anyway)");
  if (!settings.downloadsUrl) return off("this build's environment has no downloads yet (config/backend.json)");
  const feedUrl = `${settings.downloadsUrl}/releases`;
  if (settings.platform === "win32") return { mode: settings.installed ? "install" : "notify", feedUrl };
  if (settings.platform === "darwin") return { mode: "notify", feedUrl };
  return off(`there are no updates for ${settings.platform}`);
}

/** What the feed says of a version: electron-updater's UpdateInfo, the part read here. */
export interface FeedInfo {
  version: string;
  files: readonly { url: string }[];
}

/** The part of electron-updater's AppUpdater used here: NsisUpdater on Windows, MacUpdater on a Mac. */
export interface Updater {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  on(event: "update-available" | "update-downloaded", listener: (info: FeedInfo) => void): unknown;
  on(event: "update-not-available", listener: () => void): unknown;
  on(event: "error", listener: (err: Error) => void): unknown;
  /** With autoDownload, the download's promise too: its failure is also an error event. */
  checkForUpdates(): Promise<{ downloadPromise?: Promise<unknown> | null } | null>;
  quitAndInstall(isSilent: boolean, isForceRunAfter: boolean): void;
}

export interface UpdatesOptions {
  mode: "install" | "notify";
  feedUrl: string;
  updater: Updater;
  /** Whether a run goes on, which a restart would cut short. */
  busy: () => boolean;
  /** The view changed: the sidebar is sent it. */
  changed: (view: UpdateView) => void;
  log: (line: string) => void;
  platform?: NodeJS.Platform;
  /** The first check, this long after the start. */
  firstCheckMs?: number;
  /** Then a check this often. */
  everyMs?: number;
}

/** The first check waits for the app to settle; the next come every four hours. */
const FIRST_CHECK_MS = 10_000;
const EVERY_MS = 4 * 60 * 60 * 1000;
/** How often a ready update looks whether a run started or ended, which enables its restart. */
const BUSY_POLL_MS = 2000;

/** The file of `info` a person downloads by hand: the Mac's disk image, or the Windows installer. */
export function downloadOf(info: FeedInfo, feedUrl: string, platform: NodeJS.Platform): string | null {
  const extensions = platform === "darwin" ? [".dmg", ".zip"] : [".exe"];
  for (const extension of extensions) {
    const file = info.files.find((f) => f.url.toLowerCase().endsWith(extension));
    if (!file) continue;
    // Only ever a file of the feed's own folder (config.ts has checked it is HTTPS).
    const url = new URL(file.url, `${feedUrl}/`);
    if (url.href.startsWith(`${feedUrl}/`)) return url.href;
  }
  return null;
}

/** The app's updates: when to check, what the sidebar shows, and the restart that installs one. */
export class Updates {
  private view: UpdateView = { state: "none" };
  private timers: NodeJS.Timeout[] = [];
  private wasBusy = false;
  private readonly platform: NodeJS.Platform;

  constructor(private readonly options: UpdatesOptions) {
    this.platform = options.platform ?? process.platform;
    const { updater, mode, log } = options;
    updater.autoDownload = mode === "install";
    updater.autoInstallOnAppQuit = mode === "install";
    updater.on("update-available", (info) => {
      log(`Update ${info.version} is available`);
      if (mode === "install") return this.show({ state: "downloading", version: info.version });
      const url = downloadOf(info, options.feedUrl, this.platform);
      this.show(url ? { state: "available", version: info.version, url } : { state: "none" });
    });
    updater.on("update-not-available", () => {
      if (this.view.state !== "ready") this.show({ state: "none" });
    });
    updater.on("update-downloaded", (info) => {
      log(`Update ${info.version} is downloaded and checked`);
      this.show({ state: "ready", version: info.version, busy: options.busy() });
    });
    // Offline, or the feed or a download failing: the updater logs it, and the next check tries again.
    updater.on("error", () => {
      if (this.view.state === "downloading") this.show({ state: "none" });
    });
  }

  /** Checks now and then from here on. */
  start(): void {
    const first = setTimeout(() => void this.check(), this.options.firstCheckMs ?? FIRST_CHECK_MS);
    const every = setInterval(() => void this.check(), this.options.everyMs ?? EVERY_MS);
    // While an update is ready, its restart follows whether a run goes on.
    const busy = setInterval(() => {
      if (this.view.state !== "ready" || this.options.busy() === this.wasBusy) return;
      this.show({ ...this.view, busy: this.options.busy() });
    }, BUSY_POLL_MS);
    for (const timer of [first, every, busy]) timer.unref();
    this.timers.push(first, every, busy);
  }

  stop(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers = [];
  }

  /** Asks the feed whether there is a newer version; never throws. One downloaded waits for its restart. */
  async check(): Promise<void> {
    if (this.view.state === "ready" || this.view.state === "downloading") return;
    try {
      const result = await this.options.updater.checkForUpdates();
      // A download that fails (offline, or its checksum) is an error event too: not an unhandled rejection.
      result?.downloadPromise?.catch(() => undefined);
    } catch {
      // The error event logged it.
    }
  }

  current(): UpdateView {
    return this.view.state === "ready" ? { ...this.view, busy: this.options.busy() } : this.view;
  }

  /** Restarts into the downloaded update, unless a run goes on (it would be cut short). */
  install(): boolean {
    if (this.view.state !== "ready" || this.options.busy()) return false;
    this.options.log(`Restarting to install update ${this.view.version}`);
    this.options.updater.quitAndInstall(true, true);
    return true;
  }

  private show(view: UpdateView): void {
    this.view = view;
    this.wasBusy = view.state === "ready" && view.busy;
    this.options.changed(view);
  }
}
