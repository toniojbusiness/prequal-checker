import { msg } from "../shared/i18n";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { accessSync, closeSync, constants, createWriteStream, mkdirSync, openSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import { checkStatement, SIGNATURE_SUFFIX, verifiedStatement } from "./updateSignature";
import { type FeedInfo, type Updater, UpdateRefused } from "./updates";

/**
 * A Mac's updates, installed by the app itself (updates.ts' install mode). A release's Mac app
 * is signed with OneProfile's own identity, not an Apple Developer ID (macSigning.ts), which
 * Squirrel.Mac, electron-updater's way of installing, refuses, and which Gatekeeper warns of each
 * time a new version is downloaded by hand. So here:
 *
 * 1. electron-updater's MacUpdater (`checker`) reads the feed, latest-mac.yml, and says whether a
 *    newer version is there; it downloads nothing.
 * 2. The zip the feed names is downloaded in the background, its size and SHA-512 checked against
 *    the feed's, and the release's signature of it (updateSignature.ts) against the environment's
 *    public key the app is built with.
 * 3. It is unpacked with ditto into a folder of the user's temporary folder (`workDir`), and the
 *    app in it checked: this app's bundle id and executable, the feed's version, and
 *    `codesign --verify` against OneProfile's own signing identity (macSigning.ts' APP_REQUIREMENT:
 *    its signature intact, every file as it was built, and made with OneProfile's certificate, which
 *    a version before it, ad-hoc signed, never checked).
 * 4. Restart to update, Update now and quitting start SWAP, a shell script that outlives the app:
 *    it waits for the app to end, moves the old copy aside, moves the new one in its place, and
 *    opens it (but after a quit); a move that fails puts the old copy back.
 *
 * What the app downloads itself carries no quarantine flag, so macOS opens the new copy without
 * Gatekeeper's warning. A copy that can't be replaced safely (swapBlocker: run from the disk image,
 * from where macOS moved it, or from a folder this account can't change) never takes this way, and
 * a download that fails a check is never installed: updates.ts offers it to download instead,
 * saying why (UpdateRefused).
 */

/** The .app bundle `execPath` (process.execPath: <bundle>/Contents/MacOS/<executable>) is in, or null where it is in none. */
export function bundleOf(execPath: string): string | null {
  const macOS = path.dirname(execPath);
  const bundle = path.dirname(path.dirname(macOS));
  return path.basename(macOS) === "MacOS" && path.basename(path.dirname(macOS)) === "Contents" && bundle.endsWith(".app") ? bundle : null;
}

/** Whether this account may change `file` (a folder: add to it, rename and remove what is in it). */
function writable(file: string): boolean {
  try {
    accessSync(file, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Why the copy at `bundle` (bundleOf's) can't replace itself with an update, as the sentence its
 * update's banner says, or null where it can: it must be an app, not one macOS runs from a
 * read-only copy of where it was downloaded (App Translocation, as an app opened from Downloads
 * is), and this account must be able to change it and its folder, which a disk image's never is.
 */
export function swapBlocker(bundle: string | null, canWrite: (file: string) => boolean = writable): string | null {
  if (!bundle) return msg("It can't install itself: OneProfile isn't running as an app.");
  if (bundle.includes("/AppTranslocation/")) return msg("It can't install itself where macOS opened OneProfile from: move OneProfile to Applications with the Finder, then open it there.");
  const folder = path.dirname(bundle);
  if (canWrite(folder) && canWrite(bundle)) return null;
  if (bundle.startsWith("/Volumes/")) return msg("It can't install itself while OneProfile runs from its disk image: drag OneProfile to Applications, then open it there.");
  return msg("It can't install itself: this account can't change {folder}.", { folder });
}

/**
 * The script that installs a downloaded update after the app ends: `sh -c SWAP swap <pid> <target>
 * <staged> <backup> <relaunch: 1 or 0> <executable> [argument...]`. It waits for the app (process
 * `pid`) to end, at most 5 minutes; moves `target` (this copy) aside to `backup`, beside it, then
 * `staged` (the new copy, checked) to `target`; if the second move fails, the old copy is put
 * back. Then, with `relaunch`, it opens `target`'s `executable` with the arguments the app had. Each
 * line it says goes to the updates log.
 */
export const SWAP = `pid=$1 target=$2 staged=$3 backup=$4 relaunch=$5 executable=$6
shift 6
say() { echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) Update: $*"; }
waited=0
while kill -0 "$pid" 2>/dev/null; do
  if [ "$waited" -ge 3000 ]; then say "OneProfile didn't quit within 5 minutes, so the update wasn't installed"; exit 1; fi
  sleep 0.1
  waited=$((waited + 1))
done
rm -rf "$backup"
if ! mv "$target" "$backup"; then
  say "$target couldn't be moved aside, so the update wasn't installed"
elif mv "$staged" "$target"; then
  say "installed $target"
  rm -rf "$backup"
else
  rm -rf "$target"
  if mv "$backup" "$target"; then say "the update couldn't be moved to $target, so the version it was is back"; else say "the update couldn't be moved to $target, nor the old copy back: it is at $backup"; fi
fi
if [ "$relaunch" = 1 ]; then "$target/Contents/MacOS/$executable" "$@" </dev/null >/dev/null 2>&1 & fi
`;

/** What SWAP is given: see there. */
export interface Swap {
  pid: number;
  target: string;
  staged: string;
  backup: string;
  relaunch: boolean;
  executable: string;
  argv: readonly string[];
}

/** Starts SWAP for `swap`, detached from the app so it goes on once the app has ended, its lines appended to `logFile`. */
export function startSwap(swap: Swap, logFile: string): void {
  mkdirSync(path.dirname(logFile), { recursive: true });
  const out = openSync(logFile, "a", 0o600);
  try {
    const args = [String(swap.pid), swap.target, swap.staged, swap.backup, swap.relaunch ? "1" : "0", swap.executable, ...swap.argv];
    spawn("/bin/sh", ["-c", SWAP, "swap", ...args], { detached: true, stdio: ["ignore", out, out] }).unref();
  } finally {
    closeSync(out);
  }
}

/** What a bundle's Info.plist says it is. */
interface BundleInfo {
  id: string;
  version: string;
  executable: string;
}

/** The part of electron-updater's MacUpdater read here: the feed's check. */
export type FeedChecker = Omit<Updater, "quitAndInstall">;

export interface MacSwapOptions {
  /** electron-updater's MacUpdater, with autoDownload off: it checks the feed, and downloads nothing. */
  checker: FeedChecker;
  /** The feed's folder (updates.ts' feedUrl): the zip must be one of its own files. */
  feedUrl: string;
  /** The app's executable (process.execPath), in the bundle the update replaces (bundleOf). */
  execPath: string;
  /** The backend environment the build is for, and its public key (config/backend.json's catalogPublicKey), which a release's signature must verify against. */
  environment: string;
  publicKey: string;
  /** The code requirement the new copy's signature must meet: macSigning.ts' APP_REQUIREMENT. */
  requirement: string;
  /** Where a download is kept and unpacked: emptied before each. */
  workDir: string;
  log(line: string): void;
  /** Starts SWAP (startSwap, which a test replaces). */
  startSwap(swap: Swap): void;
  /** Quits the app, which SWAP waits for. */
  quit(): void;
  /** Calls `listener` once the app quits (Electron's quit event): installing on quitting. */
  onQuit(listener: () => void): void;
  /** Asks for a file: Electron's net in the app, Node's fetch in a test. */
  fetch?: (url: string) => Promise<Response>;
  /** The app's process and the arguments it was given (process.pid, process.argv.slice(1)), which SWAP opens the new copy with. */
  pid?: number;
  argv?: readonly string[];
}

/** A signature file is a few hundred bytes: one larger isn't one. */
const SIGNATURE_BYTES = 64 * 1024;

/** The Mac's updater in install mode: electron-updater's check, and the app's own download, checks and swap (see the top). */
export class MacSwapUpdater implements Updater {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  private readonly events = new EventEmitter();
  private readonly target: string;
  /** The download under way, which checkForUpdates hands back. */
  private preparing: Promise<void> | null = null;
  /** The new copy, downloaded and checked, ready to swap in. */
  private staged: { version: string; app: string } | null = null;
  /** SWAP has been started: once a launch, whatever comes after. */
  private swapping = false;

  constructor(private readonly options: MacSwapOptions) {
    const target = bundleOf(options.execPath);
    if (!target) throw new Error(`${options.execPath} isn't in an app`);
    this.target = target;
    const { checker } = options;
    checker.autoDownload = false;
    checker.autoInstallOnAppQuit = false;
    checker.on("update-available", (info) => {
      this.events.emit("update-available", info);
      if (!this.autoDownload) return;
      const preparing = this.prepare(info);
      this.preparing = preparing;
      preparing.catch(() => undefined);
    });
    checker.on("update-not-available", () => this.events.emit("update-not-available"));
    checker.on("error", (err) => this.events.emit("error", err));
    options.onQuit(() => {
      if (this.autoInstallOnAppQuit) this.swap(false);
    });
  }

  on(event: string, listener: (...args: never[]) => void): this {
    this.events.on(event, listener as (...args: unknown[]) => void);
    return this;
  }

  /** Checks the feed; with autoDownload, a newer version's download and checks, as its downloadPromise. */
  async checkForUpdates(): Promise<{ downloadPromise?: Promise<unknown> | null } | null> {
    this.preparing = null;
    await this.options.checker.checkForUpdates();
    return { downloadPromise: this.preparing };
  }

  /** Starts SWAP for the update downloaded, then quits: SWAP opens the new copy after (with `isForceRunAfter`). */
  quitAndInstall(_isSilent: boolean, isForceRunAfter: boolean): void {
    if (this.swap(isForceRunAfter)) this.options.quit();
  }

  /** Starts SWAP for the staged copy, once in a launch; false where there is none. */
  private swap(relaunch: boolean): boolean {
    if (!this.staged || this.swapping) return false;
    this.swapping = true;
    const backup = path.join(path.dirname(this.target), `.${path.basename(this.target)}.previous`);
    this.options.log(`Installing ${this.staged.version} in ${this.target} once OneProfile has quit${relaunch ? ", then opening it" : ""}`);
    this.options.startSwap({
      pid: this.options.pid ?? process.pid,
      target: this.target,
      staged: this.staged.app,
      backup,
      relaunch,
      executable: path.basename(this.options.execPath),
      argv: this.options.argv ?? process.argv.slice(1),
    });
    return true;
  }

  /** `info`'s zip downloaded and checked, then staged: update-downloaded, or an error event (UpdateRefused where it doesn't check out) and a rejection. */
  private async prepare(info: FeedInfo): Promise<void> {
    try {
      this.staged = await this.download(info);
      this.events.emit("update-downloaded", info);
    } catch (err) {
      // Nothing of it is kept: a download that failed is downloaded again at the next check.
      rmSync(this.options.workDir, { recursive: true, force: true });
      this.options.log(`The update ${info.version} ${err instanceof UpdateRefused ? "doesn't check out" : "couldn't be downloaded"}: ${err instanceof Error ? err.message : String(err)}`);
      this.events.emit("error", err instanceof Error ? err : new Error(String(err)));
      throw err;
    }
  }

  private async download(info: FeedInfo): Promise<{ version: string; app: string }> {
    const { feedUrl, workDir, log } = this.options;
    const offered = info.files.find((file) => file.url.toLowerCase().endsWith(".zip"));
    if (!offered) throw new UpdateRefused("the feed names no zip of it");
    const url = new URL(offered.url, `${feedUrl}/`);
    if (!url.href.startsWith(`${feedUrl}/`)) throw new UpdateRefused("the feed's zip isn't one of its own files");
    const file = decodeURIComponent(url.pathname.slice(url.pathname.lastIndexOf("/") + 1));
    const { sha512, size } = offered;
    if (!sha512 || !size || !Number.isSafeInteger(size)) throw new UpdateRefused("the feed gives no size or SHA-512 of it");

    rmSync(workDir, { recursive: true, force: true });
    mkdirSync(workDir, { recursive: true, mode: 0o700 });
    const zip = path.join(workDir, "update.zip");
    log(`Downloading ${url.href}`);
    if ((await this.save(url.href, zip, size)) !== sha512) throw new UpdateRefused("it doesn't match the feed's SHA-512");
    const statement = verifiedStatement(await this.signatureOf(`${url.href}${SIGNATURE_SUFFIX}`), this.options.publicKey, this.options.environment);
    checkStatement(statement, { platform: "mac", version: info.version, file, size, sha512 });

    const unpacked = path.join(workDir, "unpacked");
    await this.run("/usr/bin/ditto", ["-x", "-k", zip, unpacked]).catch(() => {
      throw new UpdateRefused("it couldn't be unpacked");
    });
    rmSync(zip, { force: true });
    const apps = readdirSync(unpacked).filter((name) => name.endsWith(".app"));
    if (apps.length !== 1) throw new UpdateRefused(`it holds ${apps.length} apps, not 1`);
    const app = path.join(unpacked, apps[0]!);
    const [mine, theirs] = await Promise.all([this.bundleInfo(this.target), this.bundleInfo(app)]);
    if (theirs.id !== mine.id) throw new UpdateRefused(`its app is ${theirs.id}, not ${mine.id}`);
    if (theirs.executable !== mine.executable) throw new UpdateRefused(`its app runs ${theirs.executable}, not ${mine.executable}`);
    if (theirs.version !== info.version) throw new UpdateRefused(`its app is version ${theirs.version}, not ${info.version}`);
    await this.run("/usr/bin/codesign", ["--verify", "--deep", "--strict", app]).catch(() => {
      throw new UpdateRefused("its app's code signature doesn't verify");
    });
    await this.run("/usr/bin/codesign", ["--verify", "-R", `=${this.options.requirement}`, app]).catch(() => {
      throw new UpdateRefused("its app isn't signed with OneProfile's identity");
    });
    log(`Update ${info.version} checks out: its SHA-512, the release's signature, ${theirs.id} ${theirs.version} and its code signature, OneProfile's`);
    return { version: info.version, app };
  }

  /** Downloads `url` to `file`, at most `size` bytes: its SHA-512 (base64). Ending short is a failed download, tried again at the next check. */
  private async save(url: string, file: string, size: number): Promise<string> {
    const response = await this.fetch(url);
    if (!response.ok || !response.body) throw new Error(`it answered ${response.status}`);
    const hash = createHash("sha512");
    let received = 0;
    const counted = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        received += chunk.length;
        if (received > size) return done(new UpdateRefused("it is larger than the feed says"));
        hash.update(chunk);
        done(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(response.body as ReadableStream), counted, createWriteStream(file, { mode: 0o600 }));
    if (received !== size) throw new Error(`it ended after ${received} of its ${size} bytes`);
    return hash.digest("base64");
  }

  /** The release's signature of the file at `url`'s name: a release with none (403 or 404) is refused. */
  private async signatureOf(url: string): Promise<string> {
    const response = await this.fetch(url);
    if (response.status === 403 || response.status === 404) throw new UpdateRefused("the release has no signature of it");
    if (!response.ok) throw new Error(`its signature answered ${response.status}`);
    const text = await response.text();
    if (text.length > SIGNATURE_BYTES) throw new UpdateRefused("its signature file isn't one");
    return text;
  }

  private fetch(url: string): Promise<Response> {
    return (this.options.fetch ?? fetch)(url);
  }

  private async bundleInfo(app: string): Promise<BundleInfo> {
    const plist = path.join(app, "Contents", "Info.plist");
    const read = (key: string) =>
      this.run("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", plist]).then(
        (value) => value.trim(),
        () => {
          throw new UpdateRefused(`${path.basename(app)} has no ${key}`);
        },
      );
    const [id, version, executable] = await Promise.all([read("CFBundleIdentifier"), read("CFBundleShortVersionString"), read("CFBundleExecutable")]);
    return { id, version, executable };
  }

  private run(file: string, args: string[]): Promise<string> {
    return new Promise((resolve, reject) => {
      execFile(file, args, { encoding: "utf8", maxBuffer: 1024 * 1024 }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
    });
  }
}
