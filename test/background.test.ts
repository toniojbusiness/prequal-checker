// Which launches run in the background (src/main/background.ts): every one a script makes, and
// never the user's own.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { type BackgroundParts, type HeldWindow, holdInBackground, holdWindow, inBackground, keepInBackground, showInBackground, userLaunch } from "../src/main/background";

const app = ["/path/Electron", "."];

test("the user's own launch, with no flags or with --test-mode or --profile alone, is as usual", () => {
  assert.equal(inBackground(app, {}), false);
  assert.equal(inBackground([...app, "--test-mode"], {}), false);
  assert.equal(inBackground([...app, "--profile", "Sam"], {}), false);
});

test("every command-line run and every launch a script drives runs in the background", () => {
  for (const args of [
    ["--yolo", "signup", "--create-accounts"],
    ["--test-run", "target-signup"],
    ["--test-yolo", "a,b", "--parallel", "3"],
    ["--isolated", "--test-mode"],
    ["--health-check"],
    ["--list-sites"],
    ["--snapshot", "/tmp/shots"],
    ["--count-emails", "x"],
    ["--explore", "https://example.com"],
    ["--dump-site", "x"],
    ["--skip-site", "x", "--reason", "y"],
    ["--unskip-site", "x"],
    ["--export-ledger"],
    ["--test-mode", "--remote-debugging-port=9333"],
    ["--remote-debugging-port", "9333"],
  ]) assert.equal(inBackground([...app, ...args], {}), true, args.join(" "));
});

test("PQ_BACKGROUND=1 puts any launch in the background; PQ_BACKGROUND=0 brings a script's launch in front on Windows only, never on a Mac", () => {
  assert.equal(inBackground(app, { PQ_BACKGROUND: "1" }, "darwin"), true);
  assert.equal(inBackground(app, { PQ_BACKGROUND: "1" }, "win32"), true);
  assert.equal(inBackground([...app, "--isolated", "--test-run", "x"], { PQ_BACKGROUND: "0" }, "win32"), false);
  for (const args of [["--snapshot", "/tmp/shots"], ["--remote-debugging-port=9333"], ["--isolated", "--test-run", "x"]]) {
    assert.equal(inBackground([...app, ...args], { PQ_BACKGROUND: "0" }, "darwin"), true, args.join(" "));
  }
  // It makes no launch a background one either: the user's own stays as usual.
  assert.equal(inBackground(app, { PQ_BACKGROUND: "0" }, "darwin"), false);
});

test("a flag is matched whole, not as part of a site's name or another flag", () => {
  assert.equal(inBackground([...app, "--profile", "--isolated-ish"], {}), false);
  assert.equal(inBackground([...app, "--yolo-like"], {}), false);
});

test("the user's own launches, and only those, run one copy at a time: no script's, whichever way PQ_BACKGROUND is set", () => {
  for (const args of [[], ["--test-mode"], ["--profile", "Sam"], ["--no-updates"], ["--updated"]]) assert.equal(userLaunch([...app, ...args], {}), true, args.join(" "));
  for (const args of [["--yolo", "signup"], ["--yolo-spool", "/tmp/spool"], ["--isolated", "--test-run", "x"], ["--snapshot", "/tmp/shots"], ["--remote-debugging-port=0"], ["--list-sites"]]) assert.equal(userLaunch([...app, ...args], {}), false, args.join(" "));
  assert.equal(userLaunch(app, { PQ_BACKGROUND: "1" }), false);
  // A script's launch brought to the front (a screenshot's) is still a script's.
  assert.equal(userLaunch([...app, "--remote-debugging-port=9333"], { PQ_BACKGROUND: "0" }), false);
  assert.equal(userLaunch(app, { PQ_BACKGROUND: "0" }), false);
});

/** A window that records what is done to it, as Electron's would be: shown, at an opacity, focused. */
function fakeWindow(shown = false, opacity = 1) {
  const calls: string[] = [];
  const state = { shown, opacity, focused: false, onTop: false, fullScreen: false, ignoringMouse: false, focusable: true };
  const record = (name: string, act: (...args: any[]) => void = () => {}) => (...args: any[]) => {
    calls.push(`${name}(${args.join(",")})`);
    act(...args);
  };
  const window: HeldWindow = {
    show: record("show", () => ((state.shown = true), (state.focused = true))),
    showInactive: record("showInactive", () => (state.shown = true)),
    focus: record("focus", () => (state.focused = true)),
    moveTop: record("moveTop"),
    focusOnWebView: record("focusOnWebView", () => (state.focused = true)),
    restore: record("restore", () => (state.shown = true)),
    setOpacity: record("setOpacity", (o: number) => (state.opacity = o)),
    setIgnoreMouseEvents: record("setIgnoreMouseEvents", (i: boolean) => (state.ignoringMouse = i)),
    setFocusable: record("setFocusable", (f: boolean) => (state.focusable = f)),
    setAlwaysOnTop: record("setAlwaysOnTop", (f: boolean) => (state.onTop = f)),
    setFullScreen: record("setFullScreen", (f: boolean) => (state.fullScreen = f)),
    setSimpleFullScreen: record("setSimpleFullScreen", (f: boolean) => (state.fullScreen = f)),
    setKiosk: record("setKiosk", (f: boolean) => (state.fullScreen = f)),
    flashFrame: record("flashFrame"),
    setHiddenInMissionControl: record("setHiddenInMissionControl"),
    setSkipTaskbar: record("setSkipTaskbar"),
    isVisible: () => state.shown,
    getOpacity: () => state.opacity,
  };
  return { window, calls, state };
}

/** Electron's app, shell, dialog and Notification as holdInBackground takes them, recording what reaches them. */
function fakeParts() {
  const reached: string[] = [];
  const listeners = new Map<string, (...args: any[]) => void>();
  const reach = (name: string, answer?: unknown) => (...args: unknown[]) => {
    reached.push(`${name}(${args.map((a) => (typeof a === "object" ? JSON.stringify(a) : String(a))).join(",")})`);
    return answer;
  };
  const parts: BackgroundParts = {
    app: {
      setActivationPolicy: reach("setActivationPolicy"),
      focus: reach("app.focus"),
      show: reach("app.show"),
      hide: reach("app.hide"),
      whenReady: () => Promise.resolve(),
      on: (event: string, listener: (...args: any[]) => void) => listeners.set(event, listener),
      dock: { show: reach("dock.show", Promise.resolve()) as () => Promise<void>, hide: reach("dock.hide"), bounce: reach("dock.bounce", 7) as () => number },
    },
    shell: { openExternal: reach("openExternal", Promise.resolve()) as never, openPath: reach("openPath", Promise.resolve("")) as never, showItemInFolder: reach("showItemInFolder") },
    dialog: Object.fromEntries(["showOpenDialog", "showOpenDialogSync", "showSaveDialog", "showSaveDialogSync", "showMessageBox", "showMessageBoxSync", "showErrorBox", "showCertificateTrustDialog"].map((name) => [name, reach(name)])) as BackgroundParts["dialog"],
    notification: { show: reach("notification.show") },
  };
  return { parts, reached, listeners };
}

test("a held window only ever shows transparent, click-through and unfocused, and nothing raises, focuses or fills the screen with it", () => {
  for (const platform of ["darwin", "win32"] as const) {
    const { window, calls, state } = fakeWindow();
    const log: string[] = [];
    holdWindow(window, platform, (line) => log.push(line));
    window.show();
    assert.deepEqual(calls, ["setOpacity(0)", "setIgnoreMouseEvents(true)", platform === "darwin" ? "setHiddenInMissionControl(true)" : "setSkipTaskbar(true)", "showInactive()"]);
    calls.length = 0;
    window.focus();
    window.focusOnWebView();
    window.moveTop();
    window.restore();
    window.setOpacity(1);
    window.setIgnoreMouseEvents(false);
    window.setFocusable(true);
    window.setAlwaysOnTop(true, "screen-saver");
    window.setFullScreen(true);
    window.setSimpleFullScreen(true);
    window.setKiosk(true);
    window.flashFrame(true);
    assert.deepEqual(state, { shown: true, opacity: 0, focused: false, onTop: false, fullScreen: false, ignoringMouse: true, focusable: true }, platform);
    assert.deepEqual(calls, ["setOpacity(0)", "setIgnoreMouseEvents(true)"], "only opacity 0 and click-through reach the window");
    assert.equal(log.length, 12, "each held-back call says so");
    // Turning these off is let through.
    calls.length = 0;
    window.setFocusable(false);
    window.setAlwaysOnTop(false);
    window.setFullScreen(false);
    assert.deepEqual(calls, ["setFocusable(false)", "setAlwaysOnTop(false)", "setFullScreen(false)"]);
  }
});

test("showInBackground holds the window, so showing it again later, from any code, still keeps it unseen", () => {
  const { window, calls, state } = fakeWindow();
  showInBackground(window, "darwin");
  assert.deepEqual(calls, ["setOpacity(0)", "setIgnoreMouseEvents(true)", "setHiddenInMissionControl(true)", "showInactive()"]);
  window.show();
  window.setOpacity(1);
  window.focus();
  assert.equal(state.opacity, 0);
  assert.equal(state.focused, false);
});

test("a background launch is held back from coming in front by every window, page, dialog, notification, the Dock and the system browser", async () => {
  const { parts, reached, listeners } = fakeParts();
  const log: string[] = [];
  holdInBackground(parts, "darwin", (line) => log.push(line));

  // A window made as Electron makes one by default, shown, is made transparent at once; one made hidden is held for later.
  const { window: shown, state: shownState } = fakeWindow(true, 1);
  listeners.get("browser-window-created")!({}, shown);
  assert.equal(shownState.opacity, 0);
  assert.equal(shownState.ignoringMouse, true);
  const { window: later, state: laterState } = fakeWindow();
  listeners.get("browser-window-created")!({}, later);
  later.show();
  later.focus();
  assert.deepEqual([laterState.shown, laterState.opacity, laterState.focused], [true, 0, false]);

  const contents = { focus: () => reached.push("contents.focus") };
  listeners.get("web-contents-created")!({}, contents);
  contents.focus();

  parts.app.setActivationPolicy("accessory");
  parts.app.setActivationPolicy("regular");
  parts.app.focus({ steal: true });
  parts.app.show();
  await parts.app.dock!.show();
  assert.equal(parts.app.dock!.bounce("critical"), 0);
  parts.notification.show();
  await parts.shell.openExternal("https://checkout.stripe.com/x");
  assert.equal(await parts.shell.openPath("/tmp/x"), "");
  parts.shell.showItemInFolder("/tmp/x");
  assert.deepEqual(await parts.dialog.showSaveDialog({}, { title: "Export your profiles" }), { canceled: true, filePath: "" });
  assert.deepEqual(await parts.dialog.showOpenDialog({ title: "Import profiles" }), { canceled: true, filePaths: [] });
  assert.deepEqual(await parts.dialog.showMessageBox({}, { message: "Sure?", buttons: ["OK", "Cancel"], cancelId: 1 }), { response: 1, checkboxChecked: false });
  assert.equal(parts.dialog.showMessageBoxSync({ message: "Sure?", buttons: ["OK"] }), 0);
  assert.equal(parts.dialog.showSaveDialogSync({}), "");
  assert.equal(parts.dialog.showOpenDialogSync({}), undefined);
  parts.dialog.showErrorBox("Oops", "it broke");
  await parts.dialog.showCertificateTrustDialog({}, {});

  assert.deepEqual(reached, ["setActivationPolicy(accessory)"], "nothing but the accessory policy reaches Electron");
  assert.ok(log.some((line) => line.includes("https://checkout.stripe.com/x")), "the page the browser would have opened is printed");
  assert.ok(log.some((line) => line.includes("Export your profiles")));

  // An app that comes in front anyway hides at once, handing the front back.
  listeners.get("did-become-active")!({});
  assert.deepEqual(reached, ["setActivationPolicy(accessory)", "app.hide()"]);
});

test("keepInBackground makes a Mac launch an accessory app with no Dock icon, and holds it back on every platform", async () => {
  const mac = fakeParts();
  keepInBackground("darwin", mac.parts);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(mac.reached, ["setActivationPolicy(accessory)", "dock.hide()"]);
  assert.ok(mac.listeners.has("browser-window-created") && mac.listeners.has("did-become-active"));
  const windows = fakeParts();
  keepInBackground("win32", windows.parts);
  assert.deepEqual(windows.reached, []);
  assert.ok(windows.listeners.has("browser-window-created") && !windows.listeners.has("did-become-active"));
  windows.parts.app.focus();
  assert.deepEqual(windows.reached, []);
});

test("every window the app makes is made hidden, so none shows before the background guard holds it", () => {
  const dir = path.join(__dirname, "..", "src", "main");
  const files = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts"));
  let made = 0;
  for (const file of files) {
    const source = readFileSync(path.join(dir, file), "utf8");
    for (const match of source.matchAll(/new BrowserWindow\(\{/g)) {
      made++;
      // The options, to their closing brace.
      let depth = 0;
      let end = match.index + match[0].length - 1;
      for (; end < source.length; end++) {
        if (source[end] === "{") depth++;
        else if (source[end] === "}" && --depth === 0) break;
      }
      const options = source.slice(match.index, end);
      assert.match(options, /\bshow: false\b/, `${file}: ${options.split("\n")[0]}`);
    }
    assert.doesNotMatch(source, /new BrowserWindow\((?!\{)/, `${file} makes a window with options this test can't read`);
  }
  assert.ok(made >= 5, `windows found: ${made}`);
});
