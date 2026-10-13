import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Northlandz's free ticket account (the model railroad museum, Flemington NJ): name, email and
 * password twice, with its required box ticked. "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "northlandz-signup",
  name: "Northlandz",
  startUrl: "https://northlandz.com/users/registration",
  allowedDomains: ["northlandz.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
