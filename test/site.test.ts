// OneProfile's site (scripts/site.mjs): its four pages at clean addresses, the plans' prices as
// the terms and the billing code give them, the download buttons
// linking the installers' latest names and reading each version from its update feed, so nothing
// on it goes stale; the contact page's places, with no form and no email; and that every page loads
// nothing but its own pictures. Run in plain Node, as npm run site runs it.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { TELEGRAM_HANDLE, TELEGRAM_URL } from "../src/shared/contact";

/** `expression` evaluated with site.mjs's exports in scope, in plain Node. */
function site(expression: string): unknown {
  const script = path.resolve("scripts/site.mjs");
  const code = `import(${JSON.stringify(script)}).then((p) => console.log(JSON.stringify((${expression})(p))))`;
  return JSON.parse(execFileSync(process.execPath, ["-e", code], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 }));
}

type File = { key: string; type: string; cache: string };
const { pages, files } = site(`(p) => ({ pages: Object.fromEntries(Object.keys(p.PAGES).map((name) => [name, p.render(name)])), files: p.files().map(({ key, type, cache }) => ({ key, type, cache })) })`) as { pages: Record<string, string>; files: File[] };
const home = pages.home ?? "";
const downloads = pages.downloads ?? "";
const contact = pages.contact ?? "";
const pricing = pages.pricing ?? "";

test("four pages, each at a clean address: its key the address, uploaded as HTML; the pictures named by their content, cached a year, uploaded first", () => {
  const html = files.filter((f) => f.type.startsWith("text/html"));
  assert.deepEqual(html.map((f) => f.key), ["index.html", "pricing", "downloads", "contact"]);
  for (const f of html) assert.equal(f.cache, "public, max-age=300", f.key);
  const images = files.filter((f) => f.type === "image/webp");
  assert.equal(images.length, 4);
  for (const f of images) {
    assert.match(f.key, /^site\/[a-z-]+-[0-9a-f]{12}\.webp$/);
    assert.equal(f.cache, "public, max-age=31536000, immutable");
  }
  assert.ok(files.indexOf(images.at(-1)!) < files.indexOf(html[0]!), "no page names a picture not there yet");
  // Nothing the releases, terms or billing pages use.
  for (const f of files) assert.doesNotMatch(f.key, /^(releases|legal|billing|phone)\//);
});

test("the Reddit ads' videos and pictures, each at ads/reddit/<file> as it is named, typed by its extension, cached 5 minutes, linked from no page", () => {
  const ads = files.filter((f) => f.key.startsWith("ads/"));
  const sources = readdirSync("site/ads/reddit").sort();
  assert.deepEqual(ads.map((f) => f.key), sources.map((file) => `ads/reddit/${file}`));
  assert.ok(ads.length > 0);
  for (const f of ads) {
    assert.equal(f.type, f.key.endsWith(".mp4") ? "video/mp4" : "image/jpeg", f.key);
    assert.equal(f.cache, "public, max-age=300", f.key);
  }
  assert.ok(files.indexOf(ads.at(-1)!) < files.findIndex((f) => f.type.startsWith("text/html")), "uploaded before the pages");
  for (const [name, html] of Object.entries(pages)) assert.doesNotMatch(html, /ads\/reddit/, name);
});

test("every page shares the header and footer, its own page marked", () => {
  for (const [name, html] of Object.entries(pages)) {
    assert.match(html, /<a href="\/">Home<\/a>|<a href="\/" aria-current="page">Home<\/a>/, name);
    assert.ok(html.includes('href="/pricing"') && html.includes('href="/downloads"') && html.includes('href="/contact"'), name);
    assert.equal(/<nav[\s\S]*?<\/nav>/.exec(html)?.[0].match(/aria-current="page"/g)?.length, 1, name);
    assert.match(html, /<a href="\/legal\/terms-of-service\.html">Terms of Service<\/a> · <a href="\/legal\/privacy-policy\.html">Privacy Policy<\/a>/, name);
  }
  assert.match(home, /<a href="\/" aria-current="page">Home<\/a>/);
  assert.match(pricing, /<a href="\/pricing" aria-current="page">Pricing<\/a>/);
  assert.match(downloads, /<a href="\/downloads" aria-current="page">Download<\/a>/);
  assert.match(contact, /<a href="\/contact" aria-current="page">Contact<\/a>/);
});

test("the home page says what OneProfile does, claims only what the repository backs, shows the app, and leads to the download page", () => {
  assert.match(home, /soft-pull prequalification checks, insurance quotes and [\d,]+\+ sign-ups for you, from one profile kept encrypted on your computer/);
  assert.match(home, /<a class="button" href="\/downloads">Download for Mac or Windows<\/a>/);
  assert.match(home, /Mac and Windows/);
  // Each picture with its size and words for a screen reader; the hero in light and dark.
  const images = [...home.matchAll(/<img src="\/(site\/[^"]+)" width="(\d+)" height="(\d+)" alt="([^"]+)"/g)];
  assert.equal(images.length, 3);
  assert.match(home, /<source srcset="\/site\/hero-dark-[0-9a-f]{12}\.webp" media="\(prefers-color-scheme: dark\)">/);
  const keys = new Set(files.map((f) => f.key));
  for (const [, key] of images) assert.ok(keys.has(key!), `${key} is uploaded`);
});

/** The plans' cards, as a page renders them: each one's name, price, second price and what it includes. */
function plans(html: string) {
  const list = /<ul class="plans">([\s\S]*?)<\/ul>\n/.exec(html)?.[1] ?? "";
  return [...list.matchAll(/<li class="plan[^"]*"><h3>([^<]*)<\/h3><p class="price">(.*?)<\/p>(?:<p class="price-alt">([^<]*)<\/p>)?/g)].map(([, name, price, alt]) => [name, price!.replace(/<[^>]*>/g, ""), alt ?? null]);
}

test("the home page and the pricing page show every plan with the terms' prices, the ones the backend charges, and Business by invitation", () => {
  const expected = [
    ["Free trial", "Free for 30 sign-ups", null],
    ["OneProfile Pro", "$199 a month", "or $699 a year"],
    ["OneProfile Run", "$50 per profile per run", null],
    ["OneProfile Business", "By invitation", null],
  ];
  assert.deepEqual(plans(home), expected);
  assert.deepEqual(plans(pricing), expected);
  assert.match(home, /<a href="\/pricing">Pricing details<\/a>/);
  // The terms' own words for each price and the trial.
  const terms = readFileSync("legal/terms-of-service.md", "utf8");
  assert.ok(terms.includes("| Price | $199 a month, or $699 a year | $50 per profile per run |"), "the terms' prices");
  assert.ok(terms.includes("A new account can try OneProfile free for 30 sign-ups, once."), "the terms' trial");
  assert.ok(terms.includes("OneProfile Business is by invitation only"), "the terms' Business");
  assert.ok(terms.includes("| Computers | 2 | 1 |"), "the terms' computers");
  assert.match(pricing, /<li>2 computers<\/li>[\s\S]*<li>1 computer<\/li>/);
  // And what the backend charges and counts.
  const payments = readFileSync("backend/src/lib/payments.ts", "utf8");
  assert.match(payments, /PLAN_PRICES_CENTS[^=]*= \{ pro: 19900, run: 5000 \}/);
  assert.match(payments, /YEARLY_PRICES_CENTS[^=]*= \{ pro: 69900 \}/);
  assert.match(readFileSync("backend/src/lib/plans.ts", "utf8"), /TRIAL_SIGNUPS = 30\b/);
  for (const html of [home, pricing]) assert.doesNotMatch(html, /signing|signed|notari[sz]/i, "nothing of code signing beside the prices");
  assert.match(pricing, /<a href="\/legal\/terms-of-service\.html">Terms of Service<\/a> set out each plan in full/);
});

test("the sign-ups claimed are the app's sign-up sites, down to the hundred: never more than there are", () => {
  const sites = readdirSync("src/main/sites").filter((file) => file.endsWith("-signup.ts")).length;
  const claimed = Number(/and ([\d,]+)\+ sign-ups for you/.exec(home)?.[1]?.replace(/,/g, ""));
  assert.ok(claimed <= sites && sites - claimed < 100, `${claimed}+ of ${sites}`);
  assert.doesNotMatch(Object.values(pages).join(""), /1,800/);
});

test("each download button downloads its platform's newest installer and shows the version its update feed names, never one written into the page", () => {
  assert.match(downloads, /<a class="button download" href="\/releases\/OneProfile-latest-mac-universal\.dmg"><strong>Download for Mac<\/strong>/);
  assert.match(downloads, /<a class="button download" href="\/releases\/OneProfile-latest-win-x64\.exe"><strong>Download for Windows<\/strong>/);
  assert.match(downloads, /<span data-feed="\/releases\/latest-mac\.yml">Latest version<\/span>/);
  assert.match(downloads, /<span data-feed="\/releases\/latest\.yml">Latest version<\/span>/);
  assert.doesNotMatch(downloads.replace(/<link rel="icon"[^>]*>/, ""), /\d+\.\d+\.\d+/, "no version in the page itself");
});

test("the download page's script reads a feed's version as electron-builder writes it, and nothing else", () => {
  const script = /<script>([\s\S]*)<\/script>/.exec(downloads)?.[1] ?? "";
  const pattern = new RegExp(/\/(\^version:.*\$)\/m/.exec(script)?.[1] ?? "^$", "m");
  assert.equal(pattern.exec("version: 1.3.7\nfiles:\n  - url: OneProfile-1.3.7-win-x64.exe\n")?.[1], "1.3.7");
  assert.equal(pattern.exec("version: '1.4.0'\n")?.[1], "1.4.0");
  assert.equal(pattern.exec("<Error>AccessDenied</Error>"), null, "a refused feed leaves Latest version");
  assert.equal(pattern.exec("version: 1.3.7<img src=x>\n"), null, "only a version is shown");
});

test("the download page says how to get past each system's warning", () => {
  assert.match(downloads, /click <strong>Done<\/strong>, not Move to Trash/);
  assert.match(downloads, /<strong>System Settings &gt; Privacy &amp; Security<\/strong>/);
  assert.match(downloads, /<strong>Open Anyway<\/strong>/);
  assert.match(downloads, /<strong>Always Allow<\/strong>/);
  assert.match(downloads, /choose <strong>Keep<\/strong>/);
  assert.match(downloads, /click <strong>More info<\/strong>, then <strong>Run anyway<\/strong>/);
});

test("the contact page lists Telegram's group and channel, the developer's handle and Reddit, with no form and no email", () => {
  const links = [...contact.matchAll(/<a href="(https:\/\/[^"]*)"([^>]*)>([^<]*)<\/a>/g)].map(([, href, attributes, text]) => [href, attributes, text]);
  const out = ' target="_blank" rel="noopener noreferrer"';
  assert.deepEqual(links, [
    ["https://t.me/+A3qY5fmFPKExNWM5", out, "Join the community group"],
    ["https://t.me/cpnclarityhub", out, "Follow updates on Telegram"],
    [TELEGRAM_URL, out, `${TELEGRAM_HANDLE} on Telegram`],
    ["https://www.reddit.com/user/toniojbusiness/", out, "u/toniojbusiness on Reddit"],
  ]);
  assert.doesNotMatch(contact, /<form|<input|mailto:|@[a-z0-9-]+\.[a-z]/i);
  // The documents name the handle in their own words: each says config/contact.json's, and links no other.
  for (const document of ["legal/terms-of-service.md", "legal/privacy-policy.md"]) {
    const text = readFileSync(document, "utf8");
    assert.ok(text.includes(`Telegram: ${TELEGRAM_HANDLE} (${TELEGRAM_URL})`), `${document}'s contact`);
    assert.deepEqual([...new Set(text.match(/https:\/\/t\.me\/[\w+]+/g))], [TELEGRAM_URL], `${document} links the contact alone`);
  }
  assert.ok(readFileSync("docs/deployment.md", "utf8").includes(`Telegram: ${TELEGRAM_HANDLE} (my Reddit, u/tonioreign, was banned)." --url ${TELEGRAM_URL}`), "the notice's command in docs/deployment.md");
  const telegram = [...downloads.matchAll(/<a href="(https:\/\/[^"]*)"([^>]*)>([^<]*)<\/a>/g)].map(([, href, attributes, text]) => [href, attributes, text]);
  assert.deepEqual(telegram, links.slice(0, 1), "the download page: the community group alone");
  for (const [name, html] of Object.entries(pages)) assert.equal(html.includes("t.me/cpnclarityhub"), name === "contact", `${name}: the updates channel on the contact page alone`);
});

test("every page loads nothing but its own pictures: its style inline, the download page's one script too, pinned by their hashes, and only it talks to its origin", () => {
  const hash = (text: string) => createHash("sha256").update(text).digest("base64");
  for (const [name, html] of Object.entries(pages)) {
    const linksOut = html.replace(/<link rel="icon" href="data:[^"]*">/, "").replace(/<a href="https:\/\/(t\.me|www\.reddit\.com)\/[^"]*"/g, "");
    assert.doesNotMatch(linksOut, /<link|https?:\/\//, name);
    for (const [, src] of html.matchAll(/(?:src|srcset)="([^"]*)"/g)) assert.match(src!, /^\/site\//, `${name}: ${src}`);
    const style = /<style>([\s\S]*)<\/style>/.exec(html)?.[1] ?? "";
    const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1];
    const scripts = script === undefined ? "" : ` script-src 'sha256-${hash(script)}'; connect-src 'self';`;
    assert.equal(script !== undefined, name === "downloads", `${name}'s script`);
    assert.ok(html.includes(`content="default-src 'none'; style-src 'sha256-${hash(style)}';${scripts} img-src 'self' data:; base-uri 'none'; form-action 'none'"`), `${name}'s Content-Security-Policy`);
    assert.doesNotMatch(html, /—/, `${name}: no em dash`);
  }
});
