// The download page (scripts/download-page.mjs): that it links the installers' latest names and reads
// each version from its update feed, so nothing on it goes stale; that it says how to open an app
// Apple and Microsoft don't know; and that it loads nothing from anywhere. Run in plain Node, as npm
// run download-page runs it.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";

/** `expression` evaluated with download-page.mjs's exports in scope, in plain Node. */
function page(expression: string): unknown {
  const script = path.resolve("scripts/download-page.mjs");
  const code = `import(${JSON.stringify(script)}).then((p) => console.log(JSON.stringify((${expression})(p))))`;
  return JSON.parse(execFileSync(process.execPath, ["-e", code], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
}

const { html, name } = page(`(p) => ({ html: p.render(), name: p.PAGE })`) as { html: string; name: string };

test("it is the distribution's root object, as lib/distribution.ts serves it", () => {
  assert.equal(name, "index.html");
});

test("each button downloads its platform's newest installer and shows the version its update feed names, never one written into the page", () => {
  assert.match(html, /<a class="download" href="releases\/OneProfile-latest-mac-universal\.dmg"><strong>Download for Mac<\/strong>/);
  assert.match(html, /<a class="download" href="releases\/OneProfile-latest-win-x64\.exe"><strong>Download for Windows<\/strong>/);
  assert.match(html, /<span data-feed="releases\/latest-mac\.yml">Latest version<\/span>/);
  assert.match(html, /<span data-feed="releases\/latest\.yml">Latest version<\/span>/);
  assert.doesNotMatch(html, /\d+\.\d+\.\d+/, "no version in the page itself");
});

test("its script reads a feed's version as electron-builder writes it, and nothing else", () => {
  const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1] ?? "";
  const pattern = new RegExp(/\/(\^version:.*\$)\/m/.exec(script)?.[1] ?? "^$", "m");
  assert.equal(pattern.exec("version: 1.3.7\nfiles:\n  - url: OneProfile-1.3.7-win-x64.exe\n")?.[1], "1.3.7");
  assert.equal(pattern.exec("version: '1.4.0'\n")?.[1], "1.4.0");
  assert.equal(pattern.exec("<Error>AccessDenied</Error>"), null, "a refused feed leaves Latest version");
  assert.equal(pattern.exec('version: 1.3.7<img src=x>\n'), null, "only a version is shown");
});

test("it says how to get past each system's warning, and links the terms and privacy policy", () => {
  assert.match(html, /<h1>Download OneProfile<\/h1>/);
  assert.match(html, /click <strong>Done<\/strong>, not Move to Trash/);
  assert.match(html, /<strong>System Settings &gt; Privacy &amp; Security<\/strong>/);
  assert.match(html, /<strong>Open Anyway<\/strong>/);
  assert.match(html, /<strong>Always Allow<\/strong>/);
  assert.match(html, /choose <strong>Keep<\/strong>/);
  assert.match(html, /click <strong>More info<\/strong>, then <strong>Run anyway<\/strong>/);
  assert.match(html, /<a href="legal\/terms-of-service\.html">Terms of Service<\/a>/);
  assert.match(html, /<a href="legal\/privacy-policy\.html">Privacy Policy<\/a>/);
});

test("it loads nothing from anywhere: its style and script inline, pinned by their hashes, and it talks to its own origin alone", () => {
  // Telegram's links are plain links, opened in a new tab without the page as their opener: nothing else leaves the page.
  const telegram = [...html.matchAll(/<a href="(https:\/\/[^"]*)"([^>]*)>([^<]*)<\/a>/g)].map(([, href, attributes, text]) => [href, attributes, text]);
  assert.deepEqual(telegram, [
    ["https://t.me/+A3qY5fmFPKExNWM5", ' target="_blank" rel="noopener noreferrer"', "Join the community group"],
    ["https://t.me/cpnclarityhub", ' target="_blank" rel="noopener noreferrer"', "Follow updates on Telegram"],
  ]);
  assert.doesNotMatch(html.replace(/<link rel="icon" href="data:[^"]*">/, "").replace(/<a href="https:\/\/t\.me\/[^"]*"/g, ""), /<link|<img|src=|https?:\/\//);
  const style = /<style>([\s\S]*)<\/style>/.exec(html)?.[1] ?? "";
  const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1] ?? "";
  const hash = (text: string) => createHash("sha256").update(text).digest("base64");
  assert.ok(html.includes(`content="default-src 'none'; style-src 'sha256-${hash(style)}'; script-src 'sha256-${hash(script)}'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'"`));
  assert.doesNotMatch(html, /—/, "no em dash");
});
