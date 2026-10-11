import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * ZAFUL, on its own account host, user.zaful.com. The sign-up page holds a sign-in form and the
 * "Create an Account" form beside it: email and a password, an offers box (unticked if the site
 * ticks it) and a required box agreeing to the Terms & Conditions and Privacy Policy, which is
 * ticked. "Create an Account" creates the account.
 */
export default {
  kind: "signup",
  id: "zaful-signup",
  name: "ZAFUL",
  startUrl: "https://user.zaful.com/sign-up.html",
  allowedDomains: ["zaful.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor("form#signupform", 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form: "form#signupform", maxSteps: 2 });
  },
} satisfies SignupAdapter;
