// The Hard pull section's safety (docs/adding-a-site.md, "A hard-pull application"): the engine's
// application guard (testStop.ts applicationStopReason), which judges each step before any button
// on it is clicked, and stops a real run there for the user to review and submit the application
// (a test run before filling it); fillApplication, which every hard-pull site fills with and which
// refuses a `next` that could send one; and what the app makes of the kind.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fillApplication, APPLICATION_NEXT, APPLICATION_SUBMIT } from "../src/main/adapters/kit/application";
import { APPLICATION_BUTTON, APPLICATION_CONSENT_BOX, applicationStopReason, type ApplicationStep, type StepWording } from "../src/main/adapters/testStop";
import type { AdapterContext, HardPullAdapter } from "../src/main/adapters/types";
import { siteCategory } from "../src/main/siteCategories";
import { isSimpleSignup, needsSsn } from "../src/main/simpleSignups";
import { outcomeOf } from "../src/main/siteOutcomes";
import { inSection, sectionKind, SITE_SECTIONS } from "../src/shared/types";

const on = (...lines: string[]): StepWording => ({ lines, behind: [] });
const step = (over: Partial<ApplicationStep> = {}): ApplicationStep => ({ advance: "Continue", final: "", boxes: [], ssn: false, ...over });

test("a step with nothing that may send the application may be gone on from", () => {
  assert.equal(applicationStopReason(step(), on("Tell us about yourself", "First name", "Last name", "Email address", "Continue")), "");
  assert.equal(applicationStopReason(step({ advance: "Next" }), on("Where do you live?", "Street address", "ZIP code")), "");
  // A box that agrees to nothing (paperless statements, an authorized user) is no consent.
  assert.equal(applicationStopReason(step({ boxes: [{ name: "Go paperless", haystack: "go paperless | paperless" }] }), on("Contact details")), "");
  assert.equal(applicationStopReason(step({ boxes: [{ name: "Add an authorized user", haystack: "would you like to add an additional user to your account? (optional) | what is an authorized user?" }] }), on("Additional card holder")), "");
});

test("the application's last step is never clicked, whatever its button says", () => {
  assert.equal(applicationStopReason(step({ advance: "", final: "Submit application" }), on("Review your application")), 'it is the application\'s last step, ending at "Submit application"');
  // A last step whose only button reads "Continue", as the site's submit names it.
  assert.equal(applicationStopReason(step({ advance: "", final: "Continue" }), on("Almost done")), 'it is the application\'s last step, ending at "Continue"');
});

test("a button to go on with that submits, applies, signs or agrees stops the run: never Next or Continue alone, nor Sign in", () => {
  for (const button of ["Submit", "Submit application", "Apply", "Apply now", "I agree and submit", "Agree & Continue", "Accept and continue", "Sign and submit", "E-sign", "Confirm", "Finish", "Complete my application", "Authorize", "Send"]) {
    assert.equal(applicationStopReason(step({ advance: button }), on("Review")), `its button "${button}" may send or agree to the application`, button);
    assert.ok(APPLICATION_BUTTON.test(button), button);
  }
  for (const button of ["Continue", "Next", "Next step", "Save and continue", "Sign in", "Sign up", "Back"]) assert.ok(!APPLICATION_BUTTON.test(button), button);
});

test("a box that agrees to the application, its terms, its credit check or an e-signature stops the run, and is the user's to tick", () => {
  for (const haystack of [
    "i have read and agree to the terms and conditions | terms",
    "i authorize capital one to obtain my credit report | creditauth",
    "i consent to receive disclosures electronically (e-sign) | esign",
    "i certify that the information i provided is accurate | certify",
    "i acknowledge the privacy notice | ack",
    "consumerreportconsent",
  ]) {
    assert.ok(APPLICATION_CONSENT_BOX.test(haystack), haystack);
    assert.match(applicationStopReason(step({ boxes: [{ name: "The box", haystack }] }), on("Almost done")), /^it holds the box "The box", which agrees to the application or its credit check$/);
  }
});

test("a step that asks the SSN may be the one that sends the application, as Purefy's prequalification was", () => {
  assert.equal(applicationStopReason(step({ ssn: true }), on("Social Security number", "Continue")), "it asks your Social Security number");
});

test("credit, hard-inquiry, e-signature and By clicking wording stops the run, on screen or behind a link", () => {
  const cases: Array<[string, RegExp]> = [
    ["By clicking Continue, you authorize us to obtain your credit report and agree to the Card Agreement.", /^it says "By clicking Continue, you authorize us/],
    ["Submitting this application results in a hard inquiry on your credit report.", /^it says "Submitting this application results in a hard inquiry/],
    ["We will check your credit with the credit bureaus.", /^it says /],
    ["Consent to Electronic Communications", /^it says "Consent to Electronic Communications"$/],
    ["By continuing, you certify that everything you entered is true and complete.", /^it says "By continuing, you certify/],
    ["You certify that the information above is true and correct.", /^it says "You certify that the information above is true and correct\."$/],
  ];
  for (const [line, want] of cases) assert.match(applicationStopReason(step(), on("Financial information", line, "Continue")), want, line);
  assert.match(applicationStopReason(step(), { lines: ["Financial information", "Continue"], behind: ["E-SIGN Act Disclosure and Consent"] }), /^it holds "E-SIGN Act Disclosure and Consent" behind a link or button$/);
  assert.match(applicationStopReason(step(), { lines: ["Income", "Continue"], behind: ["Credit Authorization"] }), /behind a link or button$/);
  // A notice to lift a credit freeze before applying sends nothing (U.S. Bank's, on every step), unless it says the step checks.
  assert.equal(applicationStopReason(step(), on("Let's get started", "If you placed a freeze on your credit report, please contact the credit bureau(s) to lift the freeze before you apply for this card.", "Continue")), "");
  assert.equal(applicationStopReason(step(), on("Before you begin: If you've frozen your credit, you'll need to unfreeze it.")), "");
  assert.match(applicationStopReason(step(), on("If you have a freeze on your credit report, we can't obtain your credit report when you click Continue.")), /^it says /);
  // A credit card's own name or rewards aren't credit wording.
  assert.equal(applicationStopReason(step(), on("Apply for the Cash Rewards credit card", "Earn 2% cash back", "Continue")), "");
});

test("fillApplication's buttons: Next and Continue move on; the final button is only known, never clicked", () => {
  for (const text of ["Next", "Continue", "Save and continue"]) assert.ok(APPLICATION_NEXT.test(text), text);
  for (const text of ["Submit", "Submit application", "I agree and submit", "Agree & Continue"]) {
    assert.ok(!APPLICATION_NEXT.test(text), text);
    assert.ok(APPLICATION_SUBMIT.test(text), text);
  }
  // A card's own page starts its application with "Apply now": no application's last step by default.
  assert.ok(!APPLICATION_SUBMIT.test("Apply now") && !APPLICATION_NEXT.test("Apply now"));
});

test("fillApplication refuses a next that could send the application, before the run touches the page", () => {
  const ctx = { cdp: null } as unknown as AdapterContext;
  for (const next of [/^(next|submit)$/i, /^apply/i, /agree/i, /^(continue|finish)$/i]) {
    assert.throws(() => fillApplication(ctx, { next }), /An application's next pattern matches/, next.source);
  }
});

const loan: HardPullAdapter = { kind: "hardpull", id: "acme-loan-apply", name: "Acme Personal Loan", startUrl: "https://apply.acme.example/", allowedDomains: ["acme.example"], fill: (ctx) => fillApplication(ctx) };

test("a hard-pull application is its own section beside the prequalifications, finance, asks the SSN, and is never a simple sign-up", () => {
  assert.deepEqual(SITE_SECTIONS, ["prequal", "hardpull", "signup", "simple", "quote"]);
  assert.equal(sectionKind("hardpull"), "hardpull");
  const info = { kind: "hardpull" as const, simple: false };
  assert.ok(inSection(info, "hardpull"));
  assert.ok(!inSection(info, "prequal"));
  assert.equal(siteCategory(loan, "acme.example"), "finance");
  // A store card's too, whatever its name says it sells.
  assert.equal(siteCategory({ ...loan, name: "Acme Home Store Card" }, "acmehome.example"), "finance");
  assert.ok(needsSsn(loan));
  assert.ok(!isSimpleSignup(loan));
});

test("an application filled for the user to submit is told as ready, under Needs you or in front of them", () => {
  assert.deepEqual(outcomeOf({ state: "needs-user", reason: "Application filled, ready for you to submit.", need: "review", ready: true }), { kind: "ready" });
  assert.deepEqual(outcomeOf({ state: "done", reason: "Application filled, ready for you to submit.", ready: true }), { kind: "ready" });
  assert.equal(outcomeOf({ state: "needs-user", reason: "A pop-up is covering the form." })?.kind, "needs-you");
});
