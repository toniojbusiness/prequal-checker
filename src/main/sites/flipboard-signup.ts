import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Flipboard, on its own site: a free account from one form with the email, the name and a password.
 * "Continue" creates it.
 */
export default {
  kind: "signup",
  id: "flipboard-signup",
  name: "Flipboard",
  startUrl: "https://flipboard.com/signup",
  allowedDomains: ["flipboard.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
