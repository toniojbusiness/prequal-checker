import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Squaremouth (travel insurance comparison), on its own site: "Create your customer account" with
 * the first and last name, email, the password twice and an optional quote number (left empty),
 * under an invisible reCAPTCHA (no box). "Create Account" creates it.
 */
export default {
  kind: "signup",
  id: "squaremouth-signup",
  name: "Squaremouth",
  startUrl: "https://www.squaremouth.com/register",
  allowedDomains: ["squaremouth.com"],
  category: "travel",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
