import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Cronometer (nutrition tracking), on its own site: one free-account form with first name, email,
 * the password twice, sex, birthday, height and weight, a terms box (ticked) and an email box
 * (unticked). "Sign Up" creates the account.
 */
export default {
  kind: "signup",
  id: "cronometer-signup",
  name: "Cronometer",
  startUrl: "https://cronometer.com/signup/",
  allowedDomains: ["cronometer.com"],
  category: "health",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
