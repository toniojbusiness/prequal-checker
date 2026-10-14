// Simple sign-ups (src/main/simpleSignups.ts): what a site's definition says it needs beyond its
// form, which sign-ups that leaves simple, and the build's check that a site's source says no more.
import assert from "node:assert/strict";
import test from "node:test";
import { adapters } from "../src/main/adapters";
import type { Adapter, SignupAdapter } from "../src/main/adapters/types";
import { isSimpleSignup, siteAsks, undeclaredAsks } from "../src/main/simpleSignups";
import { siteFamilies, siteFiles } from "../src/main/sites.generated";

const signup = (more: Partial<SignupAdapter> = {}): SignupAdapter => ({
  kind: "signup",
  id: "example-signup",
  name: "Example",
  startUrl: "https://www.example.com/join",
  allowedDomains: ["example.com"],
  fill: async () => "final-step",
  ...more,
});

test("a sign-up's emailed code or link, and its own asks, are what it needs beyond its form", () => {
  assert.deepEqual(siteAsks(signup()), []);
  assert.deepEqual(siteAsks(signup({ emailed: { from: ["example.com"] } })), ["emailed-code"]);
  assert.deepEqual(siteAsks(signup({ emailed: { from: ["example.com"], link: "example.com" } })), ["emailed-link"]);
  assert.deepEqual(siteAsks(signup({ asks: ["government-id"], emailed: { from: ["example.com"] } })), ["government-id", "emailed-code"]);
  assert.deepEqual(siteAsks(signup({ asks: ["emailed-link", "emailed-link"] })), ["emailed-link"]);
});

test("only a sign-up that needs none of them is simple, never a prequalification or a quote", () => {
  assert.equal(isSimpleSignup(signup()), true);
  assert.equal(isSimpleSignup(signup({ testRunSideEffect: "opens a chat window" })), true);
  assert.equal(isSimpleSignup(signup({ captchaAtSubmit: true })), true);
  assert.equal(isSimpleSignup(signup({ emailed: { from: ["example.com"] } })), false);
  assert.equal(isSimpleSignup(signup({ asks: ["emailed-code"] })), false);
  assert.equal(isSimpleSignup(signup({ asks: ["government-id"] })), false);
  const prequal: Adapter = { id: "example", name: "Example", startUrl: "https://www.example.com/", allowedDomains: ["example.com"], softPullPhrases: ["won't affect your credit score"], fill: async () => "final-step" };
  assert.equal(isSimpleSignup(prequal), false);
  const quote: Adapter = { kind: "quote", id: "example-quote", name: "Example", startUrl: "https://www.example.com/", allowedDomains: ["example.com"], fill: async () => "final-step" };
  assert.equal(isSimpleSignup(quote), false);
});

test("the build asks a sign-up to declare what its source shows it needs", () => {
  const blocker = `blockers: [{ text: /enter the code/i, what: "the code it emailed you", emailed: true }]`;
  assert.equal(undeclaredAsks(signup(), blocker).length, 1);
  assert.deepEqual(undeclaredAsks(signup({ emailed: { from: ["example.com"] } }), blocker), []);
  assert.deepEqual(undeclaredAsks(signup({ asks: ["emailed-code"] }), blocker), []);
  const license = `const QUESTIONS = [{ ...globalQuestion("driversLicenseState"), ask: [/^issuing authority\\b/] }];`;
  assert.match(undeclaredAsks(signup(), license)[0]!, /government ID question \(driversLicenseState\)/);
  assert.deepEqual(undeclaredAsks(signup({ asks: ["government-id"] }), license), []);
  assert.match(undeclaredAsks(signup(), "answer: (p) => text(p.ssn)")[0]!, /\(ssn\)/);
  // Words in a comment that only look alike are not a question.
  assert.deepEqual(undeclaredAsks(signup(), "/** Its free Passport account: no passport number is asked. */"), []);
  assert.equal(undeclaredAsks(signup({ testRunSideEffect: "emails you a verification code" }), "").length, 1);
  assert.deepEqual(undeclaredAsks(signup({ testRunSideEffect: "emails you a verification code", emailed: { from: ["example.com"] } }), ""), []);
  assert.deepEqual(undeclaredAsks(signup({ asks: ["sms-code" as never] }), ""), ['asks must list only "emailed-code", "emailed-link", "government-id"']);
});

test("most sign-ups are simple, and every one is simple exactly when nothing it declares says otherwise", () => {
  const signups = adapters.filter((a): a is SignupAdapter => a.kind === "signup");
  const simple = signups.filter(isSimpleSignup);
  assert.ok(simple.length > signups.length / 2, `${simple.length} of ${signups.length}`);
  for (const a of signups) assert.equal(isSimpleSignup(a), !a.emailed && !a.asks?.length, a.id);
  // A Shopify store's account takes the code it emails, every one of them.
  const shopify = siteFiles.filter(([file]) => siteFamilies[file] === "shopify-accounts").map(([, a]) => a);
  assert.ok(shopify.length > 0);
  for (const a of shopify) assert.equal(isSimpleSignup(a), false, a.id);
});

test("the sign-ups real runs found waiting for an emailed link, or asking a driver's license, are not simple", () => {
  // From the spool runs' logs: each one's page or reply after its create button (a site removed since is passed by).
  const found: Record<string, string> = {
    "wowafrican-signup": "emailed-link",
    "baggallini-signup": "emailed-link",
    "bluecollarworkwear-signup": "emailed-link",
    "smallslive-signup": "emailed-link",
    "tireagent-signup": "emailed-link",
    "villaway-signup": "emailed-link",
    "auctionninja-signup": "emailed-link",
    "enterprise-signup": "government-id",
  };
  for (const [id, ask] of Object.entries(found)) {
    const site = adapters.find((a) => a.id === id);
    if (!site) continue;
    assert.deepEqual(siteAsks(site), [ask], id);
    assert.equal(isSimpleSignup(site), false, id);
  }
});
