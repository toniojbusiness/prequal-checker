import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Spacejoy's free account (online interior design): first and last name, email and password, with
 * its terms box ("By signing up, you agree to our Terms and Privacy Policy", unlabeled) ticked.
 * "Sign Up" makes it.
 */
export default {
  kind: "signup",
  id: "spacejoy-signup",
  name: "Spacejoy",
  startUrl: "https://www.spacejoy.com/sign-up",
  allowedDomains: ["spacejoy.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
