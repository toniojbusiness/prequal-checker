// What the app does differently on Windows, simulated here on macOS: Windows paths (path.win32)
// and process.platform given as "win32". A real Windows run still checks what these can't (see
// the Windows checklist in docs/windows.md).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { chromiumSwitches, keepInBackground, showInBackground } from "../src/main/background";
import { endRunFolder, makeRunFolder } from "../src/main/isolated";
import { parentWatch } from "../src/main/parent";
import { copyProfiles } from "../src/main/profiles";
import { untrusted } from "../src/main/siteBundles";

async function withTemp(body: (temp: string) => Promise<void>): Promise<void> {
  const temp = mkdtempSync(path.join(tmpdir(), "pq-windows-"));
  try {
    await body(temp);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

test("a spool job's built sites load from the home folder on Windows, in any case, with no Unix owner or mode to check", () => {
  const home = "C:\\Users\\Sam";
  const noStat = () => {
    throw new Error("Windows has no owner or mode to read");
  };
  assert.equal(untrusted("C:\\Users\\Sam\\work\\pq\\dist\\sites.js", home, noStat, "win32"), null);
  assert.equal(untrusted("c:\\users\\sam\\work\\pq\\dist\\sites.js", home, noStat, "win32"), null, "the same folder in another case");
  for (const outside of ["C:\\Users\\Sammy\\pq\\dist\\sites.js", "C:\\Users\\Other\\pq\\dist\\sites.js", "D:\\Users\\Sam\\pq\\dist\\sites.js", "C:\\Users\\Sam"]) {
    assert.match(untrusted(outside, home, noStat, "win32") ?? "", /outside the home folder/, outside);
  }
  // macOS as before: in the home folder, and the file and its folder this user's and no one else's to write.
  const mine = () => ({ uid: 501, mode: 0o100644 });
  assert.equal(untrusted("/Users/sam/pq/dist/sites.js", "/Users/sam", mine, "darwin", 501), null);
  assert.match(untrusted("/Users/SAM/pq/dist/sites.js", "/Users/sam", mine, "darwin", 501) ?? "", /outside the home folder/);
  assert.match(untrusted("/Users/sam/pq/dist/sites.js", "/Users/sam", () => ({ uid: 502, mode: 0o100644 }), "darwin", 501) ?? "", /isn't this user's/);
  assert.match(untrusted("/Users/sam/pq/dist/sites.js", "/Users/sam", () => ({ uid: 501, mode: 0o100666 }), "darwin", 501) ?? "", /written by other users/);
});

test("the app ends once the process that started it has, on Windows by asking whether that process still runs", () => {
  // Windows keeps the ppid of a process whose parent is gone, so the ppid can't tell.
  let running = true;
  const gone = parentWatch("win32", 4321, false, () => 4321, (pid) => pid === 4321 && running);
  assert.ok(gone);
  assert.equal(gone(), false);
  running = false;
  assert.equal(gone(), true);
  assert.equal(parentWatch("win32", 4321, true), null, "the packaged app, opened from Explorer, isn't watched");
  // macOS: the ppid changes to launchd's once the parent is gone.
  let ppid = 4321;
  const macGone = parentWatch("darwin", 4321, false, () => ppid, () => true);
  assert.equal(macGone!(), false);
  ppid = 1;
  assert.equal(macGone!(), true);
  assert.equal(parentWatch("darwin", 1, false), null, "an app launchd started isn't watched");
});

test("a background launch on Windows keeps off the taskbar, shows unfocused, and its windows paint while covered", () => {
  const recorder = () => {
    const calls: string[] = [];
    const window = new Proxy({} as Record<string | symbol, unknown>, { get: (target, name) => target[name] ?? ((...args: unknown[]) => void calls.push(`${String(name)}(${args.join(",")})`)) });
    return { calls, window: window as unknown as Electron.BrowserWindow };
  };
  const onWindows = recorder();
  showInBackground(onWindows.window, "win32");
  assert.deepEqual(onWindows.calls, ["setOpacity(0)", "setIgnoreMouseEvents(true)", "setSkipTaskbar(true)", "showInactive()"]);
  const onMac = recorder();
  showInBackground(onMac.window, "darwin");
  assert.deepEqual(onMac.calls, ["setOpacity(0)", "setIgnoreMouseEvents(true)", "setHiddenInMissionControl(true)", "showInactive()"]);
  // macOS's activation policy and Dock aren't there to set on Windows.
  const policies: string[] = [];
  const nothing = () => undefined;
  keepInBackground("win32", {
    app: { setActivationPolicy: (policy) => void policies.push(policy), focus: nothing, show: nothing, hide: nothing, whenReady: () => Promise.resolve(), on: nothing },
    shell: { openExternal: async () => {}, openPath: async () => "", showItemInFolder: nothing },
    dialog: { showOpenDialog: nothing, showOpenDialogSync: nothing, showSaveDialog: nothing, showSaveDialogSync: nothing, showMessageBox: nothing, showMessageBoxSync: nothing, showErrorBox: nothing, showCertificateTrustDialog: nothing },
    notification: { show: nothing },
  });
  assert.deepEqual(policies, []);
  assert.deepEqual(chromiumSwitches("win32"), [["disable-features", "CalculateNativeWinOcclusion"]]);
  assert.deepEqual(chromiumSwitches("darwin"), []);
});

// Windows PowerShell does it (isolated.ts windowsCleaner), which only Windows has: the Windows
// installer workflow runs this cleaner on a real Windows runner (test/windows/cleaner.mjs).
test("on Windows an isolated run's folder is emptied by a process of its own once the run's process has ended", { skip: process.platform !== "win32" && "Windows PowerShell runs only on Windows" }, async () => {
  await withTemp(async (temp) => {
    const dir = makeRunFolder(temp, "prequal-isolated-");
    for (const sub of ["Partitions/abc/Cache", "page-shapes/chase/1"]) mkdirSync(path.join(dir, sub), { recursive: true });
    writeFileSync(path.join(dir, "profiles.bin"), "secret");
    const snapshot = makeRunFolder(temp, "prequal-snapshot-");
    // The run's process, standing in for this one, which outlives the test.
    const run = spawn(process.execPath, ["-e", "setTimeout(() => {}, 600)"], { stdio: "ignore" });
    endRunFolder(dir, false, true, "win32", run.pid!);
    endRunFolder(snapshot, true, true, "win32", run.pid!);
    assert.ok(existsSync(path.join(dir, "profiles.bin")), "nothing is removed while the run's process runs: Windows won't remove its open files");
    await new Promise((resolve) => run.on("exit", resolve));
    for (let waited = 0; (readdirSync(dir).length > 1 || existsSync(snapshot)) && waited < 10_000; waited += 100) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(readdirSync(dir), ["page-shapes"]);
    assert.equal(existsSync(snapshot), false);
  });
});

test("an --isolated run on Windows takes the key its profile copies are encrypted with, and nothing else of Chromium's state", async () => {
  await withTemp(async (temp) => {
    const real = path.join(temp, "real");
    mkdirSync(path.join(real, "profiles", "p1"), { recursive: true });
    writeFileSync(path.join(real, "profiles.bin"), "encrypted list");
    writeFileSync(path.join(real, "profiles", "p1", "profile.bin"), "encrypted profile");
    const osCrypt = { encrypted_key: "RFBBUEk=", audit_enabled: true };
    writeFileSync(path.join(real, "Local State"), JSON.stringify({ os_crypt: osCrypt, browser: { last_known_google_url: "x" }, hardware_acceleration_mode_previous: true }));
    const windows = path.join(temp, "windows");
    const mac = path.join(temp, "mac");
    mkdirSync(windows);
    mkdirSync(mac);
    copyProfiles(real, windows, "win32");
    copyProfiles(real, mac, "darwin");
    assert.deepEqual(JSON.parse(readFileSync(path.join(windows, "Local State"), "utf8")), { os_crypt: osCrypt });
    assert.equal(readFileSync(path.join(windows, "profiles", "p1", "profile.bin"), "utf8"), "encrypted profile");
    assert.equal(existsSync(path.join(mac, "Local State")), false, "macOS keeps the key in the Keychain");
    assert.equal(readFileSync(path.join(mac, "profiles.bin"), "utf8"), "encrypted list");
  });
});
