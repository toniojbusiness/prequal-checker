import { check, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its two "I accept Coast Hotels ..." boxes agree to the rewards program's terms and privacy
 * policy, and "Join Now" asks for both.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "termsAgreement", ask: [/^i accept coast hotels\b/], controls: ["checkbox"], answer: () => check() },
];

/**
 * Coast Hotels' guest portal: "Create a Coast Rewards Account" asks title, first and last name,
 * email and password twice, with two acceptance boxes. "Join Now" ("Sign Up" before) makes the free
 * rewards account ("Sign Up Success") and emails a link that confirms it, which Gmail opens in the panel.
 */
export default {
  kind: "signup",
  id: "coasthotels-signup",
  name: "Coast Hotels (Coast Rewards)",
  startUrl: "https://www.coasthotels.com/guest-portal/sign-up",
  allowedDomains: ["coasthotels.com", "galaxy.tf"],
  category: "travel",
  emailed: { from: ["coasthotels.com"], link: "coasthotels.com" },
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^(sign up|join now)$/i, signUp: true, form: 'form:has(input[type="password"])', questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
