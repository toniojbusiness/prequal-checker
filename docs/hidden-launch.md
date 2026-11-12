# Launching the app without being seen

Agents launch the app on a Mac someone is working on. A launch must never show a window or take
the front, so agents launch it one way only:

```
node build.mjs
node scripts/hidden-launch.mjs [--home <dir>] [--time-limit <s>] [--evidence <file>] -- <app args>
```

For example `node scripts/hidden-launch.mjs --home /tmp/pq-home -- --snapshot /tmp/pq-shots`, or
`node scripts/hidden-launch.mjs --home /tmp/pq-home -- --test-run <id> --test-mode`.

- It starts the checkout's built app (`dist/`) with `PQ_BACKGROUND=1`, whatever the caller's
  environment says, `--use-mock-keychain`, so no keychain dialog can ask, and the arguments after `--`.
- While the app runs it looks at the screen ten times a second (`scripts/hiddenLaunch.mts`): a window
  of the app's process tree that a person could see (on screen, opacity above 0, the normal window
  layer, bigger than 1x1), or the app in front, and it kills the whole tree at once, prints
  `GUARD FIRED: <what appeared>` (and writes it to `--evidence`), and exits 3. If that happens, stop
  launching and report it.
- It kills the tree too when it is stopped itself (Ctrl-C, `kill`, an alarm) or at `--time-limit`
  (exit 124), so no app is left behind it. Otherwise it exits with the app's exit code.
- `--home <dir>` gives the app its own HOME, so its userData is that folder's and the real profiles
  are never touched. The mock keychain can't read profiles the real keychain's key encrypted, so a
  run that needs a profile needs one saved in that home.

Never launch the app any other way on a shared Mac: not `electron .` or `npx electron .` directly,
not the packaged `.app`, not `open`, and never `PQ_BACKGROUND=0` (which on a Mac no longer brings a
script's launch in front anyway).

## What keeps a launch in the background

`src/main/background.ts`: a launch with a script's flag (`--test-run`, `--snapshot`,
`--remote-debugging-port`, ...) or `PQ_BACKGROUND=1` is an accessory app (no Dock icon, no Cmd-Tab
entry, never activated), and `keepInBackground()` holds it back from everything that would come in
front, in one place: each window only ever shows transparent, click-through and unfocused; focus,
raising, full screen, the app's focus and activation, the Dock, notifications, native dialogs
(answered as cancelled) and the system browser (the URL is printed instead) do nothing but print a
`BACKGROUND` line on stderr. Every window the app makes is made with `show: false`
(test/background.test.ts checks it). The e2e suites use the same: each suite's own Electron calls
`keepInBackground()`, and every app they launch gets `--use-mock-keychain` and the same screen
guard, and `PQ_BACKGROUND=1` (test/appDriver.ts; test/background.e2e.ts leaves it out, to check
that the script's flag alone keeps the app in the background).
