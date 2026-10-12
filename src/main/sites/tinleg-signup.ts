import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Tin Leg (travel insurance), on its own site: "Create a Tin Leg Customer Account" with the first
 * and last name, email and the password twice, under an invisible reCAPTCHA (no box). "Create
 * Account" creates it; no policy number is asked.
 */
export default {
  kind: "signup",
  id: "tinleg-signup",
  name: "Tin Leg",
  startUrl: "https://secure.tinleg.com/customer/sign_up",
  allowedDomains: ["tinleg.com"],
  category: "travel",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
