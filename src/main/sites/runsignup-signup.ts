import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * RunSignup (race registration), on its own site: "Create your free account" is one form with the
 * first and last name, the email twice, the password twice, address, ZIP, city, country, state and
 * date of birth, and an "I Accept" box where it shows (ticked). "Create Account" creates it; races
 * are paid for separately.
 */
export default {
  kind: "signup",
  id: "runsignup-signup",
  name: "RunSignup",
  startUrl: "https://runsignup.com/CreateAccount",
  allowedDomains: ["runsignup.com"],
  category: "fitness",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
