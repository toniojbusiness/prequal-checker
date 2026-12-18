import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { backendFor } from "./backend.mjs";
import { CACHE_CONTROL } from "./legal.mjs";
import { PLATFORMS, RELEASES, stackOutputs } from "./release.mjs";

/**
 * Publishes OneProfile's site (docs/deployment.md, "The site"): four pages, uploaded to PQ_ENV's
 * downloads bucket (dev by default), which its CloudFront distribution serves (lib/distribution.ts),
 * in prod at https://oneprofileapp.com too:
 *
 *   <downloadsUrl>/           the home page (index.html, the distribution's default root object)
 *   <downloadsUrl>/pricing    the plans and their prices
 *   <downloadsUrl>/downloads  the download page
 *   <downloadsUrl>/contact    where to reach us
 *
 * Each page's key is its address, with no extension (pricing, downloads, contact), uploaded as text/html,
 * so the addresses are clean with no rewriting; the releases', terms' and billing pages' keys are
 * left as they are. The pictures, of the app with a made-up profile (site/images/), go to
 * site/<name>-<hash>.webp, named by their content, so they are cached a year; the pages 5 minutes.
 * The Reddit ads' videos and pictures (site/ads/reddit/) go to ads/reddit/<file>, as they are named,
 * where Reddit's Ads API copies each from when a post is made of it: no page links them.
 *
 *   PQ_ENV=dev npm run site [-- --dry-run | --preview [port]]
 *
 * --dry-run  Renders the site into release/download/ and lists what it would upload, touching no AWS.
 * --preview  Renders it, then serves release/download/ on 127.0.0.1 (port 8765 by default), passing
 *            anything else (the feeds, installers and terms) to the environment's downloads URL.
 *
 * Nothing on it is written per release, so nothing goes stale: the download buttons link the
 * installers' latest names (PLATFORMS' latest.to), which each release replaces, and the download
 * page's one script, inline and pinned by its hash, reads each version from the update feed beside
 * them (releases/latest.yml, latest-mac.yml), from the page's own origin and nowhere else. Without
 * the script, the buttons still download the newest installers, and say "Latest version". Each page
 * loads its own pictures alone: no font, stylesheet, script, analytics or pixel from anywhere. Its
 * links elsewhere (Telegram, Reddit) are plain links, opened in a new tab. The updates channel is
 * on the contact page alone.
 */

const root = fileURLToPath(new URL("..", import.meta.url));

/** The site's sources: its styles and pictures. */
const SOURCE = path.join(root, "site");

/** Where a dry run renders the site, as its keys lay it out. */
export const OUT = path.join(root, "release", "download");

/** Each page: its key in the bucket, its address, and its name in the header. */
export const PAGES = {
  home: { key: "index.html", href: "/", nav: "Home" },
  pricing: { key: "pricing", href: "/pricing", nav: "Pricing" },
  downloads: { key: "downloads", href: "/downloads", nav: "Download" },
  contact: { key: "contact", href: "/contact", nav: "Contact" },
};

/** The sign-up sites the app has: src/main/sites/'s sign-ups (<name>-signup.ts), every one of which the catalog carries. */
export const signupSites = () => readdirSync(path.join(root, "src", "main", "sites")).filter((file) => file.endsWith("-signup.ts")).length;

/** The sign-ups the site claims: the sign-up sites, down to the hundred, so never more than there are ("2,400+" for 2,431). */
export const SIGNUPS = `${(Math.floor(signupSites() / 100) * 100).toLocaleString("en-US")}+`;

/** Each picture: its file in site/images/, its size, and what it shows. All of them are of the made-up John and Jane Doe (src/main/main.ts, snapshotAds). */
export const IMAGES = {
  heroLight: { file: "hero-light.webp", width: 1600, height: 1000 },
  heroDark: { file: "hero-dark.webp", width: 1600, height: 1000 },
  yolo: { file: "yolo.webp", width: 692, height: 1180 },
  quotes: { file: "quotes.webp", width: 692, height: 1180 },
};

/** A picture's key, named by its content: a changed picture is a new file. */
export function imageKey(name) {
  const { file } = IMAGES[name];
  const hash = createHash("sha256").update(readFileSync(path.join(SOURCE, "images", file))).digest("hex").slice(0, 12);
  return `site/${file.replace(/\.webp$/, "")}-${hash}.webp`;
}

/** A picture never changes under its name. */
const IMMUTABLE = "public, max-age=31536000, immutable";

/** Each Reddit ad file's type, by its extension. */
const AD_TYPES = { ".mp4": "video/mp4", ".jpg": "image/jpeg" };

/**
 * The Reddit ads' videos and pictures (site/ads/reddit/), each at ads/reddit/<file>, cached 5
 * minutes: the Ads API takes a creative only by its URL, and copies it when a post is made of it.
 */
export function adFiles() {
  const dir = path.join(SOURCE, "ads", "reddit");
  return readdirSync(dir).sort().map((file) => {
    const type = AD_TYPES[path.extname(file)];
    if (!type) throw new Error(`site/ads/reddit/${file} is not an .mp4 or .jpg`);
    return { key: `ads/reddit/${file}`, body: readFileSync(path.join(dir, file)), type, cache: CACHE_CONTROL };
  });
}

/** OneProfile's mark (src/renderer/logo.ts), drawn inline. */
const MARK = `<svg class="mark" viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" rx="12" class="mark-tile"/><circle cx="18" cy="20" r="5" class="mark-head"/><path d="M10 34c1.2-5 4.4-7.5 8-7.5s6.8 2.5 8 7.5M29 18h10M29 24h10M29 30h6" class="mark-line"/></svg>`;

/** The same mark as the tab's icon, a data: URL, so a browser asks for no favicon.ico. */
const ICON = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="12" fill="#2459d6"/><circle cx="18" cy="20" r="5" fill="#fff"/><path d="M10 34c1.2-5 4.4-7.5 8-7.5s6.8 2.5 8 7.5M29 18h10M29 24h10M29 30h6" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>`)}`;

/**
 * Where to reach us, on the contact page (each of them) and the download page (Telegram's group
 * alone). Each: its heading, what it is for, its link's words and address. DEVELOPER is the
 * contact the terms and privacy policy give, its handle config/contact.json's.
 */
const TELEGRAM = JSON.parse(readFileSync(new URL("../config/contact.json", import.meta.url), "utf8")).telegram;
export const GROUP = { heading: "Telegram community group", text: "Ask questions and talk with other people who use OneProfile.", link: "Join the community group", href: "https://t.me/+A3qY5fmFPKExNWM5" };
/** The updates channel: on the contact page alone (the captain's decision, 2026-10-26). */
export const CHANNEL = { heading: "Telegram updates channel", text: "New versions and news, as they come out.", link: "Follow updates on Telegram", href: "https://t.me/cpnclarityhub" };
export const DEVELOPER = { heading: "Telegram", text: `Message the developer, @${TELEGRAM}, as the terms and privacy policy say.`, link: `@${TELEGRAM} on Telegram`, href: `https://t.me/${TELEGRAM}` };
export const REDDIT = { heading: "Reddit", text: "Message the developer, u/toniojbusiness.", link: "u/toniojbusiness on Reddit", href: "https://www.reddit.com/user/toniojbusiness/" };

/**
 * The plans, as the terms of service give them (legal/terms-of-service.md, sections 4 and 5), with
 * Pro's and Run's prices backend/src/lib/payments.ts charges (PLAN_PRICES_CENTS, YEARLY_PRICES_CENTS)
 * and the trial's sign-ups backend/src/lib/plans.ts counts (TRIAL_SIGNUPS). Each: its name, its
 * price (big, then the words after it), a second price where it has one, who it is for, and what
 * it includes. On the home page and the pricing page alike.
 */
export const PLANS = [
  {
    name: "Free trial",
    price: ["Free", "for 30 sign-ups"],
    for: "Try OneProfile on the app's sign-ups, once per account.",
    includes: ["Sign-ups and simple sign-ups", "Any number of profiles", "No card needed", "Prequalifications and quotes need a plan"],
  },
  {
    name: "OneProfile Pro",
    price: ["$199", "a month"],
    alt: "or $699 a year",
    for: "Everything OneProfile does, for as long as you subscribe.",
    includes: ["Prequalifications, sign-ups, simple sign-ups and quotes", "Any number of profiles", "2 computers", "Billed monthly or yearly, in advance", "Cancel any time from the app"],
    featured: true,
  },
  {
    name: "OneProfile Run",
    price: ["$50", "per profile per run"],
    for: "Pay only for the runs you start.",
    includes: ["A run is one YOLO pass over every section for one profile, or one site by itself", "Running it again within 24 hours is part of the same run", "Charged on your saved card as each run starts", "Any number of profiles", "1 computer"],
  },
  {
    name: "OneProfile Business",
    price: ["By invitation", ""],
    for: "For a business, at a monthly price agreed with it.",
    includes: ["Any number of profiles", "Any number of computers, several in use at once", "Billed monthly, in advance"],
  },
];

/** What the pages say. Steps may hold markup (<strong>), and are written as HTML. */
export const COPY = {
  home: {
    title: "OneProfile: your sign-ups, quotes and prequalification checks, filled in for you",
    description: `OneProfile fills in soft-pull prequalification checks, insurance quotes and ${SIGNUPS} sign-ups for you, from one profile kept encrypted on your computer. For Mac and Windows.`,
    heading: "Fill in your details once. OneProfile does the rest.",
    lead: `OneProfile fills in soft-pull prequalification checks, insurance quotes and ${SIGNUPS} sign-ups for you, from one profile kept encrypted on your computer.`,
    cta: "Download for Mac or Windows",
    hint: "Free trial, no card needed.",
    heroAlt: "OneProfile's window: the list of sign-ups, each with its account made, beside the overview of every section's progress.",
    facts: [
      [SIGNUPS, "sign-ups"],
      ["Soft-pull", "prequalification checks"],
      ["Insurance", "quotes"],
      ["Mac and Windows", "one app for both"],
    ],
    stepsTitle: "How it works",
    steps: [
      ["Fill in your profile once", "Your name, address, income and the rest, kept encrypted on your computer, where OneProfile's servers can't read it."],
      ["Pick the sites", "Sign-ups, insurance quotes and soft-pull prequalification checks, grouped by category. Run one site, or a whole section."],
      ["Let it fill them in", "OneProfile opens each site and fills in its pages, several at once. A site that needs you, for a code or a check, is set aside for you to finish."],
    ],
    features: [
      {
        image: "yolo",
        alt: "Running every site at once: what YOLO will do, the number of sites at once, and Run all.",
        heading: "Run a whole section at once",
        text: "YOLO runs every site in a section, a few at a time, up to 8 at once. A prequalification is submitted only when its page says checking won't affect your credit score; any other waits for you to review it.",
      },
      {
        image: "quotes",
        alt: "The quotes list: dental, vision, pet and services quotes, each with its results shown.",
        heading: "Quotes, without retyping",
        text: "Dental, vision, pet insurance and more: OneProfile fills in each quote form from your profile and leaves the results for you to read.",
      },
    ],
    pricingTitle: "Pricing",
    pricingLead: "Start with the free trial. Choose a plan when you want more.",
    pricingMore: "Pricing details",
    closingTitle: "Ready when you are",
    closingText: "Download OneProfile for your Mac or Windows PC.",
    closingCta: "Go to downloads",
  },
  pricing: {
    title: "OneProfile pricing",
    description: "OneProfile's plans: a free trial of 30 sign-ups, OneProfile Pro at $199 a month or $699 a year, OneProfile Run at $50 per profile per run, and OneProfile Business by invitation.",
    heading: "Pricing",
    lead: "Start with the free trial of 30 sign-ups, no card needed. Then choose the plan that fits how you use OneProfile.",
    detailsHeading: "The details",
    details: [
      ["Prices", "Prices are in US dollars and don't include sales tax, which is added where it applies. Payments go through Stripe."],
      ["The free trial", "A new account can try OneProfile free for 30 sign-ups, once. Each sign-up uses one when it starts; running the same site again for the same profile doesn't use another. It doesn't turn into a paid plan by itself."],
      ["Monthly or yearly", "OneProfile Pro is the same plan billed either way. You can move between monthly and yearly billing, or between Pro and Run, from the app."],
      ["Cancelling", "Cancel Pro any time from the app: you keep it until the end of the month or year you paid for. OneProfile Run has nothing to cancel: it charges only the runs you start."],
      ["Business", "OneProfile Business is by invitation only, at a monthly price agreed with each business."],
    ],
    terms: "set out each plan in full.",
    cta: "Download for Mac or Windows",
  },
  downloads: {
    title: "Download OneProfile",
    description: "Download OneProfile for Mac or Windows, and open it the first time.",
    lead: "OneProfile fills in soft-pull prequalification checks and sign-ups for you, from one profile kept encrypted on your computer.",
    phone: "OneProfile runs on a Mac or a Windows PC. Open this page on your computer to download it.",
    platforms: {
      mac: { button: "Download for Mac", detail: "macOS, Apple silicon and Intel" },
      win: { button: "Download for Windows", detail: "Windows 10 and 11, 64-bit" },
    },
    installHeading: "Opening it the first time",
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
      heading: "Questions",
      text: "Ask questions and talk with other people who use OneProfile on Telegram.",
      links: [GROUP],
    },
  },
  contact: {
    title: "Contact OneProfile",
    description: "Reach OneProfile on Telegram or Reddit.",
    heading: "Contact",
    lead: "Questions, problems, or a site you'd like OneProfile to fill in? Reach us here.",
    places: [GROUP, CHANNEL, DEVELOPER, REDDIT],
    note: "In OneProfile, Report a problem sends us what went wrong, and Suggest a site asks for a site to be added.",
  },
  legal: [["Terms of Service", "/legal/terms-of-service.html"], ["Privacy Policy", "/legal/privacy-policy.html"]],
};

/** The download page's one script: each button's version, from its platform's update feed, where it names one. */
const SCRIPT = `for (const el of document.querySelectorAll("[data-feed]")) {
  fetch(el.dataset.feed, { cache: "no-cache" }).then((r) => (r.ok ? r.text() : "")).then((text) => {
    const version = /^version:\\s*['"]?(\\d+\\.\\d+\\.\\d+)['"]?\\s*$/m.exec(text);
    if (version) el.textContent = "Version " + version[1];
  }).catch(() => {});
}`;

const escape = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A link out of the site: a new tab, which can't reach back to the page. */
const external = (text, href) => `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${escape(text)}</a>`;

/** A picture of the app in a window's frame: `light`'s, and `dark`'s where the reader prefers dark. */
function shot(light, alt, { dark, eager = false } = {}) {
  const { width, height } = IMAGES[light];
  const source = dark ? `<source srcset="/${imageKey(dark)}" media="(prefers-color-scheme: dark)">` : "";
  const loading = eager ? ` fetchpriority="high"` : ` loading="lazy"`;
  return `<figure class="shot"><div class="shot-bar" aria-hidden="true"><span></span><span></span><span></span></div><picture>${source}<img src="/${imageKey(light)}" width="${width}" height="${height}" alt="${escape(alt)}" decoding="async"${loading}></picture></figure>`;
}

/** Each plan in a card: its name, its price, who it is for and what it includes. */
function plans() {
  return `<ul class="plans">
${PLANS.map((p) => {
  const price = p.price[1] ? `<strong>${escape(p.price[0])}</strong> <span>${escape(p.price[1])}</span>` : `<strong>${escape(p.price[0])}</strong>`;
  return `<li class="plan${p.featured ? " featured" : ""}"><h3>${escape(p.name)}</h3><p class="price">${price}</p>${p.alt ? `<p class="price-alt">${escape(p.alt)}</p>` : `<p class="price-alt" aria-hidden="true"></p>`}<p class="plan-for">${escape(p.for)}</p><ul>${p.includes.map((item) => `<li>${escape(item)}</li>`).join("")}</ul></li>`;
}).join("\n")}
</ul>`;
}

/** Each page's content, inside its <main>. */
const BODIES = {
  home() {
    const c = COPY.home;
    return `<section class="hero wrap">
<h1>${escape(c.heading)}</h1>
<p class="lead">${escape(c.lead)}</p>
<div class="cta"><a class="button" href="${PAGES.downloads.href}">${escape(c.cta)}</a><p class="hint">${escape(c.hint)}</p></div>
${shot("heroLight", c.heroAlt, { dark: "heroDark", eager: true })}
<ul class="facts">
${c.facts.map(([big, small]) => `<li><strong>${escape(big)}</strong><span>${escape(small)}</span></li>`).join("\n")}
</ul>
</section>
<section class="steps wrap" aria-labelledby="how">
<h2 class="section-title" id="how">${escape(c.stepsTitle)}</h2>
<ol>
${c.steps.map(([heading, text]) => `<li><h3>${escape(heading)}</h3><p>${escape(text)}</p></li>`).join("\n")}
</ol>
</section>
<div class="wrap">
${c.features.map((f) => `<section class="feature"><div><h2>${escape(f.heading)}</h2><p>${escape(f.text)}</p></div>${shot(f.image, f.alt)}</section>`).join("\n")}
<section class="pricing" aria-labelledby="pricing">
<h2 class="section-title" id="pricing">${escape(c.pricingTitle)}</h2>
<p class="pricing-lead">${escape(c.pricingLead)}</p>
${plans()}
<p class="pricing-more"><a href="${PAGES.pricing.href}">${escape(c.pricingMore)}</a></p>
</section>
<section class="closing"><h2>${escape(c.closingTitle)}</h2><p>${escape(c.closingText)}</p><div class="cta"><a class="button" href="${PAGES.downloads.href}">${escape(c.closingCta)}</a></div></section>
</div>`;
  },
  pricing() {
    const c = COPY.pricing;
    return `<section class="hero pricing-hero wrap" aria-labelledby="pricing">
<h1 id="pricing">${escape(c.heading)}</h1>
<p class="lead">${escape(c.lead)}</p>
${plans()}
</section>
<div class="page">
<h2>${escape(c.detailsHeading)}</h2>
<dl class="details">
${c.details.map(([term, text]) => `<dt>${escape(term)}</dt><dd>${escape(text)}</dd>`).join("\n")}
</dl>
<p class="note">The <a href="${escape(COPY.legal[0][1])}">${escape(COPY.legal[0][0])}</a> ${escape(c.terms)}</p>
<div class="cta"><a class="button" href="${PAGES.downloads.href}">${escape(c.cta)}</a></div>
</div>`;
  },
  downloads() {
    const c = COPY.downloads;
    const buttons = ["mac", "win"].map((platform) => {
      const { button, detail } = c.platforms[platform];
      return `<a class="button download" href="/${RELEASES}/${PLATFORMS[platform].latest.to}"><strong>${escape(button)}</strong><span>${escape(detail)}</span><span data-feed="/${RELEASES}/${PLATFORMS[platform].feed}">Latest version</span></a>`;
    });
    const steps = ["mac", "win"].map((platform) => {
      const { heading, items } = c.steps[platform];
      return `<h3>${escape(heading)}</h3>\n<ol>\n${items.map((item) => `<li>${item}</li>`).join("\n")}\n</ol>`;
    });
    return `<div class="page">
<h1>${escape(c.title)}</h1>
<p class="lead">${escape(c.lead)}</p>
<div class="downloads">
${buttons.join("\n")}
</div>
<p class="phone">${escape(c.phone)}</p>
<section aria-labelledby="install">
<h2 id="install">${escape(c.installHeading)}</h2>
<p>${escape(c.why)}</p>
${steps.join("\n")}
</section>
<section aria-labelledby="community">
<h2 id="community">${escape(c.community.heading)}</h2>
<p>${escape(c.community.text)}</p>
<ul class="links">
${c.community.links.map(({ link, href }) => `<li>${external(link, href)}</li>`).join("\n")}
</ul>
</section>
</div>`;
  },
  contact() {
    const c = COPY.contact;
    return `<div class="page">
<h1>${escape(c.heading)}</h1>
<p class="lead">${escape(c.lead)}</p>
<ul class="contacts">
${c.places.map(({ heading, text, link, href }) => `<li><h2>${escape(heading)}</h2><p>${escape(text)}</p>${external(link, href)}</li>`).join("\n")}
</ul>
<p class="note">${escape(c.note)}</p>
</div>`;
  },
};

/** `name`'s page, standalone: its CSS inlined and its script, where it has one, each pinned by its Content-Security-Policy. */
export function render(name) {
  const page = PAGES[name];
  if (!page) throw new Error(`No page ${name}`);
  const { title, description } = COPY[name];
  const style = `\n${readFileSync(path.join(SOURCE, "site.css"), "utf8")}`;
  const hash = (text) => createHash("sha256").update(text).digest("base64");
  const scripted = name === "downloads";
  const csp = `default-src 'none'; style-src 'sha256-${hash(style)}';${scripted ? ` script-src 'sha256-${hash(SCRIPT)}'; connect-src 'self';` : ""} img-src 'self' data:; base-uri 'none'; form-action 'none'`;
  const nav = Object.values(PAGES).map((p) => `<li><a href="${p.href}"${p === page ? ' aria-current="page"' : ""}>${escape(p.nav)}</a></li>`).join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="light dark">
<meta name="description" content="${escape(description)}">
<title>${escape(title)}</title>
<link rel="icon" href="${ICON}">
<style>${style}</style>
</head>
<body>
<header class="site-header"><div class="wrap"><a class="brand" href="/">${MARK}<span class="brand-name">OneProfile</span></a><nav class="site-nav" aria-label="OneProfile"><ul>${nav}</ul></nav></div></header>
<main>
${BODIES[name]()}
</main>
<footer class="site-footer"><p>${COPY.legal.map(([text, href]) => `<a href="${escape(href)}">${escape(text)}</a>`).join(" · ")}</p></footer>${scripted ? `\n<script>${SCRIPT}</script>` : ""}
</body>
</html>
`;
}

/** Every file of the site, as it is uploaded: its key, content, type and caching. The pictures first, so no page names one not there yet; then the ads' files. */
export function files() {
  const images = Object.keys(IMAGES).map((name) => ({ key: imageKey(name), body: readFileSync(path.join(SOURCE, "images", IMAGES[name].file)), type: "image/webp", cache: IMMUTABLE }));
  const pages = Object.keys(PAGES).map((name) => ({ key: PAGES[name].key, body: render(name), type: "text/html; charset=utf-8", cache: CACHE_CONTROL }));
  return [...images, ...adFiles(), ...pages];
}

/** Serves `out` on 127.0.0.1:`port` as the bucket would, passing anything else to `downloadsUrl`. */
function preview(list, downloadsUrl, port) {
  const byPath = new Map(list.map((f) => [`/${f.key === "index.html" ? "" : f.key}`, f]));
  createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const file = byPath.get(url.pathname) ?? byPath.get(url.pathname.replace(/^\/index\.html$/, "/"));
    if (file) {
      res.writeHead(200, { "content-type": file.type, "cache-control": "no-store" });
      res.end(file.body);
      return;
    }
    try {
      const upstream = await fetch(`${downloadsUrl}${url.pathname}`);
      res.writeHead(upstream.status, { "content-type": upstream.headers.get("content-type") ?? "application/octet-stream" });
      res.end(Buffer.from(await upstream.arrayBuffer()));
    } catch (err) {
      res.writeHead(502, { "content-type": "text/plain" });
      res.end(String(err));
    }
  }).listen(port, "127.0.0.1", () => console.log(`Previewing on http://127.0.0.1:${port}/ (the rest from ${downloadsUrl})`));
}

async function main() {
  const env = process.env.PQ_ENV || "dev";
  const argv = process.argv.slice(2);
  const mode = argv[0] ?? "publish";
  if (!["publish", "--dry-run", "--preview"].includes(mode) || (mode !== "--preview" && argv.length > 1) || argv.length > 2) throw new Error(`Unknown options ${argv.join(" ")}`);
  const port = Number(argv[1] ?? 8765);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error(`--preview takes a port from 1024 to 65535, not "${argv[1]}"`);
  const { endpoints } = backendFor(env, path.join(root, "config/backend.json"));
  const downloadsUrl = endpoints?.downloadsUrl;
  if (!downloadsUrl) throw new Error(`config/backend.json's ${env} entry has no downloadsUrl: deploy ${env} first (docs/deployment.md)`);

  const list = files();
  rmSync(OUT, { recursive: true, force: true });
  for (const f of list) {
    mkdirSync(path.dirname(path.join(OUT, f.key)), { recursive: true });
    writeFileSync(path.join(OUT, f.key), f.body);
  }
  console.log(`Rendered to ${path.relative(root, OUT)}/`);
  if (mode === "--preview") return preview(list, downloadsUrl, port);

  const dryRun = mode === "--dry-run";
  const bucket = dryRun ? null : stackOutputs(env);
  if (bucket && bucket.url !== downloadsUrl) throw new Error(`PrequalChecker-${env}'s DownloadsUrl is ${bucket.url}, but config/backend.json says ${downloadsUrl}: run npm run app-config -- ${env} in infra/ and commit it`);
  for (const f of list) {
    console.log(`${dryRun ? "would upload" : "uploading"} ${f.key} (${f.type}, ${f.cache})`);
    if (!dryRun) execFileSync("aws", ["s3", "cp", path.join(OUT, f.key), `s3://${bucket.bucket}/${f.key}`, "--cache-control", f.cache, "--content-type", f.type, "--only-show-errors"], { stdio: "inherit" });
  }
  if (dryRun) return;
  // What a browser gets at each page's address, through CloudFront.
  for (const page of Object.values(PAGES)) {
    const response = await fetch(`${downloadsUrl}${page.href}`);
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !type.startsWith("text/html")) throw new Error(`${downloadsUrl}${page.href} answers ${response.status} ${type}`);
    console.log(`  ${downloadsUrl}${page.href}`);
  }
  console.log(`Published the site to ${env}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`site: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
