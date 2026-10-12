import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Weather Underground's own site: first name, email, password twice and an email-list box,
 * unticked; "Sign Up" makes the account. It serves two versions of the form, whose boxes are named apart.
 */
export default {
  kind: "signup",
  id: "wunderground-signup",
  name: "Weather Underground",
  startUrl: "https://www.wunderground.com/signup",
  allowedDomains: ["wunderground.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="confirmpassword"], input[name="form-confirm-password"], input#form-confirm-password', 60_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[name="confirmpassword"], input[name="form-confirm-password"], input#form-confirm-password)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
