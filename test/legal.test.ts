// The terms and privacy pages (scripts/legal.mjs): what they render to, that they load nothing
// from anywhere, which placeholders are left, and that only final documents may go to prod. Run in
// plain Node, as npm run legal runs it.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import termsConfig from "../config/terms.json";
import { REASON_LENGTH } from "../src/main/siteOutcomes";
import { FRESH_MS, MESSAGES_PER_STORE, WINDOW_MS } from "../src/main/welcomeOffers";

interface Doc {
  name: string;
  meta: { title: string; version: string; effective: string; status: string };
  html: string;
  placeholders: string[];
}

/** `expression` evaluated with legal.mjs's exports in scope, in plain Node. */
function legal(expression: string): unknown {
  const script = path.resolve("scripts/legal.mjs");
  const code = `import(${JSON.stringify(script)}).then((l) => console.log(JSON.stringify((${expression})(l))))`;
  return JSON.parse(execFileSync(process.execPath, ["-e", code], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
}

const docs = legal(`(l) => l.renderAll()`) as Doc[];
const terms = docs.find((d) => d.name === "terms-of-service")!;
const privacy = docs.find((d) => d.name === "privacy-policy")!;

test("both documents are version 2027-02, the version the sign-up records, final and effective 2027-01-01", () => {
  assert.deepEqual(docs.map((d) => d.name), ["terms-of-service", "privacy-policy"]);
  for (const doc of docs) {
    assert.equal(doc.meta.version, "2027-02");
    assert.equal(doc.meta.version, termsConfig.version, "the version the backend asks every account for");
    assert.equal(doc.meta.status, "final");
    assert.equal(doc.meta.effective, "2027-01-01");
    assert.doesNotMatch(doc.html, /Draft for review|\(draft\)/);
    assert.match(doc.html, /Version 2027-02\. Effective 2027-01-01/);
  }
});

test("no placeholder is left", () => {
  for (const doc of docs) {
    assert.deepEqual(doc.placeholders, [], doc.name);
    assert.doesNotMatch(doc.html, /\[[A-Z][A-Z ]+[\]:]/, `${doc.name} has a placeholder left`);
  }
});

test("the privacy policy says what site outcomes send and keep, from which version, and how to turn them off, as the app and backend do", () => {
  const text = privacy.html.replace(/<[^>]+>/g, "");
  // The version that first says it, which the app and backend wait for; a later one says it too.
  assert.equal(termsConfig.siteOutcomes, "2026-12");
  assert.ok(privacy.meta.version >= termsConfig.siteOutcomes);
  assert.match(text, /Once you accept the 2026-12 version of this policy or a later one/);
  assert.match(text, new RegExp(`one line of at most ${REASON_LENGTH} characters`));
  // backend/src/lib/siteOutcomes.ts' OUTCOME_DAYS.
  assert.match(text, /deleted about 30 days after their day/);
  assert.match(text, /untick Help improve sites on the Account card/);
  assert.match(text, /Until you accept it, nothing is sent/);
  const termsText = docs.find((d) => d.name === "terms-of-service")!.html.replace(/<[^>]+>/g, "");
  assert.match(termsText, /unless you turn off Help improve sites/);
});

test("from 2027-01, both documents say what the Hard pull section does: the app fills a credit application, never submits it, and the user's submit is a hard inquiry", () => {
  assert.equal(termsConfig.hardPull, "2027-01", "the version that first says it, whose acceptance screen tells an account of an earlier one");
  assert.ok(terms.meta.version >= termsConfig.hardPull && privacy.meta.version >= termsConfig.hardPull);
  const plain = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#39;/g, "'");
  const termsText = plain(terms.html);
  // Section 5: the free trial doesn't cover them (a paid plan's, as plan.ts says).
  assert.match(termsText, /prequalifications, hard pull applications and quotes need a plan/);
  // Section 8, beside the soft-pull rule.
  assert.match(termsText, /Hard pull applications are never submitted by the app\. In the Hard pull section the app fills a Third-Party Site's credit application from your profile up to the step that sends it, or the step that asks for your Social Security number, and stops there; you review and submit it yourself\. Submitting it is a hard inquiry, which can lower your credit score\./);
  assert.match(termsText, /It doesn't submit full credit applications\./);
  const privacyText = plain(privacy.html);
  assert.match(privacyText, /submits it from your computer \(or, for a hard pull application, leaves it for you to submit\), as you instructed/);
  // The outcome kinds sent (backend/src/lib/siteOutcomes.ts OUTCOME_KINDS, "ready" among them).
  assert.match(privacyText, /an account made, an account already there, a hard pull application filled for you to submit, left out, failed, or waiting on you/);
});

test("from 2027-02, the privacy policy says what Welcome offers reads in Gmail, keeps and sends, as the app does", () => {
  assert.equal(termsConfig.welcomeOffers, "2027-02", "the version that first says it, which the app waits for");
  assert.ok(privacy.meta.version >= termsConfig.welcomeOffers);
  const text = privacy.html.replace(/<[^>]+>/g, "").replace(/&#39;/g, "'");
  assert.match(text, /It lets the app do three things for you/);
  assert.match(text, /only for the three features you ask it for/);
  assert.match(text, /Welcome offers is off until you turn it on, and each profile has its own/);
  // welcomeOffers.ts' FRESH_MS, WINDOW_MS, MESSAGES_PER_STORE, and the half hour for a sign-up saved before its run's start was.
  assert.equal(FRESH_MS, 60 * 60_000);
  assert.match(text, /when you open its list \(if an hour has passed since the last time\) and when you click Check now, and at no other time/);
  assert.ok(text.includes(`received in the ${WINDOW_MS / (24 * 60 * 60_000)} days after that sign-up`));
  assert.ok(text.includes(`up to ${MESSAGES_PER_STORE} of those emails, leaving out Spam and Trash`));
  assert.match(text, /from 30 minutes before that run ended/);
  assert.match(text, /Banks, health care, schools, employers and other services are left out/);
  // Nothing of it reaches the servers, in a backup either (backupSync.test.ts); the move file is the user's own to carry.
  assert.match(text, /\(Welcome offers\)\. Nothing from your email reaches us\./);
  assert.match(text, /They are never part of your backup, not even encrypted: no email, no offer, and not even how many there are, is ever sent to us/);
  assert.match(text, /never your Gmail connection, your welcome offers, YOLO history or logs/);
  assert.match(text, /That information is read on your computer and never transferred to us\./);
  assert.doesNotMatch(text, /email reaches us in|transferred to us in/);
  // The Terms don't name what Gmail is read for.
  assert.doesNotMatch(terms.html, /welcome offers/i);
});

test("a page loads nothing from anywhere: no script, stylesheet, image or font, and its one style pinned by its CSP", () => {
  for (const doc of docs) {
    assert.doesNotMatch(doc.html, /<script|<link|<img|<iframe|<object|<embed|@import|url\(|\sstyle=|\son[a-z]+=/i);
    const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(doc.html)?.[1];
    assert.ok(csp && csp.startsWith("default-src 'none'; style-src 'sha256-"), doc.name);
    const style = /<style>([\s\S]*?)<\/style>/.exec(doc.html)?.[1] ?? "";
    assert.ok(csp.includes(`'sha256-${createHash("sha256").update(style).digest("base64")}'`), `${doc.name}'s CSP doesn't hold its style's hash`);
    assert.equal(doc.html.match(/<style>/g)?.length, 1);
  }
});

test("a page is accessible and fits a phone: English, a viewport, light and dark, one h1, and contents linking to each section", () => {
  for (const doc of docs) {
    assert.match(doc.html, /^<!doctype html>\n<html lang="en">/);
    assert.match(doc.html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
    assert.match(doc.html, /<meta name="color-scheme" content="light dark">/);
    assert.match(doc.html, /prefers-color-scheme: dark/);
    assert.equal(doc.html.match(/<h1[ >]/g)?.length, 1);
    const ids = new Set([...doc.html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
    const anchors = [...doc.html.matchAll(/<a href="#([^"]+)"/g)].map((m) => m[1]);
    assert.ok(anchors.length >= 10, doc.name);
    for (const anchor of anchors) assert.ok(ids.has(anchor), `${doc.name} links to #${anchor}, which isn't there`);
    // Every table scrolls by itself on a narrow screen, reachable by keyboard.
    assert.equal(doc.html.match(/<table>/g)?.length, doc.html.match(/<div class="table" role="region" aria-label="Table" tabindex="0"><table>/g)?.length);
  }
});

test("each links to the other by a relative name, which works at the stable and the versioned paths", () => {
  assert.match(terms.html, /<a href="privacy-policy.html">Privacy Policy<\/a>/);
  assert.match(privacy.html, /<a href="terms-of-service.html">Terms of Service<\/a>/);
});

test("they go up as each version's copy first, then the names the app links to, cached 5 minutes", () => {
  assert.deepEqual(legal(`(l) => l.uploadKeys("2026-10").map((u) => u.key)`), [
    "legal/2026-10/terms-of-service.html",
    "legal/2026-10/privacy-policy.html",
    "legal/terms-of-service.html",
    "legal/privacy-policy.html",
  ]);
  assert.equal(legal(`(l) => l.CACHE_CONTROL`), "public, max-age=300");
});

test("prod takes only final documents, and a final document can't hold a placeholder", () => {
  const final = (body: string) => `---\\ntitle: Terms of Service\\nversion: 2026-10\\neffective: 2026-11-01\\nstatus: final\\n---\\n${body}\\n`;
  const draft = `[l.render("terms-of-service", "${final("Write to [CONTACT EMAIL].").replace("status: final", "status: draft")}")]`;
  assert.equal(legal(`(l) => { for (const env of ["dev", "staging", "prod"]) l.checkPublishable(env, l.renderAll()); return true; }`), true);
  assert.equal(legal(`(l) => { l.checkPublishable("dev", ${draft}); l.checkPublishable("staging", ${draft}); return true; }`), true);
  assert.throws(() => legal(`(l) => l.checkPublishable("prod", ${draft})`), /prod takes final documents only/);
  assert.equal(legal(`(l) => l.render("terms-of-service", "${final("Write to us at help@example.com.")}").placeholders.length`), 0);
  assert.throws(() => legal(`(l) => l.render("terms-of-service", "${final("Write to [CONTACT EMAIL].")}")`), /final but still has placeholders: CONTACT EMAIL/);
});

test("a document's front matter must give a title, a year-month version, an effective date and a status", () => {
  assert.throws(() => legal(`(l) => l.parse("no front matter")`), /no front matter/);
  assert.throws(() => legal(`(l) => l.parse("---\\ntitle: T\\nversion: 2026-10-01\\neffective: x\\nstatus: draft\\n---\\n")`), /year and month/);
  assert.throws(() => legal(`(l) => l.parse("---\\ntitle: T\\nversion: 2026-10\\neffective: x\\nstatus: published\\n---\\n")`), /draft or final/);
  assert.throws(() => legal(`(l) => l.parse("---\\ntitle: T\\nversion: 2026-10\\nstatus: draft\\n---\\n")`), /no effective/);
});
