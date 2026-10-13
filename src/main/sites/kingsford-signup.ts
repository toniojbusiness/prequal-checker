import { clickButtonIfShown } from "../adapters/kit/popups";
import { choice, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its step 2 asks, both required, the grill the user has and how experienced a griller they are:
 * the profile has no grill, so "None, but I'm interested in grilling." for both.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "grillType", ask: [/\bsign-up-grill-type\b/], controls: ["radio"], answer: () => choice(/^none, but i'?m interested in grilling\.?$/i) },
  { id: "grillExperience", ask: [/\bsign-up-experience\b/], controls: ["radio"], answer: () => choice(/^none, but i'?m interested in grilling\.?$/i) },
];

/**
 * Kingsford's free member account (Clorox): its "Create Account" tab has "Step 1 of 2" with name,
 * email and password (its email and text switches left off), then "Continue" leads to step 2, whose
 * "Continue" makes the account.
 */
export default {
  kind: "signup",
  id: "kingsford-signup",
  name: "Kingsford",
  startUrl: "https://www.kingsford.com/my-account/login/",
  allowedDomains: ["kingsford.com", "clorox.com"],
  category: "services",
  async fill(ctx) {
    await clickButtonIfShown(ctx.cdp, /^create account$/i, 10_000);
    await waitForBox(ctx, /e-?mail/i);
    // Both steps end in "Continue": step 2's makes the account.
    return fillSteps(ctx, { next: /^continue$/i, nextOnlyIfText: /\bstep 1 of 2\b/i, submit: /^continue$/i, submitOnlyIfText: /\bstep 2 of 2\b/i, signUp: true, questions: QUESTIONS, maxSteps: 3 });
  },
} satisfies SignupAdapter;
