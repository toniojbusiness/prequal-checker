import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Todd Shelton's own site: first and last name, email and password twice; "Create account" makes
 * it.
 */
export default {
  kind: "signup",
  id: "toddshelton-signup",
  name: "Todd Shelton",
  startUrl: "https://toddshelton.com/profile/signup",
  allowedDomains: ["toddshelton.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#passwordConfirm', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input#passwordConfirm)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
