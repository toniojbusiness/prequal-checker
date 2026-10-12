import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * BuildASign's own site: first and last name, email twice and password twice; "Create an Account"
 * makes it.
 */
export default {
  kind: "signup",
  id: "buildasign-signup",
  name: "BuildASign",
  startUrl: "https://www.buildasign.com/register",
  allowedDomains: ["buildasign.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#register-user-form input#ConfirmPassword', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form: 'form#register-user-form', maxSteps: 2 });
  },
} satisfies SignupAdapter;
