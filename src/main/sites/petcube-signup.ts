import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Petcube (pet cameras), on its own site: a free app account from one form with the email, a user
 * name and the password, under reCAPTCHA v3 (no box). "Sign Up" creates it.
 */
export default {
  kind: "signup",
  id: "petcube-signup",
  name: "Petcube",
  startUrl: "https://petcube.com/home/signup/",
  allowedDomains: ["petcube.com"],
  category: "pets",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
