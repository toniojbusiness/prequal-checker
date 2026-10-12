import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Eat This Much (meal planner), on its own site: "Register" with a username, the email, the
 * password twice, a terms box (ticked) and a weekly-email box (unticked). "Create Account" creates
 * the free account.
 */
export default {
  kind: "signup",
  id: "eatthismuch-signup",
  name: "Eat This Much",
  startUrl: "https://www.eatthismuch.com/app/registration",
  allowedDomains: ["eatthismuch.com"],
  category: "health",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
