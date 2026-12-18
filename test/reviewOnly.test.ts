// Review-only rate checks (docs/adding-a-site.md, "A review-only rate check"): a lender's soft-pull
// rate check whose pages also say a hard inquiry follows once an offer is accepted. The app fills
// it for the user to review and submit and never submits it, in any mode: the engine's runGuard,
// which fillSteps goes by whatever the run says; fillRateCheck, which every such site fills with;
// and what the app makes of one filled.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fillRateCheck, isReviewOnly } from "../src/main/adapters/kit/rateCheck";
import { rateCheckMessage, softPullSaid, submitDecision } from "../src/main/adapters/softPull";
import { runGuard, type StepRules } from "../src/main/adapters/stepFiller";
import type { AdapterContext, HardPullAdapter, PrequalAdapter, SignupAdapter } from "../src/main/adapters/types";
import { outcomeOf } from "../src/main/siteOutcomes";
import { needOf } from "../src/shared/types";

const RULES: StepRules = { next: /^continue$/i, submit: /^check your rate$/i };
/** A run that would submit: a YOLO run's prequalSubmit, and an older app's allowSubmit beside it. */
const submitting = (): AdapterContext => ({ cdp: null, allowSubmit: true, prequalSubmit: { phrases: ["won't impact your credit score"], report: () => undefined } }) as unknown as AdapterContext;

test("a review-only rate check's run can't submit it, whatever the run says: allowSubmit and prequalSubmit count for nothing", () => {
  const { ctx, rules, reviewOnly, hardPull } = runGuard(submitting(), { ...RULES, reviewOnly: true });
  assert.equal(reviewOnly, true);
  assert.equal(hardPull, false);
  assert.equal(ctx.allowSubmit, false);
  assert.equal(ctx.prequalSubmit, undefined);
  assert.equal(rules.reviewOnly, true);
});

test("its rules can't make it a sign-up or a quote, which click their final button, nor go on through an account step", () => {
  const { rules } = runGuard(submitting(), { ...RULES, reviewOnly: true, signUp: true, quote: { ownNext: true }, account: /^create account$/i });
  assert.equal(rules.signUp, undefined);
  assert.equal(rules.quote, undefined);
  assert.equal(rules.account, undefined);
  // Its own wording rules stay: the standing notice a test run reads past, the buttons it knows.
  const notice = /^Soft inquiries can only be seen by you\.$/;
  const kept = runGuard(submitting(), { ...RULES, reviewOnly: true, standingNotice: notice }).rules;
  assert.equal(kept.standingNotice, notice);
  assert.equal(kept.next, RULES.next);
  assert.equal(kept.submit, RULES.submit);
});

test("any other prequalification's run is left as it was called: a YOLO run still submits one whose page says it is a soft pull", () => {
  const ctx = submitting();
  const guarded = runGuard(ctx, RULES);
  assert.equal(guarded.reviewOnly, false);
  assert.equal(guarded.ctx, ctx);
  assert.equal(guarded.rules, RULES);
  assert.ok(guarded.ctx.prequalSubmit);
  // The shared decision is what it was: soft-pull wording submits, a hard inquiry beside it doesn't.
  assert.equal(submitDecision("Checking your rate won't impact your credit score.").submit, true);
  assert.equal(submitDecision("Checking your rate won't impact your credit score.\nWhen your loan is funded, we perform a hard inquiry on your credit report.").submit, false);
});

test("a hard-pull application's run stays a hard-pull application's, whatever else its rules say", () => {
  const { ctx, rules, hardPull, reviewOnly } = runGuard(submitting(), { ...RULES, hardPull: true, reviewOnly: true, signUp: true });
  assert.equal(hardPull, true);
  assert.equal(reviewOnly, false);
  assert.equal(ctx.hardPull, true);
  assert.equal(ctx.allowSubmit, false);
  assert.equal(ctx.prequalSubmit, undefined);
  assert.equal(rules.signUp, undefined);
  // Said by the run alone (the app's AdapterContext.hardPull), the same.
  assert.equal(runGuard({ ...submitting(), hardPull: true }, RULES).ctx.prequalSubmit, undefined);
});

test("fillRateCheck refuses a next or skip that could send the check, before the run touches the page", () => {
  const ctx = { cdp: null } as unknown as AdapterContext;
  for (const next of [/^(continue|check your rate)$/i, /check my rate/i, /^see my offers$/i, /^submit$/i, /^(next|create account)$/i]) {
    assert.throws(() => fillRateCheck(ctx, { ...RULES, next }), /A rate check's next pattern matches/, next.source);
  }
  assert.throws(() => fillRateCheck(ctx, { ...RULES, skip: /^(skip|submit)$/i }), /A rate check's skip pattern matches "Submit"/);
  // Buttons that only move between steps are let through to the run, which judges each step as it goes
  // (with no page to run on, the call then fails inside fillSteps, not on its pattern).
  for (const next of [/^continue$/i, /^(save (&|and) )?continue$|^next$/i, /^accept and continue$/i]) {
    assert.doesNotThrow(() => { void fillRateCheck(ctx, { ...RULES, next }).catch(() => undefined); }, next.source);
  }
});

const loan: PrequalAdapter = { id: "acme-loan", name: "Acme Personal Loan", startUrl: "https://www.acme.example/rate", allowedDomains: ["acme.example"], softPullPhrases: ["won't impact your credit score"], reviewOnly: true, fill: (ctx) => fillRateCheck(ctx, RULES) };

test("only a prequalification that says so is review-only", () => {
  assert.ok(isReviewOnly(loan));
  assert.ok(isReviewOnly({ ...loan, kind: "prequal" }));
  const { reviewOnly: _, ...plain } = loan;
  assert.ok(!isReviewOnly(plain));
  assert.ok(!isReviewOnly({ kind: "hardpull", id: "acme-apply", name: "Acme", startUrl: "https://www.acme.example/", allowedDomains: ["acme.example"], fill: loan.fill } satisfies HardPullAdapter));
  assert.ok(!isReviewOnly({ kind: "signup", id: "acme-signup", name: "Acme", startUrl: "https://www.acme.example/", allowedDomains: ["acme.example"], fill: loan.fill } satisfies SignupAdapter));
});

const UPGRADE_FOOTNOTE = "* When you check your rate and review loan offers, we perform a soft inquiry on your credit report, which won't impact your credit score. Soft inquiries can only be seen by you. When your loan is funded, we perform a hard inquiry on your credit report, which may impact your credit score and can be viewed by third parties.";

test("the user is shown the lender's own soft-inquiry sentence, from a page the shared decision would never submit", () => {
  const page = `Last step before you get your rate\nEmail Address\nPassword\nCheck Your Rate\n${UPGRADE_FOOTNOTE}`;
  assert.equal(submitDecision(page, loan.softPullPhrases).submit, false);
  const said = softPullSaid(page, loan.softPullPhrases);
  assert.equal(said, "* When you check your rate and review loan offers, we perform a soft inquiry on your credit report, which won't impact your credit score.");
  // The site's own phrase alone finds it too, and a page that says nothing of the kind gives nothing.
  assert.equal(softPullSaid("Your rate\nNo commitment: zero credit impact today.", ["zero credit impact"]), "No commitment: zero credit impact today.");
  assert.equal(softPullSaid("Last step\nEmail Address\nCheck Your Rate"), "");
  assert.equal(softPullSaid("We perform a hard inquiry on your credit report."), "");
});

test("one filled says it is ready for the user to submit, quoting that sentence, in front of them and under Needs you", () => {
  const said = "Checking your rate won't impact your credit score.";
  assert.equal(rateCheckMessage(said, false), 'Prequalification filled, ready for you to submit. Its page says "Checking your rate won\'t impact your credit score." Review it in the panel and submit it yourself: OneProfile never submits this one.');
  assert.equal(rateCheckMessage("", false), "Prequalification filled, ready for you to submit. Review it in the panel and submit it yourself: OneProfile never submits this one.");
  const parked = rateCheckMessage(said, true);
  assert.equal(parked, 'Prequalification filled, ready for you to submit. Its page says "Checking your rate won\'t impact your credit score." Run it again to review it in the panel and submit it yourself.');
  assert.equal(rateCheckMessage("", true), "Prequalification filled, ready for you to submit. Run it again to review it in the panel and submit it yourself.");
  // Told as ready, the kind a filled hard-pull application has: never as failed or as a problem.
  assert.deepEqual(outcomeOf({ state: "needs-user", reason: parked, need: "review", ready: true }), { kind: "ready" });
  assert.deepEqual(outcomeOf({ state: "done", reason: rateCheckMessage(said, false), ready: true }), { kind: "ready" });
  assert.equal(needOf(parked), "review");
});
