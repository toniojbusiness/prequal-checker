import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { backendFor } from "./backend.mjs";
import { CACHE_CONTROL } from "./legal.mjs";
import { PLATFORMS, RELEASES, stackOutputs } from "./release.mjs";

/**
 * Publishes the download page (docs/deployment.md, "The download page"): OneProfile's name, what it
 * does, a button for each platform's newest installer with its version, and how to open an app
 * Apple and Microsoft don't know. Rendered with the terms' styles (legal/page.css) and uploaded to
 * PQ_ENV's downloads bucket (dev by default) as its index.html, which its CloudFront distribution
 * serves at its root (lib/distribution.ts):
 *
 *   <downloadsUrl>/, and in prod https://oneprofileapp.com/ (its domain, the same distribution)
 *
 *   PQ_ENV=dev npm run download-page [-- --dry-run]
 *
 * --dry-run  Renders the page into release/download/ and lists what it would upload, touching no AWS.
 *
 * Nothing on it is written per release, so nothing goes stale: its buttons link the installers'
 * latest names (PLATFORMS' latest.to), which each release replaces, and its one script, inline and
 * pinned by its hash, reads each version from the update feed beside them (releases/latest.yml,
 * latest-mac.yml), from the page's own origin and nowhere else. Without the script, the buttons
 * still download the newest installers, and say "Latest version". Like the terms' pages it loads
 * nothing from anywhere: no font, image, stylesheet, analytics or pixel. Its links to Telegram (COPY.community)
 * are plain links, opened in a new tab: no widget and no script of Telegram's.
 */

const root = fileURLToPath(new URL("..", import.meta.url));

/** Where the page goes in the bucket: the distribution's default root object, served at its root. */
export const PAGE = "index.html";

/** OneProfile's mark (src/renderer/logo.ts), drawn inline in the page. */
const MARK = `<svg class="mark" viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" rx="12" class="mark-tile"/><circle cx="18" cy="20" r="5" class="mark-head"/><path d="M10 34c1.2-5 4.4-7.5 8-7.5s6.8 2.5 8 7.5M29 18h10M29 24h10M29 30h6" class="mark-line"/></svg>`;

/** The same mark as the tab's icon, a data: URL, so a browser asks for no favicon.ico. */
const ICON = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="12" fill="#2459d6"/><circle cx="18" cy="20" r="5" fill="#fff"/><path d="M10 34c1.2-5 4.4-7.5 8-7.5s6.8 2.5 8 7.5M29 18h10M29 24h10M29 30h6" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>`)}`;

/** What the page says. */
export const COPY = {
  title: "Download OneProfile",
  description: "OneProfile fills in soft-pull prequalification checks and sign-ups for you, from one profile kept encrypted on your computer.",
  phone: "OneProfile runs on a Mac or a Windows PC. Open this page on your computer to download it.",
  platforms: {
    mac: { button: "Download for Mac", detail: "macOS, Apple silicon and Intel" },
    win: { button: "Download for Windows", detail: "Windows 10 and 11, 64-bit" },
  },
  why: "OneProfile isn't registered with Apple or Microsoft, so the first time you open it your computer warns you it doesn't know the developer. Here is how to open it. You only do this once: updates install themselves.",
  steps: {
    mac: {
      heading: "On a Mac",
      items: [
        "Open the downloaded file and drag OneProfile into Applications.",
        "Open OneProfile from Applications. macOS says Apple could not verify it is free of malware: click <strong>Done</strong>, not Move to Trash.",
        `Open <strong>System Settings &gt; Privacy &amp; Security</strong>, scroll down to "OneProfile was blocked to protect your Mac", click <strong>Open Anyway</strong> and enter your Mac's password.`,
        `If macOS asks whether "OneProfile Keychain" may use "prequal-checker Safe Storage", enter your Mac's password and choose <strong>Always Allow</strong>: it keeps the key to your profile.`,
      ],
    },
    win: {
      heading: "On Windows",
      items: [
        "If your browser says the file isn't commonly downloaded, choose <strong>Keep</strong>.",
        `Open the downloaded file. If Windows says "Windows protected your PC", click <strong>More info</strong>, then <strong>Run anyway</strong>.`,
        "OneProfile installs for your account alone, with no administrator password, and adds itself to the Start menu.",
      ],
    },
  },
  community: {
    heading: "Questions and updates",
    text: "Ask questions and hear about new versions on Telegram.",
    links: [["Join the community group", "https://t.me/+A3qY5fmFPKExNWM5"], ["Follow updates on Telegram", "https://t.me/cpnclarityhub"]],
  },
  legal: [["Terms of Service", "legal/terms-of-service.html"], ["Privacy Policy", "legal/privacy-policy.html"]],
};

/** The page's one script: each button's version, from its platform's update feed, where it names one. */
const SCRIPT = `for (const el of document.querySelectorAll("[data-feed]")) {
  fetch(el.dataset.feed, { cache: "no-cache" }).then((r) => (r.ok ? r.text() : "")).then((text) => {
    const version = /^version:\\s*['"]?(\\d+\\.\\d+\\.\\d+)['"]?\\s*$/m.exec(text);
    if (version) el.textContent = "Version " + version[1];
  }).catch(() => {});
}`;

/** The page's own styles, after the terms'. */
const STYLE = `
:root {
  --accent-bg: #2459d6;
  --accent-bg-hover: #1d4bb8;
  --on-accent: #ffffff;
}

@media (prefers-color-scheme: dark) {
  :root {
    --accent-bg: #3866d6;
    --accent-bg-hover: #2f5bc4;
  }
}

main {
  max-width: 40rem;
}

footer {
  max-width: 40rem;
  text-align: center;
}

.brand {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  margin: 0;
  font-size: 1.05rem;
  font-weight: 600;
}

.mark {
  width: 2rem;
  height: 2rem;
  flex: none;
}

.mark-tile {
  fill: var(--accent-bg);
}

.mark-head {
  fill: var(--on-accent);
}

.mark-line {
  fill: none;
  stroke: var(--on-accent);
  stroke-width: 3;
  stroke-linecap: round;
}

h1 {
  margin-top: 1.25rem;
}

.lead {
  margin: 0;
  font-size: 1.05rem;
}

.downloads {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.75rem;
  margin: 1.5rem 0 0;
}

.download {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.15rem;
  padding: 0.85rem 1rem;
  border-radius: 10px;
  background: var(--accent-bg);
  color: var(--on-accent);
  text-align: center;
  text-decoration: none;
}

.download:hover {
  background: var(--accent-bg-hover);
}

.download strong {
  font-size: 1.05rem;
}

.download span {
  font-size: 0.85rem;
  opacity: 0.9;
}

.phone {
  display: none;
  margin: 1rem 0 0;
  color: var(--muted);
  font-size: 0.95rem;
}

@media (max-width: 40rem) {
  main {
    padding-top: 1.5rem;
  }

  .downloads {
    grid-template-columns: 1fr;
  }
}

@media (hover: none) and (pointer: coarse) {
  .phone {
    display: block;
  }
}

.install {
  margin-top: 2rem;
  padding-top: 0.25rem;
  border-top: 1px solid var(--border);
}

.install h2 {
  margin-top: 1.25rem;
}

.install h3 {
  margin-top: 1.25rem;
}

.install ol {
  padding-left: 1.4rem;
}

.links {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.links li {
  margin: 0;
}
`;

const escape = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The page, standalone: its CSS and script inlined, each pinned by its Content-Security-Policy. */
export function render() {
  const style = `\n${readFileSync(path.join(root, "legal", "page.css"), "utf8")}${STYLE}`;
  const styleHash = createHash("sha256").update(style).digest("base64");
  const scriptHash = createHash("sha256").update(SCRIPT).digest("base64");
  const buttons = ["mac", "win"].map((platform) => {
    const { button, detail } = COPY.platforms[platform];
    return `<a class="download" href="${RELEASES}/${PLATFORMS[platform].latest.to}"><strong>${escape(button)}</strong><span>${escape(detail)}</span><span data-feed="${RELEASES}/${PLATFORMS[platform].feed}">Latest version</span></a>`;
  });
  const steps = ["mac", "win"].map((platform) => {
    const { heading, items } = COPY.steps[platform];
    return `<h3>${escape(heading)}</h3>\n<ol>\n${items.map((item) => `<li>${item}</li>`).join("\n")}\n</ol>`;
  });
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'sha256-${styleHash}'; script-src 'sha256-${scriptHash}'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="light dark">
<meta name="description" content="${escape(COPY.description)}">
<title>${escape(COPY.title)}</title>
<link rel="icon" href="${ICON}">
<style>${style}</style>
</head>
<body>
<main>
<header>
<p class="brand">${MARK}OneProfile</p>
<h1>${escape(COPY.title)}</h1>
<p class="lead">${escape(COPY.description)}</p>
</header>
<div class="downloads">
${buttons.join("\n")}
</div>
<p class="phone">${escape(COPY.phone)}</p>
<section class="install" aria-labelledby="install">
<h2 id="install">Opening it the first time</h2>
<p>${escape(COPY.why)}</p>
${steps.join("\n")}
</section>
<section class="install" aria-labelledby="community">
<h2 id="community">${escape(COPY.community.heading)}</h2>
<p>${escape(COPY.community.text)}</p>
<ul class="links">
${COPY.community.links.map(([text, href]) => `<li><a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${escape(text)}</a></li>`).join("\n")}
</ul>
</section>
</main>
<footer><p>${COPY.legal.map(([text, href]) => `<a href="${escape(href)}">${escape(text)}</a>`).join(" · ")}</p></footer>
<script>${SCRIPT}</script>
</body>
</html>
`;
}

async function main() {
  const env = process.env.PQ_ENV || "dev";
  const argv = process.argv.slice(2);
  for (const arg of argv) if (arg !== "--dry-run") throw new Error(`Unknown option ${arg}`);
  const dryRun = argv.includes("--dry-run");
  const { endpoints } = backendFor(env, path.join(root, "config/backend.json"));
  const downloadsUrl = endpoints?.downloadsUrl;
  if (!downloadsUrl) throw new Error(`config/backend.json's ${env} entry has no downloadsUrl: deploy ${env} first (docs/deployment.md)`);

  const out = path.join(root, "release", "download");
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, PAGE), render());
  console.log(`Rendered to ${path.relative(root, out)}/${PAGE}`);

  const bucket = dryRun ? null : stackOutputs(env);
  if (bucket && bucket.url !== downloadsUrl) throw new Error(`PrequalChecker-${env}'s DownloadsUrl is ${bucket.url}, but config/backend.json says ${downloadsUrl}: run npm run app-config -- ${env} in infra/ and commit it`);
  console.log(`${dryRun ? "would upload" : "uploading"} ${PAGE} (${CACHE_CONTROL})`);
  if (dryRun) return;
  execFileSync("aws", ["s3", "cp", path.join(out, PAGE), `s3://${bucket.bucket}/${PAGE}`, "--cache-control", CACHE_CONTROL, "--content-type", "text/html; charset=utf-8", "--only-show-errors"], { stdio: "inherit" });
  // What a browser gets at the distribution's root, through CloudFront.
  const response = await fetch(`${downloadsUrl}/`);
  const type = response.headers.get("content-type") ?? "";
  if (!response.ok || !type.startsWith("text/html")) throw new Error(`${downloadsUrl}/ answers ${response.status} ${type}`);
  console.log(`Published the download page to ${env}: ${downloadsUrl}/`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`download-page: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
