import { fillSteps, type FillOutcome, type StepRules } from "../stepFiller";
import type { Adapter, AdapterContext } from "../types";

/** Whether a site is a review-only rate check (PrequalAdapter.reviewOnly): filled for the user to submit, never submitted by the app. */
export function isReviewOnly(adapter: Adapter): boolean {
  return (adapter.kind === undefined || adapter.kind === "prequal") && adapter.reviewOnly === true;
}

/**
 * Buttons a rate check is sent with, or agreed to: a review-only rate check's `next` and `skip`
 * may match none of them, as the app never clicks one.
 */
const SENDS = ["Check my rate", "Check your rate", "Check Your Rate", "See my rate", "See my offers", "See your offers", "Get my rate", "Check for offers", "See if I prequalify", "See if I pre-qualify", "Get pre-qualified", "Submit", "Agree and continue", "Agree & Continue", "I agree", "Accept and continue", "Create account"];

/**
 * A review-only rate check filled from the profile (PrequalAdapter.reviewOnly): a lender's own
 * soft-pull rate check whose pages also say a hard inquiry follows once an offer is accepted, so
 * the app fills it for the user to review and submit and never submits it, in any mode
 * (StepRules.reviewOnly, which this sets and fillSteps enforces whatever the run says). `next` and
 * `skip` may not match a button that sends or agrees to the check, checked here before the run
 * touches the page; `submit` only names the final button, which is never clicked.
 */
export function fillRateCheck(ctx: AdapterContext, rules: StepRules): Promise<FillOutcome> {
  for (const text of SENDS) {
    for (const [name, pattern] of [["next", rules.next], ["skip", rules.skip]] as const) {
      if (pattern?.test(text)) throw new Error(`A rate check's ${name} pattern matches "${text}", which may send it: ${pattern.source}`);
    }
  }
  return fillSteps(ctx, { ...rules, reviewOnly: true });
}
