// When the app takes updates and how (src/main/updates.ts): which launches never do, the download
// and restart (Windows', and a Mac's that can replace itself), the link where it can't, with why,
// a Mac's download that doesn't check out offered to download instead, and a run going on holding
// the restart back.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import type { UpdateView } from "../src/shared/types";
import { downloadOf, type FeedInfo, type Updater, UpdateRefused, Updates, type UpdateSettings, updateMode } from "../src/main/updates";

const FEED = "https://d111111abcdef8.cloudfront.net/releases";
const installed: UpdateSettings = { packaged: true, platform: "win32", argv: ["OneProfile.exe"], env: {}, scripted: false, downloadsUrl: "https://d111111abcdef8.cloudfront.net", installed: true };

test("an installed Windows app and a Mac's copy that can replace itself download and install updates; the Windows zip and a Mac's that can't say one is there", () => {
  assert.deepEqual(updateMode(installed), { mode: "install", feedUrl: FEED });
  assert.deepEqual(updateMode({ ...installed, installed: false }), { mode: "notify", feedUrl: FEED });
  assert.deepEqual(updateMode({ ...installed, platform: "darwin", installed: false, swapBlocked: null }), { mode: "install", feedUrl: FEED });
  const blocked = "It can't install itself while OneProfile runs from its disk image: drag OneProfile to Applications, then open it there.";
  assert.deepEqual(updateMode({ ...installed, platform: "darwin", installed: false, swapBlocked: blocked }), { mode: "notify", feedUrl: FEED, reason: blocked });
  assert.equal(updateMode({ ...installed, platform: "linux" }).mode, "off");
});

test("command-line, --isolated, spool and test runs, the checkout's build, and PQ_UPDATES=0 never update", () => {
  const off = (change: Partial<UpdateSettings>, reason: RegExp) => {
    const mode = updateMode({ ...installed, ...change });
    assert.equal(mode.mode, "off");
    assert.match(mode.mode === "off" ? mode.reason : "", reason);
  };
  off({ scripted: true }, /command-line, --isolated or spool/);
  off({ argv: ["OneProfile.exe", "--test-mode"] }, /--test-mode/);
  off({ argv: ["OneProfile.exe", "--no-updates"] }, /turned off/);
  off({ env: { PQ_UPDATES: "0" } }, /turned off/);
  off({ packaged: false }, /not an installed build/);
  off({ downloadsUrl: undefined }, /no downloads/);
  // PQ_UPDATES=1 checks from the checkout, but never in a scripted or test run.
  assert.equal(updateMode({ ...installed, packaged: false, env: { PQ_UPDATES: "1" } }).mode, "install");
  off({ packaged: false, env: { PQ_UPDATES: "1" }, scripted: true }, /command-line/);
});

test("the download linked to is the feed's own disk image or installer, nothing elsewhere", () => {
  const info = (...urls: string[]): FeedInfo => ({ version: "1.2.0", files: urls.map((url) => ({ url })) });
  assert.equal(downloadOf(info("OneProfile-1.2.0-mac-universal.zip", "OneProfile-1.2.0-mac-universal.dmg"), FEED, "darwin"), `${FEED}/OneProfile-1.2.0-mac-universal.dmg`);
  assert.equal(downloadOf(info("OneProfile-1.2.0-mac-universal.zip"), FEED, "darwin"), `${FEED}/OneProfile-1.2.0-mac-universal.zip`);
  assert.equal(downloadOf(info("OneProfile-1.2.0-win-x64.exe"), FEED, "win32"), `${FEED}/OneProfile-1.2.0-win-x64.exe`);
  assert.equal(downloadOf(info("https://example.com/OneProfile.dmg", "../OneProfile.dmg"), FEED, "darwin"), null);
  assert.equal(downloadOf(info("OneProfile-1.2.0-mac-universal.dmg"), FEED, "win32"), null);
});

/** electron-updater's AppUpdater as far as Updates uses it, with what it was asked to do. */
class FakeUpdater extends EventEmitter implements Updater {
  autoDownload = false;
  autoInstallOnAppQuit = false;
  checks = 0;
  installs: Array<[boolean, boolean]> = [];
  fail: Error | null = null;
  async checkForUpdates(): Promise<null> {
    this.checks++;
    if (this.fail) {
      this.emit("error", this.fail);
      throw this.fail;
    }
    return null;
  }
  quitAndInstall(isSilent: boolean, isForceRunAfter: boolean): void {
    this.installs.push([isSilent, isForceRunAfter]);
  }
}

function updates(mode: "install" | "notify", platform: NodeJS.Platform = mode === "install" ? "win32" : "darwin", reason?: string) {
  const updater = new FakeUpdater();
  const views: UpdateView[] = [];
  const lines: string[] = [];
  let busy = false;
  const subject = new Updates({ mode, feedUrl: FEED, ...(reason ? { reason } : {}), updater, busy: () => busy, changed: (view) => views.push(view), log: (line) => lines.push(line), platform });
  return { updater, views, lines, subject, setBusy: (value: boolean) => (busy = value) };
}

test("Windows: an update downloads by itself, then waits for a restart, which a run going on holds back", async () => {
  const { updater, views, subject, setBusy } = updates("install");
  assert.equal(updater.autoDownload, true);
  assert.equal(updater.autoInstallOnAppQuit, true);
  await subject.check();
  assert.equal(updater.checks, 1);
  updater.emit("update-available", { version: "1.2.0", files: [{ url: "OneProfile-1.2.0-win-x64.exe" }] });
  assert.deepEqual(subject.current(), { state: "downloading", version: "1.2.0" });
  // No second check while it downloads, nor once it is downloaded.
  await subject.check();
  assert.equal(updater.checks, 1);
  setBusy(true);
  updater.emit("update-downloaded", { version: "1.2.0", files: [] });
  assert.deepEqual(views.at(-1), { state: "ready", version: "1.2.0", busy: true });
  assert.equal(subject.install(), false, "never while a run goes on");
  assert.deepEqual(updater.installs, []);
  setBusy(false);
  assert.deepEqual(subject.current(), { state: "ready", version: "1.2.0", busy: false });
  await subject.check();
  assert.equal(updater.checks, 1);
  assert.equal(subject.install(), true);
  assert.deepEqual(updater.installs, [[true, true]], "silently, and opened again");
});

test("a Mac's copy that can't replace itself: a newer version shows with its download and why, and the updater downloads nothing", async () => {
  const reason = "It can't install itself while OneProfile runs from its disk image: drag OneProfile to Applications, then open it there.";
  const { updater, views, subject } = updates("notify", "darwin", reason);
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.autoInstallOnAppQuit, false);
  assert.equal(subject.installs(), false);
  assert.equal(subject.notInstalling(), reason);
  updater.emit("update-available", { version: "1.2.0", files: [{ url: "OneProfile-1.2.0-mac-universal.zip" }, { url: "OneProfile-1.2.0-mac-universal.dmg" }] });
  assert.deepEqual(views.at(-1), { state: "available", version: "1.2.0", url: `${FEED}/OneProfile-1.2.0-mac-universal.dmg`, reason });
  assert.equal(subject.install(), false);
  updater.emit("update-not-available");
  assert.deepEqual(subject.current(), { state: "none" });
});

test("a Mac's copy that can replace itself downloads its update and restarts into it, as Windows' does", async () => {
  const { updater, views, subject } = updates("install", "darwin");
  assert.equal(updater.autoDownload, true);
  assert.equal(updater.autoInstallOnAppQuit, true);
  assert.equal(subject.notInstalling(), null);
  updater.emit("update-available", { version: "1.2.9", files: [{ url: "OneProfile-1.2.9-mac-universal.zip" }, { url: "OneProfile-1.2.9-mac-universal.dmg" }] });
  assert.deepEqual(views.at(-1), { state: "downloading", version: "1.2.9" });
  updater.emit("update-downloaded", { version: "1.2.9", files: [] });
  assert.equal(subject.install(), true);
  assert.deepEqual(updater.installs, [[true, true]]);
});

test("a Mac's download that doesn't check out is never installed: the launch offers it to download instead, saying why, and Update now opens it", async () => {
  const { updater, views, subject, lines } = updates("install", "darwin");
  subject.installNow();
  assert.equal(subject.step(), "downloading");
  updater.emit("update-available", { version: "1.2.9", files: [{ url: "OneProfile-1.2.9-mac-universal.zip" }, { url: "OneProfile-1.2.9-mac-universal.dmg" }] });
  updater.emit("error", new UpdateRefused("its signature doesn't verify"));
  const reason = "It couldn't install itself: its signature doesn't verify.";
  assert.deepEqual(views.at(-1), { state: "available", version: "1.2.9", url: `${FEED}/OneProfile-1.2.9-mac-universal.dmg`, reason });
  assert.ok(lines.some((line) => line.includes("wasn't installed: its signature doesn't verify")), lines.join("\n"));
  assert.equal(updater.autoDownload, false, "nothing more downloaded this launch");
  assert.equal(updater.autoInstallOnAppQuit, false);
  assert.equal(subject.installs(), false, "Update now opens the download (main.ts)");
  assert.equal(subject.notInstalling(), reason);
  assert.equal(subject.install(), false);
  assert.deepEqual(updater.installs, []);
  // A later check offers what the feed has, still to download.
  updater.emit("update-available", { version: "1.3.0", files: [{ url: "OneProfile-1.3.0-mac-universal.dmg" }] });
  assert.deepEqual(subject.current(), { state: "available", version: "1.3.0", url: `${FEED}/OneProfile-1.3.0-mac-universal.dmg`, reason });
});

test("Windows: a download's failed checksum is no refusal of the install mode: nothing shows, and the next check tries again", () => {
  const { updater, subject } = updates("install");
  updater.emit("update-available", { version: "1.2.9", files: [] });
  updater.emit("error", new Error("sha512 checksum mismatch"));
  assert.deepEqual(subject.current(), { state: "none" });
  assert.equal(subject.installs(), true);
  assert.equal(updater.autoDownload, true);
});

test("offline, or a download that fails its checksum: nothing shows, and the next check tries again", async () => {
  const { updater, subject } = updates("install");
  updater.fail = new Error("net::ERR_INTERNET_DISCONNECTED");
  await subject.check();
  assert.deepEqual(subject.current(), { state: "none" });
  updater.fail = null;
  await subject.check();
  updater.emit("update-available", { version: "1.2.0", files: [] });
  updater.emit("error", new Error("sha512 checksum mismatch"));
  assert.deepEqual(subject.current(), { state: "none" });
  await subject.check();
  assert.equal(updater.checks, 3);
});

test("Update now (Update required's): downloads the update, waits for the run going on, then restarts into it; with none to have, it says it failed", async () => {
  const { updater, views, subject, setBusy } = updates("install");
  assert.equal(subject.installs(), true);
  assert.equal(subject.step(), "idle");
  setBusy(true);
  subject.installNow();
  assert.equal(updater.checks, 1);
  assert.equal(subject.step(), "downloading");
  updater.emit("update-available", { version: "1.3.0", files: [] });
  updater.emit("update-downloaded", { version: "1.3.0", files: [] });
  assert.equal(subject.step(), "waiting", "not while a run goes on");
  assert.deepEqual(updater.installs, []);
  setBusy(false);
  subject.installNow();
  assert.deepEqual(updater.installs, [[true, true]]);
  assert.equal(subject.step(), "restarting");
  assert.ok(views.length > 0);

  const none = updates("install");
  none.subject.installNow();
  none.updater.emit("update-not-available");
  assert.equal(none.subject.step(), "failed");
  none.subject.installNow();
  assert.equal(none.subject.step(), "downloading", "tried again");
  none.updater.emit("update-available", { version: "1.3.0", files: [] });
  none.updater.emit("error", new Error("sha512 checksum mismatch"));
  assert.equal(none.subject.step(), "failed");
  assert.deepEqual(none.updater.installs, []);
});

test("Update now does nothing where the app can't install its updates: it opens the download instead (main.ts)", () => {
  const { updater, subject } = updates("notify");
  assert.equal(subject.installs(), false);
  subject.installNow();
  assert.equal(updater.checks, 0);
  assert.equal(subject.step(), "idle");
});

test("it checks soon after the start and then now and then, on timers that never keep the app open", async () => {
  const updater = new FakeUpdater();
  const subject = new Updates({ mode: "install", feedUrl: FEED, updater, busy: () => false, changed: () => {}, log: () => {}, firstCheckMs: 5, everyMs: 20 });
  subject.start();
  // Up to 5 s for the first check and two more, as a busy machine runs timers late.
  for (const end = Date.now() + 5000; updater.checks < 3 && Date.now() < end; ) await new Promise((resolve) => setTimeout(resolve, 10));
  subject.stop();
  const checks = updater.checks;
  assert.ok(checks >= 3, `${checks} checks`);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(updater.checks, checks, "none once stopped");
});
