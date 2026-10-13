import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Bob Evans Restaurants' free account: first and last name, email and password, with its email
 * sign-up box left unticked. "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "bobevans-signup",
  name: "Bob Evans",
  startUrl: "https://www.bobevans.com/user/sign-up",
  allowedDomains: ["bobevans.com"],
  category: "dining",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
