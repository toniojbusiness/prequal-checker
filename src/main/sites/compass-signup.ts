import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Compass (home search), on its own site: "Register/Sign In" takes the email first (Continue), then
 * the account step. A free account.
 */
export default {
  kind: "signup",
  id: "compass-signup",
  name: "Compass",
  startUrl: "https://www.compass.com/register/",
  allowedDomains: ["compass.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^(create account|sign up|continue|finish)$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
