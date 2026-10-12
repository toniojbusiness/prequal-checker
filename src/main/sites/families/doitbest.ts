import { fillSteps } from "../../adapters/stepFiller";
import type { SignupAdapter } from "../../adapters/types";

/** The create form, by its password confirmation box. */
const FORM = 'form:has(input[id="confirm_password"], input[name="confirm_password"])';

/**
 * Do it Best's storefront app, which True Value runs too, each store with its own accounts: its
 * /register/ page asks first and last name, a street address (the first of its suggestions is picked),
 * city, state, ZIP, email, a mobile number, a birth month and a password twice, and the required
 * terms box, ticked; the text-messages box is left unticked. "Create account" makes the account;
 * "Sign up with Google" above the form is never clicked.
 */
export function doItBestSignup(id: string, name: string, domain: string): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://www.${domain}/register/`,
    allowedDomains: [domain],
    async fill(ctx) {
      await ctx.cdp.waitFor(FORM, 30_000);
      // One form, so there is never a button to advance with.
      return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: FORM, maxSteps: 2 });
    },
  };
}
