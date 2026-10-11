import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Thumbtack's own site: first and last name, email and password; "Create Account" makes the
 * customer account. Its Facebook and Google buttons are never clicked.
 */
export default {
  kind: "signup",
  id: "thumbtack-signup",
  name: "Thumbtack",
  startUrl: "https://www.thumbtack.com/register",
  allowedDomains: ["thumbtack.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#usr_password', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input#usr_password)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
