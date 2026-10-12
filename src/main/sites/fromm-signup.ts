import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Fromm Family Pet Food, on its own site: "Register" is one form with the first and last name,
 * email, phone, the password twice and an email box (unticked), under an invisible reCAPTCHA badge
 * (no box). "Register" creates the free account.
 */
export default {
  kind: "signup",
  id: "fromm-signup",
  name: "Fromm Family Pet Food",
  startUrl: "https://frommfamily.com/register",
  allowedDomains: ["frommfamily.com"],
  category: "pets",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
