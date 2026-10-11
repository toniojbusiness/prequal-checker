import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * StewMac's own site: email, password, mobile phone, first and last name, and email and text offer
 * boxes, unticked; "Create account" makes it.
 */
export default {
  kind: "signup",
  id: "stewmac-signup",
  name: "StewMac",
  startUrl: "https://www.stewmac.com/my-account/create-account/",
  allowedDomains: ["stewmac.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#UserModel_Password', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form.js-login-registration-form', maxSteps: 2 });
  },
} satisfies SignupAdapter;
