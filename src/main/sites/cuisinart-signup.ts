import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Cuisinart's sign-in page (Salesforce Commerce Cloud, Login-Show) carries its sign-in form and,
 * beside it, the create form: first and last name, an optional phone number, email and its
 * confirmation, password and its confirmation, then "Opt-in to receive emails and special
 * offers", left as it is. The form has no box for texts, so the phone signs up for nothing.
 * "Create Account" creates the account; the "Create an account" button above the forms only
 * switches between them. The scan is kept to the create form, away from the sign-in's boxes and
 * "Sign in with Google". The site runs HUMAN (PerimeterX) bot protection, whose press-and-hold
 * check, if it shows, goes to the user.
 */
export default {
  kind: "signup",
  id: "cuisinart-signup",
  name: "Cuisinart",
  startUrl: "https://www.cuisinart.com/on/demandware.store/Sites-us-cuisinart-sfra-Site/en_US/Login-Show",
  allowedDomains: ["cuisinart.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="dwfrm_profile_customer_emailconfirm"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
