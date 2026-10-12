import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Numerade (study videos), on its own site: a free student account from the full name, email and a
 * password, under an invisible reCAPTCHA badge (no box). "Sign Up Free" creates it.
 */
export default {
  kind: "signup",
  id: "numerade-signup",
  name: "Numerade",
  startUrl: "https://www.numerade.com/signup/student/",
  allowedDomains: ["numerade.com"],
  category: "education",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up free$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
