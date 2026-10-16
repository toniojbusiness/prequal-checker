import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { backendFor } from "./backend.mjs";
import { CACHE_CONTROL } from "./legal.mjs";
import { PLATFORMS, RELEASES, stackOutputs } from "./release.mjs";

/**
 * Publishes the small pages Stripe's come back to (docs/deployment.md, section 9): after a
 * checkout (success, cancel) and after the customer portal (done), each saying to return to
 * OneProfile, where the plan shows once Stripe's webhook told the backend; and the page a referral
 * link opens (refer), which says the friend's code to enter and links the latest installers.
 * Rendered with the terms' styles (legal/page.css) and uploaded to PQ_ENV's downloads bucket (dev
 * by default), which its CloudFront distribution serves at the addresses the billing functions give
 * Stripe, and GET /me gives as each account's referral link:
 *
 *   <downloadsUrl>/billing/success.html, cancel.html, done.html, refer.html?code=<code>
 *
 *   PQ_ENV=dev npm run billing-pages [-- --dry-run]
 *
 * --dry-run  Renders the pages into release/billing/ and lists what it would upload, touching no AWS.
 *
 * Like the terms' pages they load nothing, and say nothing of the account: anyone may open them.
 * The referral page alone has a script, inline and pinned by its hash, which shows the code its
 * address carries.
 */

const root = fileURLToPath(new URL("..", import.meta.url));

/** Where the pages go in the bucket, and under the downloads URL. */
export const BILLING = "billing";

/** Each page: its title, heading and what it says. */
export const PAGES = {
  // After Checkout: Pro or Business subscribed, a card saved for OneProfile Run, or a run's payment its bank asked to confirm.
  success: {
    title: "Thank you",
    lines: [
      "Stripe emails your receipt for any payment you made. OneProfile Business, by invitation, is billed monthly at the price agreed for your account. Saving a card for OneProfile Run charges nothing now: each run is charged as it starts.",
      "A promo code you entered comes off as it said, and your referral credits come off your next charges: a Pro or Business invoice, or each run before it is charged. For OneProfile Run, enter a promo code on your Account card in OneProfile.",
      "Your plan takes the free trial's place, so its 30-sign-up limit no longer applies.",
      "Return to OneProfile: your plan shows there within a moment, and a run whose payment you confirmed starts when you start it again. You can close this tab.",
    ],
  },
  cancel: {
    title: "Nothing was changed",
    lines: ["You weren't charged.", "If you're on the free trial, the sign-ups it has left are still yours.", "Return to OneProfile to choose a plan, or start a run, whenever you like. You can close this tab."],
  },
  done: {
    title: "All set",
    lines: ["Any change you made shows in OneProfile within a minute.", "You can close this tab and return to OneProfile."],
  },
  // A referral link's: the friend's code, from the link's own address.
  refer: {
    title: "You're invited to OneProfile",
    lines: [
      "A friend who uses OneProfile sent you this link. OneProfile fills in prequalification checks and sign-ups for you, from a profile you keep on your computer, encrypted.",
      { code: true },
      "Download OneProfile, and enter the code when you create your account. Once you make your first payment, your friend gets a $50 credit. The free trial asks for no card.",
      { links: [["Download for Windows", `../${RELEASES}/${PLATFORMS.win.latest.to}`], ["Download for Mac", `../${RELEASES}/${PLATFORMS.mac.latest.to}`]] },
    ],
  },
};

/** What shows the referral page's code: from the page's address, where it is one, and once shown, the line that says it. */
const REFER_SCRIPT = `const code = (new URLSearchParams(location.search).get("code") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
if (/^[A-HJ-KM-NP-Z2-9]{8}$/.test(code)) document.getElementById("code").textContent = code;`;

const escape = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** `name`'s page, standalone: its CSS inlined and pinned by its Content-Security-Policy. */
export function render(name) {
  const page = PAGES[name];
  if (!page) throw new Error(`No billing page ${name}`);
  // The terms' styles, and a short page's last line closing it as evenly as its first opens it.
  const style = `\n${readFileSync(path.join(root, "legal", "page.css"), "utf8")}\nmain > p:last-child {\n  margin-bottom: 0;\n}\n.referral strong {\n  font-size: 1.2em;\n  letter-spacing: 0.06em;\n}\n`;
  const hash = createHash("sha256").update(style).digest("base64");
  const scripted = page.lines.some((line) => typeof line === "object" && line.code);
  const scriptHash = createHash("sha256").update(REFER_SCRIPT).digest("base64");
  const line = (part) => {
    if (typeof part === "string") return `<p>${escape(part)}</p>`;
    if (part.code) return `<p class="referral">Your friend's referral code: <strong id="code">the 8 letters after code= in this page's address</strong></p>`;
    return `<p>${part.links.map(([text, href]) => `<a href="${escape(href)}">${escape(text)}</a>`).join(" · ")}</p>`;
  };
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'sha256-${hash}';${scripted ? ` script-src 'sha256-${scriptHash}';` : ""} base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<title>${escape(page.title)} - OneProfile</title>
<style>${style}</style>
</head>
<body>
<main>
<header>
<p class="product">OneProfile</p>
<h1>${escape(page.title)}</h1>
</header>
${page.lines.map(line).join("\n")}
</main>${scripted ? `\n<script>${REFER_SCRIPT}</script>` : ""}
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

  const out = path.join(root, "release", BILLING);
  mkdirSync(out, { recursive: true });
  for (const name of Object.keys(PAGES)) writeFileSync(path.join(out, `${name}.html`), render(name));
  console.log(`Rendered to ${path.relative(root, out)}/`);

  const bucket = dryRun ? null : stackOutputs(env);
  if (bucket && bucket.url !== downloadsUrl) throw new Error(`PrequalChecker-${env}'s DownloadsUrl is ${bucket.url}, but config/backend.json says ${downloadsUrl}: run npm run app-config -- ${env} in infra/ and commit it`);
  for (const name of Object.keys(PAGES)) {
    const key = `${BILLING}/${name}.html`;
    console.log(`${dryRun ? "would upload" : "uploading"} ${key} (${CACHE_CONTROL})`);
    if (!dryRun) execFileSync("aws", ["s3", "cp", path.join(out, `${name}.html`), `s3://${bucket.bucket}/${key}`, "--cache-control", CACHE_CONTROL, "--content-type", "text/html; charset=utf-8", "--only-show-errors"], { stdio: "inherit" });
  }
  if (dryRun) return;
  for (const name of Object.keys(PAGES)) {
    const response = await fetch(`${downloadsUrl}/${BILLING}/${name}.html`);
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !type.startsWith("text/html")) throw new Error(`${downloadsUrl}/${BILLING}/${name}.html answers ${response.status} ${type}`);
    console.log(`  ${downloadsUrl}/${BILLING}/${name}.html`);
  }
  console.log(`Published the billing pages to ${env}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`billing-pages: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
