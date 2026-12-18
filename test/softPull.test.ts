// What a YOLO run reads on a prequalification's final step before submitting it, and on the page after.
import assert from "node:assert/strict";
import { test } from "node:test";
import { prequalResult, reviewMessage, submitDecision, submittedMessage } from "../src/main/adapters/softPull";
import { needOf } from "../src/shared/types";

/** Final-step wording that says the check is a soft pull, as the sites word it: each is submitted. */
const SOFT: string[] = [
  "Checking your eligibility for card offers won't hurt your credit score.",
  "Checking for offers won't affect your credit score.",
  "Checking won’t affect your credit score",
  "See your offers with no impact to your credit score.",
  "This will not affect your credit score.",
  "Get pre-approved without affecting your credit.",
  "I understand my credit score will not be affected.",
  "There's no hit to your credit score.",
  "No credit score impact",
  "A soft credit check is all we need.",
  "We'll obtain your credit report through a soft inquiry.",
  "Your credit score has not been impacted.",
  "No credit check required.",
  "See if I prequalify",
  "Check for Pre-Approval",
  "See if I am pre-approved",
  // Contractions: Capital One's final step (from 2026-11) and U.S. Bank's final button.
  "By selecting See if I’m pre-approved, I’m confirming that:",
  "See if you're pre-approved",
  "See if you’re pre-qualified",
];

for (const wording of SOFT) {
  test(`submits: ${wording}`, () => {
    const page = `Review your details\nName and address\n${wording}\nBack`;
    assert.deepEqual(submitDecision(page), { submit: true, wording });
  });
}

/** Final-step pages that don't say so, or mention a hard inquiry: each is left for review, with why. */
const PARKED: Array<[string, string, string]> = [
  ["Checking won't affect your credit score. Accepting an offer will result in a hard inquiry.", "it mentions a hard inquiry", "Accepting an offer will result in a hard inquiry."],
  ["No impact to your credit score. This is not a hard pull.", "it mentions a hard inquiry", "This is not a hard pull."],
  ["Submitting may lead to a hard credit inquiry", "it mentions a hard inquiry", "Submitting may lead to a hard credit inquiry"],
  ["By selecting See if I’m pre-approved, I’m confirming that:\nAccepting an offer will trigger a hard inquiry.", "it mentions a hard inquiry", "Accepting an offer will trigger a hard inquiry."],
  // "Hard" quoted or bracketed, beside soft-pull wording: Upstart's footnote, Mariner's, Prosper's card.
  ["This initial (soft) inquiry will not affect your credit score. If you accept your rate, we do another (hard) credit inquiry that will impact your credit score.", "it mentions a hard inquiry", "If you accept your rate, we do another (hard) credit inquiry that will impact your credit score."],
  ["Checking your offers will not impact your credit score.\nIf you accept a loan offer, we make a “hard” pull of your credit report.", "it mentions a hard inquiry", "If you accept a loan offer, we make a “hard” pull of your credit report."],
  ["Checking your offer won’t affect your credit score.\nIf you are approved, your credit report will reflect a hard credit posting.", "it mentions a hard inquiry", "If you are approved, your credit report will reflect a hard credit posting."],
  ["No impact to your credit score.\nA 'hard' inquiry follows once you sign.", "it mentions a hard inquiry", "A 'hard' inquiry follows once you sign."],
  ["Review your information and submit your application.", "it doesn't say checking won't affect your credit score", ""],
  ["Not all applicants qualify, and checking may affect your credit score.", "it doesn't say checking won't affect your credit score", ""],
  ["Submitting this application may impact your credit score.", "it doesn't say checking won't affect your credit score", ""],
  ["", "it doesn't say checking won't affect your credit score", ""],
];

for (const [page, why, wording] of PARKED) {
  test(`leaves for review: ${page || "(an empty page)"}`, () => {
    assert.deepEqual(submitDecision(page), { submit: false, wording, why });
  });
}

test("a site's own soft-pull phrases count, in any case", () => {
  assert.deepEqual(submitDecision("Our ZERO-IMPACT check takes a minute.", ["zero-impact check"]), { submit: true, wording: "Our ZERO-IMPACT check takes a minute." });
  assert.equal(submitDecision("Our zero-impact check takes a minute.").submit, false);
});

test("a hard inquiry anywhere on the page outweighs any soft-pull wording, a site's own included", () => {
  const page = "Checking won't affect your credit score.\nFAQ\nIf you accept, we'll make a hard inquiry.";
  assert.equal(submitDecision(page, ["checking won't affect your credit score"]).submit, false);
});

test("a site's own phrase never outweighs a hard inquiry on the same page, bracketed or not", () => {
  const page = "See your rate with no impact to your credit score.\nAfter you check your rate, you will need to consent to a (hard) credit inquiry.";
  assert.equal(submitDecision(page, ["no impact to your credit score"]).submit, false);
  // The same page without that sentence is submitted on the site's phrase.
  assert.deepEqual(submitDecision("See your rate with no impact to your credit score.", ["no impact to your credit score"]), { submit: true, wording: "See your rate with no impact to your credit score." });
});

test("words that only sit beside hard don't read as a hard inquiry", () => {
  for (const wording of ["Checking won't affect your credit score. It isn't hard: check your rate in minutes.", "Checking won't affect your credit score. We work hard, pulling the best offers for you."]) {
    assert.equal(submitDecision(wording).submit, true, wording);
  }
});

test("long wording is quoted cut at a word", () => {
  const long = `Checking won't affect your credit score, ${"and we will look at many things about your application ".repeat(4)}`.trim();
  const decision = submitDecision(long);
  assert.equal(decision.submit, true);
  assert.ok(decision.wording.length <= 163 && decision.wording.endsWith("..."), decision.wording);
});

const RESULTS: Array<[string, boolean, ReturnType<typeof prequalResult>]> = [
  ["We're checking.\nUnfortunately, we don't have an offer for you at this time.\nYour credit score has not been impacted.", false, { result: "declined", said: "Unfortunately, we don't have an offer for you at this time." }],
  ["Congratulations! You're pre-approved for the card.", false, { result: "approved", said: "Congratulations!" }],
  ["Here are your offers\nCard A\nCard B", false, { result: "offers", said: "Here are your offers" }],
  ["Thanks, we got it.", false, { result: "no-decision", said: "" }],
  // OneMain's next step asks for the full SSN: offers named there aren't a decision.
  ["To see your prequalified offers, enter your full SSN.", true, { result: "no-decision", said: "" }],
  ["Unfortunately, we couldn't verify you. We are unable to offer you a loan.", true, { result: "declined", said: "Unfortunately, we couldn't verify you." }],
  // Barclays' decision page, with nothing else that declines.
  ["Thanks for your interest\nWe can’t match you with an offer at this time. In 7–10 business days you will receive a notification.", false, { result: "declined", said: "We can’t match you with an offer at this time." }],
];

for (const [page, formStep, outcome] of RESULTS) {
  test(`after submitting, ${outcome.result}: ${page.split("\n")[0]}`, () => {
    assert.deepEqual(prequalResult(page, formStep), outcome);
  });
}

test("summaries quote the page's wording and the site's answer", () => {
  assert.equal(
    submittedMessage("Checking won't affect your credit score.", { result: "declined", said: "Unfortunately, we don't have an offer for you at this time." }),
    'Submitted, as its page says "Checking won\'t affect your credit score." Declined: "Unfortunately, we don\'t have an offer for you at this time."',
  );
  assert.equal(
    submittedMessage("See if I prequalify", { result: "no-decision", said: "" }),
    'Submitted, as its page says "See if I prequalify". No decision yet: the site shows another step or nothing it decided.',
  );
  assert.equal(submittedMessage("No credit check required.", { result: "approved", said: "" }), 'Submitted, as its page says "No credit check required." Approved.');
});

test("one left for review says why, quoting the wording, and goes under To review", () => {
  const hard = reviewMessage({ submit: false, wording: "Accepting an offer will result in a hard inquiry.", why: "it mentions a hard inquiry" });
  assert.equal(hard, 'Filled up to its final step but not submitted, as it mentions a hard inquiry: "Accepting an offer will result in a hard inquiry." Review before submitting: run it again to see it in the panel.');
  assert.equal(needOf(hard), "review");
  const none = reviewMessage({ submit: false, wording: "", why: "it doesn't say checking won't affect your credit score" });
  assert.equal(none, "Filled up to its final step but not submitted, as it doesn't say checking won't affect your credit score. Review before submitting: run it again to see it in the panel.");
  assert.equal(needOf(none), "review");
});
