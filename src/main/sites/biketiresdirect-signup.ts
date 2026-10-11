import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * BikeTiresDirect's own site: its sign-in page's "Create Account" button sends the sign-in form to
 * /cart/newaccount, a form of email, password, phone and billing name and address; "Create New
 * Account" makes the account. The footer's "Sign Up For Emails" is never clicked.
 */
export default {
  kind: "signup",
  id: "biketiresdirect-signup",
  name: "BikeTiresDirect",
  startUrl: "https://www.biketiresdirect.com/cart/signin",
  allowedDomains: ["biketiresdirect.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor("button.createaccountbtn", 30_000);
    await clickButton(ctx.cdp, /^create account$/i);
    await ctx.cdp.waitFor('input[name="billingfirstname"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create new account$/i, signUp: true, form: 'form:has(input[name="billingfirstname"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
