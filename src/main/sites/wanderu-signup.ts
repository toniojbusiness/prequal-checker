import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Wanderu's free account (bus and train ticket search): first and last name, email and a password
 * (6 to 64 characters, upper and lower case, a number and a special character). "Sign Up" makes it.
 */
export default {
  kind: "signup",
  id: "wanderu-signup",
  name: "Wanderu",
  startUrl: "https://www.wanderu.com/en-us/account/signup/",
  allowedDomains: ["wanderu.com"],
  category: "travel",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
