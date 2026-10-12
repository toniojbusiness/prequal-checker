import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * SimpleTire's own sign-in site: first and last name, email, an optional mobile and password twice;
 * "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "simpletire-signup",
  name: "SimpleTire",
  startUrl: "https://signon.simpletire.com/register",
  allowedDomains: ["simpletire.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#registerForm input#inputConfirmPassword', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form#registerForm', maxSteps: 2 });
  },
} satisfies SignupAdapter;
