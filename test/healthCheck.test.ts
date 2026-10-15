// The health check's rules: how a site's test run is judged, its form compared with the last
// check's, the order sites are taken in, and when the next check is due.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { PageShape } from "../src/main/adapters/stepFiller";
import { checkOrder, fingerprintOf, formChange, HealthStore, healthFile, healthProfile, isDue, judge, keepsFingerprint } from "../src/main/healthCheck";
import { testProfile } from "./profile";
import type { HealthCheck } from "../src/shared/types";

/** Reversible, and not plaintext: a file read without it isn't the JSON written. */
const vault = {
  encrypt: (text: string) => Buffer.from(`enc:${Buffer.from(text).toString("base64")}`),
  decrypt: (data: Buffer) => {
    const s = data.toString();
    if (!s.startsWith("enc:")) throw new Error("not encrypted with this vault");
    return Buffer.from(s.slice(4), "base64").toString();
  },
};

const field = (label: string, control = "text"): PageShape["fields"][number] => ({ control: control as never, inputType: control, label, question: "", name: "", required: true, combobox: false, matched: null });
const shape = (...labels: string[]): PageShape => ({ page: 1, url: "https://example.com/", fields: labels.map((l) => field(l)), buttons: [] });

test("a site that reached its code page, create button or final step passed", () => {
  assert.deepEqual(judge({ kind: "signup", handOff: "The site is asking for a verification code. Complete it in the panel, then click Continue in the sidebar." }), { outcome: "passed", reason: "It reached its emailed-code step." });
  assert.deepEqual(judge({ kind: "signup", outcome: "final-step" }), { outcome: "passed", reason: "It filled up to its create button." });
  assert.deepEqual(judge({ kind: "prequal", outcome: "final-step" }), { outcome: "passed", reason: "It filled up to its final step." });
  assert.equal(judge({ kind: "signup", outcome: "existing-account" }).outcome, "passed");
});

test("bot checks, blocks and texted codes are told apart from a step not reached", () => {
  assert.deepEqual(judge({ kind: "signup", handOff: "The site is asking for a CAPTCHA. Complete it in the panel, then click Continue in the sidebar." }), { outcome: "bot-check", reason: "The site is asking for a CAPTCHA." });
  assert.deepEqual(judge({ kind: "signup", error: "x", blocked: "blocked the connection (ERR_CONNECTION_RESET)" }), { outcome: "bot-check", reason: "The site blocked the connection (ERR_CONNECTION_RESET)." });
  assert.deepEqual(judge({ kind: "signup", handOff: "The site is asking for the code Etsy texted you. Complete it in the panel, then click Continue in the sidebar." }), { outcome: "sms", reason: "It asks for a code texted to a phone." });
  assert.equal(judge({ kind: "signup", handOff: "The site is asking for a verification code.", texted: true }).outcome, "sms");
  assert.deepEqual(judge({ kind: "signup", handOff: "It needs Gender filled in. Then click Continue in the sidebar." }), { outcome: "unreached", reason: "It needs Gender filled in." });
  assert.deepEqual(judge({ kind: "prequal", error: "The site didn't load in 90 s" }), { outcome: "unreached", reason: "The site didn't load in 90 s." });
});

test("a form that changed, or a page it doesn't recognise, is a changed form", () => {
  assert.deepEqual(judge({ kind: "signup", outcome: "final-step", change: '"phone" was added' }), { outcome: "changed", reason: 'It filled up to its create button, and since the last check, "phone" was added.' });
  assert.deepEqual(judge({ kind: "signup", error: "Couldn't find the Join button" }), { outcome: "unreached", reason: "It couldn't find the Join button." });
  assert.deepEqual(judge({ kind: "signup", outcome: "unrecognized-page" }), { outcome: "changed", reason: "It stopped on a page with no questions it recognises." });
  assert.deepEqual(judge({ kind: "signup", error: "Couldn't find the Join button", change: '"email" was removed' }), { outcome: "changed", reason: 'It couldn\'t find the Join button, and since the last check, "email" was removed.' });
  assert.equal(keepsFingerprint("passed", "It filled up to its create button."), true);
  assert.equal(keepsFingerprint("changed", judge({ kind: "signup", outcome: "unrecognized-page", change: '"email" was removed' }).reason), false);
  assert.equal(keepsFingerprint("unreached", "x"), false);
});

test("forms are compared by their fields' wordings over the pages both checks reached", () => {
  const before = fingerprintOf([shape("Email *", "Password"), shape("First name")]);
  assert.equal(formChange(before, fingerprintOf([shape("email", "Password (optional)"), shape("First name")])), null, "case, * and (optional) don't count");
  assert.equal(formChange(before, fingerprintOf([shape("Email", "Password", "Phone number")])), '"phone number" was added', "a page not reached this time isn't compared");
  assert.equal(formChange(before, fingerprintOf([shape("Email address"), shape("First name")])), '"email address" was added and "email" and "password" were removed');
  assert.equal(formChange(undefined, before), null, "nothing to compare with the first time");
  const many = fingerprintOf([shape("a", "b", "c", "d", "e", "f")]);
  assert.equal(formChange(fingerprintOf([shape("z")]), many), '"a", "b", "c", "d" and 2 more were added and "z" was removed');
});

test("a check takes first the sites the last one didn't get to, then the longest unchecked", () => {
  const sites = ["a", "b", "c", "d"].map((id) => ({ id }));
  const last: HealthCheck = {
    startedAt: "2026-10-01T00:00:00Z", endedAt: "2026-10-01T02:00:00Z", stopping: false, full: true, concurrency: 3,
    sites: [
      { id: "a", name: "a", kind: "signup", state: "checked", outcome: "passed", reason: "", endedAt: "2026-10-01T01:30:00Z" },
      { id: "b", name: "b", kind: "signup", state: "checked", outcome: "skipped", reason: "", endedAt: "2026-10-01T00:10:00Z" },
      { id: "c", name: "c", kind: "signup", state: "checked", outcome: "passed", reason: "", endedAt: "2026-10-01T00:20:00Z" },
    ],
  };
  assert.deepEqual(checkOrder(sites, last).map((s) => s.id), ["b", "d", "c", "a"]);
  assert.deepEqual(checkOrder(sites, null).map((s) => s.id), ["a", "b", "c", "d"]);
});

test("a full check is due 7 days after the last one ended, or with none yet", () => {
  const now = Date.parse("2026-10-11T12:00:00Z");
  assert.equal(isDue(null, now), true);
  assert.equal(isDue("2026-10-05T12:00:00Z", now), false);
  assert.equal(isDue("2026-10-04T11:00:00Z", now), true);
});

test("a saved check the app closed during shows as cut short, its running sites not checked", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-health-"));
  try {
    const store = new HealthStore(() => healthFile(dir), vault);
    assert.deepEqual(store.view(null), { check: null, lastFull: null, due: true });
    store.save({
      check: { startedAt: "2026-10-11T10:00:00Z", stopping: false, full: true, concurrency: 3, sites: [{ id: "a", name: "a", kind: "signup", state: "running", reason: "", startedAt: "2026-10-11T10:00:00Z" }] },
      lastFull: "2026-10-09T10:00:00Z",
      fingerprints: {},
    });
    // Sealed: the sites checked and how they came out don't show in the file.
    assert.ok(!existsSync(path.join(dir, "health-check.json")));
    assert.doesNotMatch(readFileSync(healthFile(dir), "utf8"), /startedAt|running/);
    const view = store.view(null, Date.parse("2026-10-11T12:00:00Z"));
    assert.equal(view.due, false);
    assert.equal(view.check?.interrupted, true);
    assert.equal(view.check?.sites[0]?.state, "queued");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the owner's check fills in its test address; a customer's, their own, withholding their email, phone and SSN", () => {
  const owner = healthProfile(testProfile, "test_app_cp123@gmail.com");
  assert.equal(owner.profile.email, "test_app_cp123@gmail.com");
  assert.deepEqual(owner.withheld, [], "the test address takes the codes");
  const customer = healthProfile(testProfile, null);
  assert.equal(customer.profile, testProfile, "the customer's profile, as it is");
  assert.deepEqual(customer.withheld, [testProfile.email, testProfile.phone, testProfile.ssn]);
  assert.deepEqual(healthProfile({ ...testProfile, phone: " ", ssn: "" }, null).withheld, [testProfile.email], "only values the profile has");
});

test("a customer's site stopped before sending their details passed, however far it got", () => {
  assert.deepEqual(judge({ kind: "signup", withheld: true }), { outcome: "passed", reason: "It filled up to the step that sends your details, and stopped there." });
  assert.equal(judge({ kind: "prequal", withheld: true, change: '"phone" was added' }).outcome, "changed");
});
