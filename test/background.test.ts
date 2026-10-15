// Which launches run in the background (src/main/background.ts): every one a script makes, and
// never the user's own.
import assert from "node:assert/strict";
import { test } from "node:test";
import { inBackground } from "../src/main/background";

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

test("PQ_BACKGROUND=1 puts any launch in the background, and PQ_BACKGROUND=0 opens any as usual", () => {
  assert.equal(inBackground(app, { PQ_BACKGROUND: "1" }), true);
  assert.equal(inBackground([...app, "--isolated", "--test-run", "x"], { PQ_BACKGROUND: "0" }), false);
});

test("a flag is matched whole, not as part of a site's name or another flag", () => {
  assert.equal(inBackground([...app, "--profile", "--isolated-ish"], {}), false);
  assert.equal(inBackground([...app, "--yolo-like"], {}), false);
});
