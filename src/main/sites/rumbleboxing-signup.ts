import { check, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its terms box reads "By completing this form and using this website, you agree to be bound by
 * ...": the terms question's, ticked.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "termsAgreement", ask: [/\byou agree to be bound\b/i], controls: ["checkbox"], answer: () => check() }];

/**
 * Rumble Boxing, on Xponential Fitness's member portal (as Club Pilates): one form with the first
 * and last name, email, phone, the password twice, date of birth, a terms box (ticked) and the home
 * studio (a Henderson one preselected). "Sign Up" creates the free member account.
 */
export default {
  kind: "signup",
  id: "rumbleboxing-signup",
  name: "Rumble Boxing",
  startUrl: "https://members.rumbleboxinggym.com/auth/register",
  allowedDomains: ["rumbleboxinggym.com", "xpoprod.com"],
  category: "fitness",
  platform: "xponential",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
