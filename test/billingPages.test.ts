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
  assert.deepEqual(Object.keys(rendered), ["success", "cancel", "done"]);
  const billing = readFileSync("backend/src/lib/billing.ts", "utf8");
  for (const name of Object.keys(rendered)) assert.ok(billing.includes(`/billing/${name}.html`), `backend/src/lib/billing.ts gives Stripe billing/${name}.html`);
  assert.match(rendered.success ?? "", /<h1>Thank you<\/h1>/);
  assert.match(rendered.success ?? "", /Saving a card for OneProfile Run charges nothing now: each run is charged as it starts\./);
  assert.match(rendered.cancel ?? "", /You weren&#39;t charged|You weren't charged/);
  // The free trial: what a plan does to it, and that a checkout left takes none of it.
  assert.match(rendered.success ?? "", /free trial&#39;s place|free trial's place/);
  assert.match(rendered.cancel ?? "", /free trial, the sign-ups it has left are still yours/);
  for (const html of Object.values(rendered)) assert.match(html, /return to OneProfile|Return to OneProfile/);
});

test("the pages load nothing: no script, link or image, their one style pinned by its hash", () => {
  for (const [name, html] of Object.entries(rendered)) {
    assert.doesNotMatch(html, /<script|<link|<img|src=|https?:\/\//, name);
    const style = /<style>([\s\S]*)<\/style>/.exec(html)?.[1] ?? "";
    const hash = createHash("sha256").update(style).digest("base64");
    assert.ok(html.includes(`default-src 'none'; style-src 'sha256-${hash}'`), `${name}'s Content-Security-Policy pins its style`);
    assert.match(html, /<meta name="robots" content="noindex">/);
  }
});
