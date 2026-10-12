import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Green Mountain Grills' WooCommerce store: its register form (first and last name, a username,
 * email and password twice), with reCAPTCHA v3 (no box); "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "greenmountaingrills-signup",
  name: "Green Mountain Grills",
  startUrl: "https://www.greenmountaingrills.com/my-account/",
  allowedDomains: ["greenmountaingrills.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#wpcrlRegisterForm input#wpcrl_password2', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: 'form#wpcrlRegisterForm', maxSteps: 2 });
  },
} satisfies SignupAdapter;
