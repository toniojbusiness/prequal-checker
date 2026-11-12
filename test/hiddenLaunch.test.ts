// What the guarded launcher (scripts/hidden-launch.mjs, scripts/hiddenLaunch.mts) takes as the app
// showing itself, and how it launches it: decided from the screen's window list and the process
// table as given here, with no app launched (the last check looks at the real screen, for a
// process with no window).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";
import { guardLaunch, hiddenArgs, hiddenEnv, killTree, parsePs, processTree, type ScreenLook, type ScreenWindow, seenWindows, shownItself, treeNow } from "../scripts/hiddenLaunch.mts";

const APP = 500;
const window = (over: Partial<ScreenWindow>): ScreenWindow => ({ pid: APP, owner: "Electron", name: "", alpha: 0, layer: 0, onscreen: true, x: 221, y: 41, width: 1291, height: 900, ...over });
const look = (windows: ScreenWindow[], front: number | null = 96902): ScreenLook => ({ windows, front });

test("the app's process tree is the app and every process under it, however deep, and none beside it", () => {
  const rows = parsePs(["  1     0", "500   400", "501   500", "502   500", "610   501", "700   400", "  garbage", ""].join("\n"));
  assert.deepEqual(rows.length, 6);
  assert.deepEqual([...processTree(APP, rows)].sort(), [500, 501, 502, 610]);
  assert.deepEqual([...processTree(999, rows)], [999], "a process ps doesn't list yet is its own tree");
});

test("a background launch's transparent window, a hidden one, a 1x1 one or one at another layer is not the app showing itself", () => {
  const tree = new Set([APP, 501]);
  const quiet = look([
    window({}),
    window({ alpha: 1, onscreen: false }),
    window({ alpha: 1, width: 1, height: 1 }),
    window({ alpha: 1, layer: 25 }),
    // Another app's windows, the user's own OneProfile among them, are none of the launcher's business.
    window({ pid: 96902, owner: "OneProfile", alpha: 1 }),
  ]);
  assert.deepEqual(seenWindows(quiet, tree), []);
  assert.equal(shownItself(quiet, tree), null);
});

test("a window of the app's tree a person could see, or the app in front, is the app showing itself, said for a person", () => {
  const tree = new Set([APP, 501]);
  const seen = shownItself(look([window({ alpha: 1, name: "OneProfile" })]), tree);
  assert.equal(seen, `a window of Electron (pid 500) "OneProfile" at 221,41 1291x900, opacity 1`);
  assert.match(shownItself(look([window({ pid: 501, alpha: 0.4 })]), tree)!, /pid 501.*opacity 0\.4/, "a window of a process under the app counts, at any opacity above 0");
  assert.equal(shownItself(look([window({})], APP), tree), "the app (pid 500) came in front");
  assert.equal(shownItself(look([window({ alpha: 1 })], 501), tree)!.split("; ").length, 2, "both are said");
});

test("a hidden launch is in the background whatever the caller's environment says, with a mock keychain and the caller's arguments", () => {
  assert.equal(hiddenEnv({ PQ_BACKGROUND: "0", HOME: "/h" }).PQ_BACKGROUND, "1");
  assert.equal(hiddenEnv({}).PQ_BACKGROUND, "1");
  assert.equal(hiddenEnv({ HOME: "/h" }).HOME, "/h");
  assert.deepEqual(hiddenArgs("/app", ["--test-run", "x", "--test-mode"]), ["/app", "--use-mock-keychain", "--test-run", "x", "--test-mode"]);
  assert.deepEqual(hiddenArgs("/app", ["--use-mock-keychain", "--snapshot", "/s"]), ["/app", "--use-mock-keychain", "--snapshot", "/s"], "given once");
});

test("killing the tree kills the app's process group and every process under it", async () => {
  // A stand-in for the app: a shell, leading its own group, with a child of its own.
  const app = spawn("/bin/sh", ["-c", "sleep 30 & sleep 30; wait"], { detached: true, stdio: "ignore" });
  await new Promise((resolve) => setTimeout(resolve, 300));
  const tree = await treeNow(app.pid!);
  assert.equal(tree.size, 3, `the shell and its two sleeps: ${[...tree].join(", ")}`);
  const ended = new Promise((resolve) => app.once("exit", resolve));
  killTree(app.pid!, tree);
  await ended;
  await new Promise((resolve) => setTimeout(resolve, 100));
  for (const pid of tree) assert.throws(() => process.kill(pid, 0), `pid ${pid} is gone`);
});

test("on a Mac the guard looks at the real screen before the app starts, and a process with no window never fires it", { skip: process.platform !== "darwin" && "only macOS has a window server to ask" }, async () => {
  const fired: string[] = [];
  const guard = guardLaunch((what) => fired.push(what), 50);
  await guard.ready;
  const app = spawn("sleep", ["1"], { detached: true, stdio: "ignore" });
  guard.watch(app.pid!);
  await new Promise((resolve) => app.once("exit", resolve));
  guard.stop();
  assert.deepEqual(fired, []);
});
