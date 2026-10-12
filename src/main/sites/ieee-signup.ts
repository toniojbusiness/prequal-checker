import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * IEEE, on its own site: "Create an IEEE Account" with the first, middle and last name, email, the
 * password twice, a security question and answer (the profile's), country and the terms box
 * (ticked), under an invisible reCAPTCHA badge (no box). "Create Account" creates the free
 * non-member account.
 */
export default {
  kind: "signup",
  id: "ieee-signup",
  name: "IEEE",
  startUrl: "https://www.ieee.org/profile/public/createwebaccount/showCreateAccount.html",
  allowedDomains: ["ieee.org"],
  category: "education",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
