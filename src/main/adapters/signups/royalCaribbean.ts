import { clickButton, fillSteps } from "../stepFiller";
import type { SignupAdapter } from "../types";

/**
 * Royal Caribbean's account page opens on its sign-in form; "Create an account" swaps in the
 * whole sign-up form on one page. Its button reads "Continue" there, since the site goes on to
 * offer loyalty program enrollment once the account exists, and "Create account" where no
 * enrollment follows: either one creates the account. The form asks for a security question
 * and its answer, which the user chooses.
 */
export const royalCaribbean: SignupAdapter = {
  kind: "signup",
  id: "royal-caribbean-signup",
  name: "Royal Caribbean",
  startUrl: "https://www.royalcaribbean.com/myaccount/signin",
  allowedDomains: ["royalcaribbean.com"],
  async fill(ctx) {
    await clickButton(ctx.cdp, /^create an account$/i);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^(continue|create account)$/i, signUp: true, maxSteps: 2 });
  },
};
