import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * D&B Supply's own site: its create-account page asks first and last name, email and a password
 * twice; "Create an Account" makes the account. The page carries an invisible reCAPTCHA.
 */
export default {
  kind: "signup",
  id: "dbsupply-signup",
  name: "D&B Supply",
  startUrl: "https://www.dbsupply.com/account/create",
  allowedDomains: ["dbsupply.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="passwordConfirmation"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
