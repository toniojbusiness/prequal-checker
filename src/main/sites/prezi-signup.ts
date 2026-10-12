import { choice, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** "Occupation" (Student, Educator, Business, Other): the profile has no answer, so "Other". */
const QUESTIONS: SiteQuestion[] = [{ id: "occupationKind", ask: [/^\s*occupation\s*$/i, /\bsignup-occupation\b/i], controls: ["select"], answer: () => choice(/^other$/i) }];

/**
 * Prezi (presentations), on its own site: the free Basic plan from one form with the first and last
 * name, email, a password, the occupation (Other) and a terms box (ticked), under an invisible
 * reCAPTCHA Enterprise badge (no box). "Continue" creates it.
 */
export default {
  kind: "signup",
  id: "prezi-signup",
  name: "Prezi",
  startUrl: "https://prezi.com/signup/",
  allowedDomains: ["prezi.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
