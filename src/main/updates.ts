import { msg } from "../shared/i18n";
import type { UpdateView } from "../shared/types";

/**
 * Updates (docs/deployment.md, "Publishing a release"): the app checks its environment's update
 * feed, `<downloadsUrl>/releases/latest.yml` (`latest-mac.yml` on a Mac), which the release
 * script uploads to the stack's CloudFront distribution. It asks with no credentials of any kind;
 * each download is checked against the SHA-512 in the feed.
 *
 * - **install** (Windows, installed with the installer; a Mac's copy that can replace itself):
 *   downloads the update in the background and offers "Restart to update", never while a run goes
 *   on; quitting installs it too. Windows' is electron-updater's; a Mac's, whose unsigned app
 *   Squirrel.Mac won't update, is the app's own (macUpdates.ts), which also checks the release's
 *   signature of the download (updateSignature.ts) and swaps the new copy in for the old.
 * - **notify** (the Windows zip; a Mac's copy that can't replace itself, as it runs from the disk
 *   image, a copy macOS moved, or a folder this account can't change; or one whose download didn't
 *   check out): says a new version is available, with a link to its download, and on a Mac why it
 *   doesn't install itself.
 * - **off**: command-line, --isolated and spool runs, test runs, a build run from the checkout,
 *   and `PQ_UPDATES=0` or `--no-updates`.
 *
 * A check that fails (offline, the feed unreachable) is logged and tried again at the next one. A
 * Mac's download that fails a check (UpdateRefused) is never installed: the launch goes on in
 * notify mode, saying why.
 *
 * Where the backend no longer serves this version (src/main/api/updateGate.ts), the Update
 * required screen's **Update now** asks for the update at once (`installNow`): in install mode it
 * downloads it and restarts into it as soon as no run goes on.
 */

/** How a launch takes updates: notify's `reason` says why it doesn't install them, where it says. */
export type UpdateMode = { mode: "install" | "notify"; feedUrl: string; reason?: string } | { mode: "off"; reason: string };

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
  /** macOS: why this copy can't replace itself with an update (macUpdates.ts' swapBlocker), or null where it can. */
  swapBlocked?: string | null;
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
  if (settings.platform === "darwin") return settings.swapBlocked ? { mode: "notify", feedUrl, reason: settings.swapBlocked } : { mode: "install", feedUrl };
  return off(`there are no updates for ${settings.platform}`);
}

/** What the feed says of a version: electron-updater's UpdateInfo, the part read here. */
export interface FeedInfo {
  version: string;
  files: readonly { url: string; sha512?: string; size?: number }[];
}

/**
 * Why a downloaded update isn't installed: it doesn't check out (its SHA-512, its signature, the
 * app in it), in a few words, "its signature doesn't verify". An updater's error event: the launch
 * offers the download instead.
 */
export class UpdateRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UpdateRefused";
  }
}

/** The part of electron-updater's AppUpdater used here: NsisUpdater on Windows; on a Mac, MacUpdater checking, or macUpdates.ts' MacSwapUpdater installing too. */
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
  /** Notify mode's: why the launch doesn't install its updates, said with the download (a Mac's). */
  reason?: string;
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

/**
 * Where Update now (installNow) is: not asked ("idle"), downloading, downloaded and waiting for the
 * run going on to end, restarting into it, or "failed" (the feed offered none, or its download failed).
 */
export type InstallStep = "idle" | "downloading" | "waiting" | "restarting" | "failed";

/** The app's updates: when to check, what the sidebar shows, and the restart that installs one. */
export class Updates {
  private view: UpdateView = { state: "none" };
  private timers: NodeJS.Timeout[] = [];
  private wasBusy = false;
  private readonly platform: NodeJS.Platform;
  /** Update now was asked for: the update is installed once downloaded and no run goes on. */
  private wanted = false;
  private failed = false;
  private restarting = false;
  /** How this launch takes its updates: install mode turns to notify where a download doesn't check out (fallBack). */
  private mode: "install" | "notify";
  /** Notify mode's reason, said with the download, where there is one. */
  private reason: string | undefined;
  /** The version the feed last offered. */
  private offered: FeedInfo | null = null;

  constructor(private readonly options: UpdatesOptions) {
    this.platform = options.platform ?? process.platform;
    this.mode = options.mode;
    this.reason = options.reason;
    const { updater, log } = options;
    this.follow();
    updater.on("update-available", (info) => {
      log(`Update ${info.version} is available`);
      this.offered = info;
      if (this.mode === "install") return this.show({ state: "downloading", version: info.version });
      this.offer(info);
    });
    updater.on("update-not-available", () => {
      this.missed();
      if (this.view.state !== "ready") this.show({ state: "none" });
    });
    updater.on("update-downloaded", (info) => {
      log(`Update ${info.version} is downloaded and checked`);
      this.show({ state: "ready", version: info.version, busy: options.busy() });
      if (this.wanted) this.install();
    });
    // Offline, or the feed or a download failing: the updater logs it, and the next check tries
    // again. A download that doesn't check out is never installed: it is offered to download instead.
    updater.on("error", (err) => {
      if (err instanceof UpdateRefused && this.mode === "install" && this.view.state !== "ready") return this.fallBack(err.message);
      if (this.view.state !== "ready") this.missed();
      if (this.view.state === "downloading") this.show({ state: "none" });
    });
  }

  /** The updater downloads and installs on quitting in install mode alone. */
  private follow(): void {
    this.options.updater.autoDownload = this.mode === "install";
    this.options.updater.autoInstallOnAppQuit = this.mode === "install";
  }

  /** A download didn't check out (`why`): from here on, this launch offers its updates to download, saying why. */
  private fallBack(why: string): void {
    this.options.log(`The update wasn't installed: ${why}. It is offered to download instead`);
    this.mode = "notify";
    this.reason = msg("It couldn't install itself: {@why}.", { why });
    this.follow();
    this.missed();
    if (this.offered) this.offer(this.offered);
    else this.show({ state: "none" });
  }

  /** Notify mode: `info`'s version, with its download and why it isn't installed. */
  private offer(info: FeedInfo): void {
    const url = downloadOf(info, this.options.feedUrl, this.platform);
    this.show(url ? { state: "available", version: info.version, url, ...(this.reason ? { reason: this.reason } : {}) } : { state: "none" });
  }

  /** Checks now and then from here on. */
  start(): void {
    const first = setTimeout(() => void this.check(), this.options.firstCheckMs ?? FIRST_CHECK_MS);
    const every = setInterval(() => void this.check(), this.options.everyMs ?? EVERY_MS);
    // While an update is ready, its restart follows whether a run goes on.
    const busy = setInterval(() => {
      if (this.view.state !== "ready" || this.options.busy() === this.wasBusy) return;
      this.show({ ...this.view, busy: this.options.busy() });
      if (this.wanted) this.install();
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
    this.restarting = true;
    this.options.changed(this.current());
    this.options.updater.quitAndInstall(true, true);
    return true;
  }

  /**
   * Update now (install mode): the update downloaded, if it isn't yet, then installed with a
   * restart as soon as no run goes on.
   */
  installNow(): void {
    if (this.mode !== "install" || this.restarting) return;
    this.wanted = true;
    this.failed = false;
    if (this.view.state === "ready") {
      if (!this.install()) this.options.changed(this.current());
      return;
    }
    this.options.changed(this.current());
    void this.check();
  }

  /** Whether Update now installs in place (install mode), rather than opening the download. */
  installs(): boolean {
    return this.mode === "install";
  }

  /** Why this launch doesn't install its updates, where it says (a Mac's): the Update required screen says it too. */
  notInstalling(): string | null {
    return this.mode === "notify" ? (this.reason ?? null) : null;
  }

  /** Where Update now is. */
  step(): InstallStep {
    if (this.restarting) return "restarting";
    if (this.failed) return "failed";
    if (!this.wanted) return "idle";
    return this.view.state === "ready" ? "waiting" : "downloading";
  }

  /** The feed offered no update, or its download failed: Update now has none to install. */
  private missed(): void {
    if (!this.wanted) return;
    this.wanted = false;
    this.failed = true;
    this.options.changed(this.current());
  }

  private show(view: UpdateView): void {
    this.view = view;
    this.wasBusy = view.state === "ready" && view.busy;
    this.options.changed(view);
  }
}
