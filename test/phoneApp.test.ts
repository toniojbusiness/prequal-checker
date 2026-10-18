// The phone app as it is published (scripts/phone-app.mjs): its page loads only its own files, its
// Content-Security-Policy naming them and the API, Cognito and the relay alone; its script and
// styles named by their hash, kept a year, the rest a minute; its manifest an installable app's;
// its icons PNGs of the sizes iOS and Android ask for; and its worker keeping every file. Run in
// plain Node, as npm run phone-app runs it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const out = mkdtempSync(path.join(tmpdir(), "pq-phone-app-"));
const endpoints = { environment: "staging", apiUrl: "https://abc.execute-api.us-east-1.amazonaws.com", region: "us-east-1", userPoolId: "us-east-1_Pool", clientId: "phoneclient", relayUrl: "wss://rel.execute-api.us-east-1.amazonaws.com/live", downloadsUrl: "https://d.cloudfront.net" };
const script = path.resolve("scripts/phone-app.mjs");
const code = `import(${JSON.stringify(script)}).then(async (p) => { const built = await p.buildPhoneApp(${JSON.stringify(endpoints)}, ${JSON.stringify(out)}); console.log(JSON.stringify({ files: built.files.map((f) => ({ name: f.name, type: f.type, cache: f.cache, bytes: f.bytes.length })), version: built.version })); })`;
const built = JSON.parse(execFileSync(process.execPath, ["-e", code], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })) as { files: Array<{ name: string; type: string; cache: string; bytes: number }>; version: string };
const file = (name: string) => readFileSync(path.join(out, name));
const html = file("index.html").toString();

test("the page loads its own files alone, and talks only to the API, Cognito and the relay", () => {
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html)?.[1] ?? "";
  assert.equal(csp, "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src https://abc.execute-api.us-east-1.amazonaws.com https://cognito-idp.us-east-1.amazonaws.com wss://rel.execute-api.us-east-1.amazonaws.com; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'");
  assert.doesNotMatch(html, /<script>|\sstyle=|\son[a-z]+=|https?:\/\/(?!abc\.|cognito-idp)/i);
  const scriptName = /<script src="(app-[0-9a-f]{12}\.js)"><\/script>/.exec(html)?.[1];
  const stylesName = /<link rel="stylesheet" href="(styles-[0-9a-f]{12}\.css)">/.exec(html)?.[1];
  assert.ok(scriptName && stylesName);
  // Built with its environment's endpoints and the phone app's client, nothing secret.
  const js = file(scriptName).toString();
  assert.ok(js.includes("phoneclient") && js.includes("us-east-1_Pool") && js.includes("abc.execute-api"));
  assert.match(html, /<title>OneProfile \(staging\)<\/title>/);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">/);
});

test("its script and styles are named by their hash and kept a year; the page, worker, manifest and icons a minute", () => {
  for (const f of built.files) {
    assert.equal(f.cache, /^(app|styles)-[0-9a-f]{12}\./.test(f.name) ? "public, max-age=31536000, immutable" : "public, max-age=60", f.name);
  }
  const types = Object.fromEntries(built.files.map((f) => [f.name, f.type]));
  assert.equal(types["sw.js"], "text/javascript; charset=utf-8");
  assert.equal(types["manifest.webmanifest"], "application/manifest+json");
});

test("it installs as an app: standalone, its icons any-purpose and maskable, and iOS's home screen icon", () => {
  const manifest = JSON.parse(file("manifest.webmanifest").toString());
  assert.deepEqual([manifest.display, manifest.start_url, manifest.scope, manifest.short_name], ["standalone", "./", "./", "OneProfile"]);
  assert.deepEqual(manifest.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes} ${i.purpose}`), ["192x192 any", "512x512 any", "512x512 maskable"]);
  assert.match(html, /<link rel="apple-touch-icon" href="apple-touch-icon.png">/);
  for (const [name, size] of [["icon-192.png", 192], ["icon-512.png", 512], ["icon-maskable-512.png", 512], ["apple-touch-icon.png", 180]] as const) {
    const png = file(name);
    assert.equal(png.subarray(1, 4).toString(), "PNG", name);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [size, size], name);
  }
});

test("the worker keeps every file, under the version of them all", () => {
  const worker = file("sw.js").toString();
  for (const f of built.files.filter((f) => f.name !== "sw.js")) assert.ok(worker.includes(JSON.stringify(f.name)), f.name);
  assert.ok(worker.includes(built.version));
});
