import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { build } from "esbuild";
import { stackOutputs } from "./backend.mjs";

/**
 * Builds the phone app (src/phone/, docs/aws-architecture.md "The phone companion, as built") for
 * PQ_ENV (dev by default) and publishes it to that environment's downloads bucket, which its
 * CloudFront distribution serves at
 *
 *   <downloadsUrl>/phone/
 *
 * the address the computer's pairing QR code holds. Its config (the API, the user pool, the phone
 * app's client and the relay, public identifiers all) comes from the stack's outputs, read with the
 * AWS CLI and the credentials at hand (the deployer's in CI), so the app is always its stack's.
 *
 *   PQ_ENV=dev npm run phone-app [-- --dry-run]
 *
 * --dry-run  Builds into release/phone/ with placeholder endpoints and lists what it would upload, touching no AWS.
 *
 * The page loads only its own files, its Content-Security-Policy naming them and the three places it
 * talks to: the API, Cognito's user pool API and the relay. Its icons are drawn here (the app's mark,
 * src/renderer/logo.ts), so the repository holds no image.
 */

const root = fileURLToPath(new URL("..", import.meta.url));

/** Where the app goes in the bucket, and under the downloads URL. */
export const PHONE = "phone";

/** The page, its worker and manifest: asked for again at once after a publish (CloudFront keeps them a minute at most). */
const FRESH = "public, max-age=60";
/** Its script and styles, named by their hash: kept a year. */
const KEPT = "public, max-age=31536000, immutable";

/** OneProfile's blue, the desktop app's --accent-bg. */
const ACCENT = [0x24, 0x59, 0xd6];

/** The mark's shapes, in its 48-unit square (src/renderer/logo.ts): the head, and the shoulders' and lines' strokes, 3 wide with round ends. */
function markShapes() {
  const bezier = (p0, p1, p2, p3, steps = 24) => Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const u = 1 - t;
    return [u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]];
  });
  // M10 34 c1.2-5 4.4-7.5 8-7.5 s6.8 2.5 8 7.5
  const shoulders = [...bezier([10, 34], [11.2, 29], [14.4, 26.5], [18, 26.5]), ...bezier([18, 26.5], [21.6, 26.5], [24.8, 29], [26, 34]).slice(1)];
  return { head: { x: 18, y: 20, r: 5 }, strokes: [shoulders, [[29, 18], [39, 18]], [[29, 24], [39, 24]], [[29, 30], [35, 30]]], width: 3 };
}

function distanceToSegment(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * The app's icon, `size` pixels square: the mark in white on the blue tile, smoothed (16 samples a
 * pixel). `full`: the tile fills the square and the mark sits in its middle 80%, as a maskable icon
 * and iOS's home screen icon want (they round it themselves); else the tile's own rounded corners.
 */
function icon(size, full) {
  const { head, strokes, width } = markShapes();
  const inset = full ? 0.1 : 0;
  const unit = (size * (1 - 2 * inset)) / 48;
  const offset = size * inset;
  const pixels = Buffer.alloc(size * size * 4);
  const samples = 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let tile = 0;
      let mark = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const px = x + (sx + 0.5) / samples;
          const py = y + (sy + 0.5) / samples;
          // The tile: the whole square, or a rounded one of radius 12 units.
          let inTile = true;
          if (!full) {
            const r = 12 * (size / 48);
            const cx = Math.min(Math.max(px, r), size - r);
            const cy = Math.min(Math.max(py, r), size - r);
            inTile = Math.hypot(px - cx, py - cy) <= r;
          }
          if (!inTile) continue;
          tile++;
          const ux = (px - offset) / unit;
          const uy = (py - offset) / unit;
          const inMark = Math.hypot(ux - head.x, uy - head.y) <= head.r || strokes.some((line) => line.some((point, i) => i > 0 && distanceToSegment(ux, uy, line[i - 1], point) <= width / 2));
          if (inMark) mark++;
        }
      }
      const at = (y * size + x) * 4;
      const n = samples * samples;
      const white = tile ? mark / tile : 0;
      for (let c = 0; c < 3; c++) pixels[at + c] = Math.round(ACCENT[c] * (1 - white) + 255 * white);
      pixels[at + 3] = Math.round((tile / n) * 255);
    }
  }
  return png(size, pixels);
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** An RGBA PNG of `pixels`, `size` square. */
function png(size, pixels) {
  const chunk = (type, data) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, "ascii");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])), 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) pixels.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

/** The environment's endpoints, from its stack's outputs: or placeholders, for a dry run. */
function endpointsFor(env, dryRun) {
  if (dryRun) return { environment: env, apiUrl: "https://api.example.invalid", region: "us-east-1", userPoolId: "us-east-1_Example", clientId: "example", relayUrl: "wss://relay.example.invalid/live", downloadsUrl: "https://downloads.example.invalid", bucket: null };
  const outputs = stackOutputs(env);
  for (const name of ["ApiUrl", "Region", "UserPoolId", "PhoneClientId", "RelayUrl", "DownloadsUrl", "DownloadsBucketName"]) {
    if (!outputs[name]) throw new Error(`PrequalChecker-${env} has no ${name} output: deploy it first (docs/deployment.md)`);
  }
  return {
    environment: env,
    apiUrl: outputs.ApiUrl.replace(/\/+$/, ""),
    region: outputs.Region,
    userPoolId: outputs.UserPoolId,
    clientId: outputs.PhoneClientId,
    relayUrl: outputs.RelayUrl,
    downloadsUrl: outputs.DownloadsUrl.replace(/\/+$/, ""),
    bucket: outputs.DownloadsBucketName,
  };
}

/** The page's Content-Security-Policy: its own files, and the API, Cognito's user pool API and the relay to talk to. */
export function contentSecurityPolicy({ apiUrl, region, relayUrl }) {
  const relay = new URL(relayUrl);
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    `connect-src ${new URL(apiUrl).origin} https://cognito-idp.${region}.amazonaws.com ${relay.protocol}//${relay.host}`,
    "manifest-src 'self'",
    "worker-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

const short = (bytes) => createHash("sha256").update(bytes).digest("hex").slice(0, 12);

/** Builds the app into `out` for `endpoints`: each file's name, bytes, type and caching. */
export async function buildPhoneApp(endpoints, out = path.join(root, "release", PHONE)) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const config = { environment: endpoints.environment, apiUrl: endpoints.apiUrl, region: endpoints.region, userPoolId: endpoints.userPoolId, clientId: endpoints.clientId };
  const common = { bundle: true, minify: true, target: "es2022", platform: "browser", format: "iife", write: false, logLevel: "warning", legalComments: "none" };
  const [script] = (await build({ ...common, entryPoints: [path.join(root, "src/phone/app.ts")], define: { __PHONE_CONFIG__: JSON.stringify(config) } })).outputFiles;
  const styles = readFileSync(path.join(root, "src/phone/styles.css"));
  const files = [];
  const add = (name, bytes, type, cache) => files.push({ name, bytes: Buffer.from(bytes), type, cache });
  const scriptName = `app-${short(script.contents)}.js`;
  const stylesName = `styles-${short(styles)}.css`;
  add(scriptName, script.contents, "text/javascript; charset=utf-8", KEPT);
  add(stylesName, styles, "text/css; charset=utf-8", KEPT);
  const title = endpoints.environment === "prod" ? "OneProfile" : `OneProfile (${endpoints.environment})`;
  add("icon-192.png", icon(192, false), "image/png", FRESH);
  add("icon-512.png", icon(512, false), "image/png", FRESH);
  add("icon-maskable-512.png", icon(512, true), "image/png", FRESH);
  add("apple-touch-icon.png", icon(180, true), "image/png", FRESH);
  const manifest = {
    name: title,
    short_name: "OneProfile",
    description: "Watch and start your computer's OneProfile runs from your phone.",
    id: "./",
    start_url: "./",
    scope: "./",
    display: "standalone",
    background_color: "#f6f7f9",
    theme_color: "#2459d6",
    icons: [
      { src: "icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  add("manifest.webmanifest", JSON.stringify(manifest, null, 2), "application/manifest+json", FRESH);
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(endpoints)}">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" content="#2459d6">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="OneProfile">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<title>${title}</title>
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icon-192.png">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<link rel="stylesheet" href="${stylesName}">
</head>
<body>
<div id="app" class="app"><p class="loading">Opening OneProfile…</p></div>
<script src="${scriptName}"></script>
</body>
</html>
`;
  add("index.html", html, "text/html; charset=utf-8", FRESH);
  // The worker last: it keeps every file above, by name, under a version of them all.
  const version = short(Buffer.concat(files.map((f) => f.bytes)));
  const cached = ["./", ...files.map((f) => f.name)];
  const [worker] = (await build({ ...common, entryPoints: [path.join(root, "src/phone/sw.ts")], define: { __PHONE_FILES__: JSON.stringify(cached), __PHONE_VERSION__: JSON.stringify(version) } })).outputFiles;
  add("sw.js", worker.contents, "text/javascript; charset=utf-8", FRESH);
  for (const file of files) writeFileSync(path.join(out, file.name), file.bytes);
  return { files, version, out };
}

async function main() {
  const env = process.env.PQ_ENV || "dev";
  const argv = process.argv.slice(2);
  for (const arg of argv) if (arg !== "--dry-run") throw new Error(`Unknown option ${arg}`);
  const dryRun = argv.includes("--dry-run");
  const endpoints = endpointsFor(env, dryRun);
  const { files, version, out } = await buildPhoneApp(endpoints);
  console.log(`Built the phone app ${version} for ${env} into ${path.relative(root, out)}/`);
  // The hashed files first, the page and its worker last, so a page never names a file not up yet.
  const order = [...files.filter((f) => f.cache === KEPT), ...files.filter((f) => f.cache !== KEPT && f.name !== "index.html" && f.name !== "sw.js"), ...files.filter((f) => f.name === "sw.js"), ...files.filter((f) => f.name === "index.html")];
  for (const file of order) {
    const key = `${PHONE}/${file.name}`;
    console.log(`${dryRun ? "would upload" : "uploading"} ${key} (${file.cache})`);
    if (!dryRun) execFileSync("aws", ["s3", "cp", path.join(out, file.name), `s3://${endpoints.bucket}/${key}`, "--cache-control", file.cache, "--content-type", file.type, "--only-show-errors"], { stdio: "inherit" });
  }
  // The address the QR code holds is the folder's (CloudFront asks the bucket for the key "phone/"): the page under that key too.
  if (!dryRun) execFileSync("aws", ["s3api", "put-object", "--bucket", endpoints.bucket, "--key", `${PHONE}/`, "--body", path.join(out, "index.html"), "--cache-control", FRESH, "--content-type", "text/html; charset=utf-8"], { stdio: ["ignore", "ignore", "inherit"] });
  else console.log(`would upload ${PHONE}/ (${FRESH})`);
  if (dryRun) return;
  for (const name of ["", "index.html", "sw.js", "manifest.webmanifest"]) {
    const url = `${endpoints.downloadsUrl}/${PHONE}/${name}`;
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error(`${url} answers ${response.status}`);
    console.log(`  ${url}`);
  }
  console.log(`Published the phone app to ${env}: ${endpoints.downloadsUrl}/${PHONE}/`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`phone-app: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
