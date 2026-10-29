import { check, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its terms box reads "By completing this form and using this website, you agree to be bound by ...": the terms question's, ticked. */
const QUESTIONS: SiteQuestion[] = [{ id: "termsAgreement", ask: [/\byou agree to be bound\b/i], controls: ["checkbox"], answer: () => check() }];

/**
 * CycleBar, on Xponential Fitness's member portal (as Club Pilates): one form with the first and
 * last name, email, phone, the password twice, date of birth and a terms box (ticked), with the
 * home studio the portal preselects. "Sign Up" creates the free member account.
 */
export default {
  kind: "signup",
  id: "cyclebar-signup",
  name: "CycleBar",
  startUrl: "https://members.cyclebar.com/auth/register",
  allowedDomains: ["cyclebar.com", "xpoprod.com"],
  category: "fitness",
  platform: "xponential",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
