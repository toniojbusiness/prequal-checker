// Background launches (src/main/background.ts) inside Electron: the app's windows paint and run
// their pages as in front, but never take the user's front app, keyboard or Dock; and the real
// app, built here and launched as a script launches it, never comes in front.
import { app, BrowserWindow, WebContentsView } from "electron";
import { build, type BuildOptions } from "esbuild";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { guardLaunch, hiddenArgs } from "../scripts/hiddenLaunch.mts";
import { keepInBackground, showInBackground } from "../src/main/background";
import { check, finish } from "./e2eChecks";

const root = path.resolve(__dirname, "..");

keepInBackground();

/** The pid of the app in front, which has the keyboard, on macOS; elsewhere null, with nothing to ask. */
function frontPid(): number | null {
  if (process.platform !== "darwin") return null;
  const front = execFileSync("lsappinfo", ["front"], { encoding: "utf8" }).trim();
  const info = execFileSync("lsappinfo", ["info", "-only", "pid", front], { encoding: "utf8" });
  return Number(/"pid"=(\d+)/.exec(info)?.[1]);
}

/** A page counting its timer ticks and animation frames. */
const COUNTING = "data:text/html," + encodeURIComponent(`<!doctype html><p>counting</p><script>
  window.ticks = 0; window.frames = 0; window.hid = false;
  document.addEventListener("visibilitychange", () => { if (document.hidden) window.hid = true; });
  setInterval(() => ticks++, 100);
  (function frame() { frames++; requestAnimationFrame(frame); })();
</script>`);

type Counts = { visibility: string; hid: boolean; ticks: number; frames: number };
const counts = (contents: Electron.WebContents) => contents.executeJavaScript(`({ visibility: document.visibilityState, hid, ticks, frames })`) as Promise<Counts>;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

app.on("window-all-closed", () => {});

app.whenReady().then(async () => {
  await check("has no Dock icon and is not the app in front", async () => {
    await sleep(200);
    if (process.platform === "darwin") assert.equal(app.dock?.isVisible(), false);
    assert.notEqual(frontPid(), process.pid);
  });

  await check("shows the sidebar's window and its site panel unfocused: their pages are visible, run timers and frames, and capture", async () => {
    // As main.ts makes them for a background launch: the window, and the site panel in it.
    const win = new BrowserWindow({ show: false, focusable: false, width: 900, height: 700, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } });
    const panel = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } });
    win.contentView.addChildView(panel);
    panel.setBounds({ x: 300, y: 0, width: 600, height: 700 });
    // A parallel YOLO run's hidden window beside it (lanes.ts).
    const lane = new BrowserWindow({ show: false, parent: win, width: 600, height: 700, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } });
    try {
      showInBackground(win);
      await Promise.all([win.loadURL(COUNTING), panel.webContents.loadURL(COUNTING), lane.loadURL(COUNTING)]);
      const first = await Promise.all([win.webContents, panel.webContents, lane.webContents].map(counts));
      await sleep(1500);
      const later = await Promise.all([win.webContents, panel.webContents, lane.webContents].map(counts));
      for (const [i, name] of ["window", "panel", "lane"].entries()) {
        assert.equal(later[i]!.visibility, "visible", `${name}'s page is visible`);
        assert.equal(later[i]!.hid, false, `${name}'s page was never hidden`);
        assert.ok(later[i]!.ticks - first[i]!.ticks >= 10, `${name}'s timers run: ${first[i]!.ticks} then ${later[i]!.ticks}`);
        assert.ok(later[i]!.frames - first[i]!.frames >= 30, `${name}'s frames run: ${first[i]!.frames} then ${later[i]!.frames}`);
      }
      for (const contents of [win.webContents, panel.webContents]) assert.ok(!(await contents.capturePage()).isEmpty(), "it captures");
      assert.equal(win.isVisible(), true);
      assert.equal(win.getOpacity(), 0);
      assert.equal(win.isFocused(), false);
      assert.equal(lane.isFocused(), false);
      assert.equal(BrowserWindow.getFocusedWindow(), null);
      assert.notEqual(frontPid(), process.pid, "it is not the app in front");
    } finally {
      lane.destroy();
      win.destroy();
    }
  });

  // It builds the app and waits on the app it launches, which shoots every screen: a few minutes,
  // more on a busy computer.
  await check("the real app, launched with a script's flag, never comes in front and still takes its screenshots", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "prequal-background-"));
    try {
      const built = path.join(dir, "app");
      mkdirSync(path.join(built, "renderer"), { recursive: true });
      // Its name, as `electron .` has it.
      writeFileSync(path.join(built, "package.json"), JSON.stringify({ name: "prequal-checker", main: "main.js" }));
      const common: BuildOptions = { bundle: true, logLevel: "warning", external: ["electron"] };
      await Promise.all([
        build({ ...common, entryPoints: [path.join(root, "src/main/main.ts")], outfile: path.join(built, "main.js"), platform: "node", format: "cjs" }),
        build({ ...common, entryPoints: [path.join(root, "src/preload/preload.ts")], outfile: path.join(built, "preload.js"), platform: "node", format: "cjs" }),
        build({ ...common, entryPoints: [path.join(root, "src/renderer/renderer.ts")], outfile: path.join(built, "renderer/renderer.js"), platform: "browser", format: "iife" }),
      ]);
      for (const file of ["index.html", "styles.css"]) cpSync(path.join(root, "src/renderer", file), path.join(built, "renderer", file));
      const shots = path.join(dir, "shots");
      // Not PQ_BACKGROUND from this run: the flag alone puts it in the background. A mock keychain,
      // as the other tests' launches: the Keychain's key is no part of this, and a real one can ask.
      // Watched as every e2e launch is (scripts/hiddenLaunch.mts): a window of it a person could see kills it.
      const env = { ...process.env };
      delete env.PQ_BACKGROUND;
      let seen: string | null = null;
      const guard = guardLaunch((what) => (seen = what));
      await guard.ready;
      const child = spawn(process.execPath, hiddenArgs(built, ["--snapshot", shots]), { env, stdio: ["ignore", "pipe", "pipe"], detached: true });
      guard.watch(child.pid!);
      child.once("exit", () => guard.stop());
      let output = "";
      child.stdout.on("data", (d) => (output += d));
      child.stderr.on("data", (d) => (output += d));
      const exited = new Promise<number | null>((resolve) => child.on("exit", resolve));
      let ended: number | null | undefined;
      void exited.then((code) => (ended = code));
      const fronts = new Set<number | null>();
      for (let waited = 0; ended === undefined; waited += 100) {
        if (waited > 420_000) {
          child.kill();
          throw new Error(`The app didn't end:\n${output}`);
        }
        fronts.add(frontPid());
        await sleep(100);
      }
      assert.equal(seen, null, "no window of it could be seen");
      assert.equal(ended, 0, output);
      // The user may change apps meanwhile: neither this test nor the app is ever the one in front.
      assert.ok(!fronts.has(child.pid!) && !fronts.has(process.pid), "the app never came in front");
      const pngs = readdirSync(shots).filter((f) => f.endsWith(".png"));
      assert.ok(pngs.length >= 10, `its screenshots: ${pngs.join(", ")}`);
      for (const png of pngs) assert.ok(statSync(path.join(shots, png)).size > 10_000, `${png} has the sidebar in it`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 480_000);

  finish();
});
