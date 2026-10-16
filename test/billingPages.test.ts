// The pages Stripe's Checkout and customer portal come back to (scripts/billing-pages.mjs): what
// they say, that they load nothing from anywhere, and the names the billing functions give Stripe.
// Run in plain Node, as npm run billing-pages runs it.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

/** `expression` evaluated with billing-pages.mjs's exports in scope, in plain Node. */
function pages(expression: string): unknown {
  const script = path.resolve("scripts/billing-pages.mjs");
  const code = `import(${JSON.stringify(script)}).then((p) => console.log(JSON.stringify((${expression})(p))))`;
  return JSON.parse(execFileSync(process.execPath, ["-e", code], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
}

const rendered = pages(`(p) => Object.fromEntries(Object.keys(p.PAGES).map((name) => [name, p.render(name)]))`) as Record<string, string>;

test("a page for each place Stripe comes back to, as the billing functions name them, each saying to return to OneProfile", () => {
  assert.deepEqual(Object.keys(rendered), ["success", "cancel", "done", "refer"]);
  const billing = readFileSync("backend/src/lib/billing.ts", "utf8");
  const { refer: _refer, ...returns } = rendered;
  for (const name of Object.keys(returns)) assert.ok(billing.includes(`/billing/${name}.html`), `backend/src/lib/billing.ts gives Stripe billing/${name}.html`);
  assert.match(rendered.success ?? "", /<h1>Thank you<\/h1>/);
  assert.match(rendered.success ?? "", /Saving a card for OneProfile Run charges nothing now: each run is charged as it starts\./);
  assert.match(rendered.cancel ?? "", /You weren&#39;t charged|You weren't charged/);
  // The free trial: what a plan does to it, and that a checkout left takes none of it.
  assert.match(rendered.success ?? "", /free trial&#39;s place|free trial's place/);
  assert.match(rendered.cancel ?? "", /free trial, the sign-ups it has left are still yours/);
  for (const html of Object.values(returns)) assert.match(html, /return to OneProfile|Return to OneProfile/);
  // A promo code and referral credits: what each comes off.
  assert.match(rendered.success ?? "", /referral credits come off your next charges/);
});

test("a referral link's page says the friend's code from its address, what it gives, and links the latest installers", () => {
  const referrals = readFileSync("backend/src/lib/referrals.ts", "utf8");
  assert.ok(referrals.includes("/billing/refer.html?code="), "GET /me's referral link is this page");
  const html = rendered.refer ?? "";
  assert.match(html, /<h1>You&#39;re invited to OneProfile<\/h1>|<h1>You're invited to OneProfile<\/h1>/);
  assert.match(html, /enter the code when you create your account/);
  assert.match(html, /your friend gets a \$50 credit/);
  assert.match(html, /<a href="\.\.\/releases\/OneProfile-latest-win-x64\.exe">Download for Windows<\/a>/);
  assert.match(html, /<a href="\.\.\/releases\/OneProfile-latest-mac-universal\.dmg">Download for Mac<\/a>/);
});

test("the pages load nothing: no link or image, their one style pinned by its hash; the referral page's one script inline, pinned too", () => {
  for (const [name, html] of Object.entries(rendered)) {
    assert.doesNotMatch(html, /<link|<img|src=|https?:\/\//, name);
    const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1];
    if (name !== "refer") assert.equal(script, undefined, `${name} has no script`);
    else assert.ok(html.includes(`script-src 'sha256-${createHash("sha256").update(script ?? "").digest("base64")}'`), "its script pinned by its hash");
    const style = /<style>([\s\S]*)<\/style>/.exec(html)?.[1] ?? "";
    const hash = createHash("sha256").update(style).digest("base64");
    assert.ok(html.includes(`default-src 'none'; style-src 'sha256-${hash}'`), `${name}'s Content-Security-Policy pins its style`);
    assert.match(html, /<meta name="robots" content="noindex">/);
  }
});
