// The one way an agent launches the app on a Mac someone is working on: it can never be seen.
//
//   node build.mjs && node scripts/hidden-launch.mjs [--home <dir>] [--time-limit <s>] [--evidence <file>] -- <app args>
//
//   node scripts/hidden-launch.mjs -- --test-run target-signup --test-mode
//   node scripts/hidden-launch.mjs --home /tmp/pq-home -- --snapshot /tmp/pq-shots
//
// It starts the checkout's built app (dist/, from `node build.mjs`) in the background
// (PQ_BACKGROUND=1, whatever the caller's environment says) with --use-mock-keychain and the
// arguments after `--`, and watches the screen while it runs (scripts/hiddenLaunch.mts). If any
// window of the app's process tree can be seen, or the app comes in front, it kills the whole tree
// at once, says what appeared (and writes it to --evidence), and exits 3. It also kills the tree
// when it is itself stopped (Ctrl-C, kill, an alarm) or at --time-limit (exit 124), so no app is
// left running behind it. Otherwise it exits with the app's own exit code.
//
// --home <dir> runs the app with HOME (and CFFIXED_USER_HOME) there, so its userData is that
// folder's. See docs/hidden-launch.md.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { guardLaunch, hiddenArgs, hiddenEnv, killTree, treeNow } from "./hiddenLaunch.mts";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const split = argv.indexOf("--");
const own = split < 0 ? argv : argv.slice(0, split);
const appArgs = split < 0 ? [] : argv.slice(split + 1);
const option = (name) => (own.includes(name) ? own[own.indexOf(name) + 1] : undefined);
const fail = (message, code = 2) => {
  console.error(`hidden-launch: ${message}`);
  process.exit(code);
};

const OWN = ["--home", "--time-limit", "--evidence"];
if (split < 0 || appArgs.length === 0 || own.some((arg, i) => !(OWN.includes(arg) || OWN.includes(own[i - 1])))) {
  fail("usage: node scripts/hidden-launch.mjs [--home <dir>] [--time-limit <s>] [--evidence <file>] -- <app args>");
}
if (!existsSync(path.join(root, "dist", "main.js"))) fail("no built app: run `node build.mjs` first");
const home = option("--home");
const limitS = option("--time-limit") === undefined ? null : Number(option("--time-limit"));
if (limitS !== null && !(limitS > 0)) fail("--time-limit takes a number of seconds");
const evidence = option("--evidence");

const env = hiddenEnv(process.env);
if (process.env.PQ_BACKGROUND === "0") console.error("hidden-launch: PQ_BACKGROUND=0 ignored: the launch is in the background");
if (home) {
  mkdirSync(home, { recursive: true });
  env.HOME = path.resolve(home);
  env.CFFIXED_USER_HOME = path.resolve(home);
}
// The app itself, not its launcher (node_modules/.bin/electron), so the window owner is the
// process watched and the app ends itself if this process dies (src/main/startup.ts).
const electron = createRequire(import.meta.url)("electron");
const args = hiddenArgs(root, appArgs);

let child = null;
let exiting = false;
const end = async (code, message) => {
  if (exiting) return;
  exiting = true;
  if (message) console.error(`hidden-launch: ${message}`);
  if (child?.pid !== undefined) killTree(child.pid, await treeNow(child.pid));
  process.exit(code);
};
for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129], ["SIGALRM", 142]]) {
  process.on(signal, () => void end(code, `stopped by ${signal}: the app's processes are killed`));
}

const shown = (what) => {
  console.error(`hidden-launch: GUARD FIRED: ${what}. The app's whole process tree was killed.`);
  if (evidence) writeFileSync(evidence, JSON.stringify({ at: new Date().toISOString(), args, what }, null, 2) + "\n");
  void end(3);
};
// The watcher looks at the screen once before the app starts, so it sees even the app's first window.
const guard = guardLaunch(shown);
try {
  await guard.ready;
} catch (err) {
  fail(`can't watch the screen, so the app isn't started: ${err.message}`);
}
child = spawn(electron, args, { cwd: root, env, stdio: "inherit", detached: true });
if (child.pid !== undefined) guard.watch(child.pid);
child.on("error", (err) => void end(2, `the app didn't start: ${err.message}`));
child.on("exit", (code, signal) => {
  guard.stop();
  void end(code ?? (signal ? 128 : 1));
});
if (limitS !== null) setTimeout(() => void end(124, `--time-limit ${limitS} s reached: the app's processes are killed`), limitS * 1000).unref();
