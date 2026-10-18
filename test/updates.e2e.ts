// The app's updates (src/main/updates.ts) inside Electron, with electron-updater itself, against
// an update feed served on this computer as the CloudFront distribution serves a release's: the
// Windows updater resolves the feed, downloads the installer it names and checks its SHA-512, then
// offers the restart; a download that fails its checksum and a feed that can't be reached show
// nothing; on a Mac, a copy that can't replace itself finds the new version and links its disk
// image, saying why, and one that can (macUpdates.ts) downloads the zip the feed names through
// Electron's session, checks it and its signature, and is ready to restart, while a zip whose
// signature doesn't verify is offered to download instead. No request carries credentials of any kind.
import { app, session } from "electron";
import { MacUpdater, NsisUpdater } from "electron-updater";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import type { UpdateView } from "../src/shared/types";
import { MacSwapUpdater, type Swap } from "../src/main/macUpdates";
import { Updates } from "../src/main/updates";
import { keepInBackground } from "../src/main/background";
import { check, finish } from "./e2eChecks";
import { bundle, environmentKey, releaseSignature, zipOf } from "./macBundle";

// Never in front of what the user is doing, nor in the Dock (background.ts).
keepInBackground();

const VERSION = "999.0.0";
const dir = mkdtempSync(path.join(tmpdir(), "prequal-updates-"));
const releases = path.join(dir, "releases");
/** Where electron-updater keeps a download: the user's cache folder, under the name app-update.yml gives. */
const cacheName = `oneprofile-updates-e2e-${process.pid}`;
const cacheDir = process.platform === "darwin" ? path.join(homedir(), "Library", "Caches", cacheName) : process.platform === "win32" ? path.join(process.env.LOCALAPPDATA ?? "", cacheName) : path.join(process.env.XDG_CACHE_HOME ?? path.join(homedir(), ".cache"), cacheName);

/** A release's file, made up, and its line in a feed. */
function release(name: string, bytes = randomBytes(256 * 1024)): { name: string; bytes: Buffer; sha512: string } {
  writeFileSync(path.join(releases, name), bytes, { flag: "w" });
  return { name, bytes, sha512: createHash("sha512").update(bytes).digest("base64") };
}
const feed = (files: Array<{ name: string; bytes: Buffer; sha512: string }>) =>
  [`version: ${VERSION}`, "files:", ...files.flatMap((f) => [`  - url: ${f.name}`, `    sha512: ${f.sha512}`, `    size: ${f.bytes.length}`]), `path: ${files[0]!.name}`, `sha512: ${files[0]!.sha512}`, `releaseDate: '${new Date().toISOString()}'`, ""].join("\n");

/** What the server was asked for, and with which headers. */
const asked: Array<{ url: string; headers: IncomingHttpHeaders }> = [];
const server = createServer((req, res) => {
  asked.push({ url: req.url ?? "", headers: req.headers });
  const file = path.join(dir, decodeURIComponent(new URL(req.url ?? "/", "http://127.0.0.1").pathname));
  if (!file.startsWith(releases)) return void res.writeHead(403).end();
  try {
    res.writeHead(200, { "content-type": "application/octet-stream" }).end(readFileSync(file));
  } catch {
    res.writeHead(404).end();
  }
});

/** Resolves once `views` has one that `done` takes, or fails after 20 s. */
async function until(views: UpdateView[], done: (view: UpdateView) => boolean): Promise<UpdateView> {
  for (let waited = 0; waited < 20_000; waited += 50) {
    const view = views.find(done);
    if (view) return view;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`No such update view: ${JSON.stringify(views)}`);
}

/** An Updates over a real electron-updater updater of `kind`, reading `feedUrl`: a Mac's in notify mode, saying `reason`. */
function updatesOf(kind: "nsis" | "mac", feedUrl: string, busy = () => false, reason?: string) {
  const updater = kind === "nsis" ? new NsisUpdater() : new MacUpdater();
  // As the release build's app-update.yml, which a download needs; set before the feed, which it resets.
  const config = path.join(dir, `app-update-${kind}.yml`);
  writeFileSync(config, `provider: generic\nurl: ${feedUrl}\nupdaterCacheDirName: ${cacheName}\n`);
  updater.updateConfigPath = config;
  // The Windows updater reads Windows' feed (latest.yml) on any computer: electron-updater's own test hook.
  if (kind === "nsis") (updater as unknown as { _testOnlyOptions: { platform: NodeJS.Platform } })._testOnlyOptions = { platform: "win32" };
  updater.setFeedURL({ provider: "generic", url: feedUrl });
  updater.forceDevUpdateConfig = true;
  updater.disableWebInstaller = true;
  const lines: string[] = [];
  const say = (m: unknown) => {
    if (process.env.PQ_DEBUG) console.log(String(m));
    lines.push(String(m));
  };
  updater.logger = { info: say, warn: say, error: say, debug: say };
  const views: UpdateView[] = [];
  const updates = new Updates({ mode: kind === "nsis" ? "install" : "notify", feedUrl, ...(reason ? { reason } : {}), updater, busy, changed: (view) => views.push(view), log: say, platform: kind === "nsis" ? "win32" : "darwin" });
  // Quitting the test mustn't run the made-up installer.
  updater.autoInstallOnAppQuit = false;
  return { updater, updates, views, lines };
}

/** The environment's key, made up, for the Mac's signed updates. */
const key = environmentKey();

/**
 * A Mac's copy that can replace itself, installed in a folder of its own: an Updates in install
 * mode over a MacSwapUpdater, which electron-updater's real MacUpdater checks the feed for, and
 * which downloads through Electron's session as main.ts's does. Its swap is recorded, not run.
 */
function swappingOf(feedUrl: string, name: string) {
  const { updater: checker, lines } = updatesOf("mac", feedUrl);
  const installed = bundle(path.join(dir, name, "Applications"), "1.2.8");
  const swaps: Swap[] = [];
  const say = (m: string) => {
    if (process.env.PQ_DEBUG) console.log(m);
    lines.push(m);
  };
  const updater = new MacSwapUpdater({
    checker,
    feedUrl,
    execPath: path.join(installed, "Contents", "MacOS", "OneProfile"),
    environment: "dev",
    publicKey: key.publicKey,
    // The bundles here are ad-hoc signed: their bundle id is what an update's signature must name.
    requirement: 'identifier "com.oneprofile.app"',
    workDir: path.join(dir, name, "work"),
    log: say,
    startSwap: (swap) => swaps.push(swap),
    quit: () => {},
    onQuit: () => {},
    fetch: (url) => session.fromPartition("electron-updater").fetch(url, { cache: "no-store" }),
  });
  const views: UpdateView[] = [];
  const updates = new Updates({ mode: "install", feedUrl, updater, busy: () => false, changed: (view) => views.push(view), log: say, platform: "darwin" });
  return { updates, views, lines, swaps };
}

/** What electron-updater left unhandled: a failed download must be an error event alone. */
const unhandled: unknown[] = [];
process.on("unhandledRejection", (err) => unhandled.push(err));

app.whenReady().then(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const feedUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/releases`;
  try {
    rmSync(releases, { recursive: true, force: true });
    mkdirSync(releases, { recursive: true });
    const installer = release(`OneProfile-${VERSION}-win-x64.exe`);
    writeFileSync(path.join(releases, "latest.yml"), feed([installer]));
    const zip = release(`OneProfile-${VERSION}-mac-universal.zip`);
    const dmg = release(`OneProfile-${VERSION}-mac-universal.dmg`);
    writeFileSync(path.join(releases, "latest-mac.yml"), feed([zip, dmg]));

    await check("Windows: the feed names a newer version, whose installer downloads, passes its SHA-512 and waits for a restart", async () => {
      let busy = true;
      const { updates, views, lines } = updatesOf("nsis", feedUrl, () => busy);
      await updates.check();
      const ready = await until(views, (view) => view.state === "ready");
      assert.deepEqual(ready, { state: "ready", version: VERSION, busy: true });
      assert.deepEqual(views[0], { state: "downloading", version: VERSION });
      assert.ok(asked.some((r) => r.url.startsWith("/releases/latest.yml")), "the Windows feed");
      assert.ok(asked.some((r) => r.url === `/releases/${installer.name}`), "its installer");
      const downloaded = readFileSync(path.join(cacheDir, "pending", installer.name));
      assert.ok(downloaded.equals(installer.bytes), "the installer, as the feed's SHA-512 has it");
      assert.ok(lines.some((line) => line.includes(`${VERSION} is downloaded`)), lines.join("\n"));
      assert.equal(updates.install(), false, "no restart while a run goes on");
      busy = false;
      assert.deepEqual(updates.current(), { state: "ready", version: VERSION, busy: false });
    });

    await check("Windows: an installer that doesn't match the feed's SHA-512 is refused, and nothing shows", async () => {
      rmSync(cacheDir, { recursive: true, force: true });
      writeFileSync(path.join(releases, "latest.yml"), feed([{ ...installer, sha512: createHash("sha512").update("something else").digest("base64") }]));
      const { updates, views, lines } = updatesOf("nsis", feedUrl);
      await updates.check();
      await until(views, (view) => view.state === "downloading");
      for (let waited = 0; !lines.some((line) => /sha512 checksum mismatch/i.test(line)) && waited < 20_000; waited += 50) await new Promise((resolve) => setTimeout(resolve, 50));
      assert.ok(lines.some((line) => /sha512 checksum mismatch/i.test(line)), lines.join("\n"));
      assert.deepEqual(updates.current(), { state: "none" });
      writeFileSync(path.join(releases, "latest.yml"), feed([installer]));
    });

    if (process.platform === "darwin") {
      await check("a Mac's copy that can't replace itself: the Mac feed's newer version shows with its disk image and why, and nothing downloads", async () => {
        const before = asked.length;
        const reason = "It can't install itself while OneProfile runs from its disk image: drag OneProfile to Applications, then open it there.";
        const { updates, views } = updatesOf("mac", feedUrl, () => false, reason);
        await updates.check();
        assert.deepEqual(await until(views, (view) => view.state === "available"), { state: "available", version: VERSION, url: `${feedUrl}/${dmg.name}`, reason });
        const urls = asked.slice(before).map((r) => r.url);
        assert.ok(urls.some((url) => url.startsWith("/releases/latest-mac.yml")), urls.join(", "));
        assert.ok(!urls.some((url) => url.includes(zip.name) || url.includes(dmg.name)), "no download");
      });

      // A real app's zip, as the release publishes it: the feed electron-updater reads gives its SHA-512 and size.
      const app = bundle(path.join(dir, "built"), VERSION);
      const appZip = { name: `OneProfile-${VERSION}-mac-universal.zip`, bytes: zipOf(app, path.join(releases, `OneProfile-${VERSION}-mac-universal.zip`)) };
      const signedZip = { ...appZip, sha512: createHash("sha512").update(appZip.bytes).digest("base64") };
      const signature = path.join(releases, `${appZip.name}.sig`);

      await check("a Mac's copy that can replace itself: the zip the feed names downloads, checks out with the release's signature, and waits for a restart", async () => {
        writeFileSync(path.join(releases, "latest-mac.yml"), feed([signedZip, dmg]));
        writeFileSync(signature, releaseSignature(appZip.bytes, appZip.name, VERSION, "dev", key.privateKey));
        const before = asked.length;
        const { updates, views, lines, swaps } = swappingOf(feedUrl, "mac-good");
        await updates.check();
        assert.deepEqual(await until(views, (view) => view.state === "ready" || view.state === "available"), { state: "ready", version: VERSION, busy: false }, lines.join("\n"));
        assert.deepEqual(views[0], { state: "downloading", version: VERSION });
        const urls = asked.slice(before).map((r) => r.url);
        assert.ok(urls.includes(`/releases/${appZip.name}`) && urls.includes(`/releases/${appZip.name}.sig`), urls.join(", "));
        assert.ok(!urls.some((url) => url.includes(dmg.name)), "not the disk image");
        assert.equal(updates.install(), true);
        assert.equal(swaps.length, 1);
        assert.equal(swaps[0]?.relaunch, true);
      });

      await check("a Mac's copy that can replace itself: a zip whose signature doesn't verify is never installed, and is offered to download, saying why", async () => {
        writeFileSync(signature, releaseSignature(appZip.bytes, appZip.name, VERSION, "dev", environmentKey().privateKey));
        const { updates, views, lines, swaps } = swappingOf(feedUrl, "mac-forged");
        await updates.check();
        assert.deepEqual(await until(views, (view) => view.state === "ready" || view.state === "available"), { state: "available", version: VERSION, url: `${feedUrl}/${dmg.name}`, reason: "It couldn't install itself: its signature doesn't verify." }, lines.join("\n"));
        assert.equal(updates.installs(), false);
        assert.equal(updates.install(), false);
        assert.deepEqual(swaps, []);
        rmSync(signature);
        writeFileSync(path.join(releases, "latest-mac.yml"), feed([zip, dmg]));
      });
    }

    await check("a failed download leaves no unhandled rejection", async () => {
      assert.deepEqual(unhandled.map(String), []);
    });

    await check("no request carries credentials", async () => {
      assert.ok(asked.length > 0);
      for (const { headers } of asked) assert.ok(!headers.authorization && !headers.cookie && !headers["private-token"], JSON.stringify(headers));
    });

    await check("offline: the check is logged as failed, never thrown, and nothing shows", async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      server.closeAllConnections();
      const { updates, views, lines } = updatesOf("nsis", feedUrl);
      await updates.check();
      assert.deepEqual(updates.current(), { state: "none" });
      assert.deepEqual(views, []);
      assert.ok(lines.some((line) => /ECONNREFUSED|ERR_CONNECTION_REFUSED/.test(line)), lines.join("\n"));
    });
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
    rmSync(cacheDir, { recursive: true, force: true });
  }
  finish();
});
