import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Sequencing.com (DNA analysis and wellness reports; the account is free, tests are paid), on its
 * own site: the sign-up form asks first name, an optional last name, the email and a password,
 * with a required "I have read and agree to Sequencing's" terms box, ticked. "Sign Up" creates the
 * account; no test is ever ordered.
 */
export default {
  kind: "signup",
  id: "sequencing-signup",
  name: "Sequencing.com",
  startUrl: "https://sequencing.com/sign-up/new-account",
  allowedDomains: ["sequencing.com"],
  category: "health",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
