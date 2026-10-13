import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Quaker Oats' free account (recipes and offers): name, email, password and ZIP. "Create an
 * account" makes it.
 */
export default {
  kind: "signup",
  id: "quakeroats-signup",
  name: "Quaker Oats",
  startUrl: "https://www.quakeroats.com/sign-up",
  allowedDomains: ["quakeroats.com"],
  category: "services",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
