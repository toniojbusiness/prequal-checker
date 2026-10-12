import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Ben Nye's WooCommerce store: its sign-up form beside the sign-in form (email, first and last
 * name, password twice and a terms box), with reCAPTCHA v3 (no box); "Sign Up" makes the account.
 */
export default {
  kind: "signup",
  id: "bennye-signup",
  name: "Ben Nye",
  startUrl: "https://www.bennye.com/my-account/",
  allowedDomains: ["bennye.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form.xoo-el-form-register input[name="xoo_el_reg_pass_again"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form.xoo-el-form-register', maxSteps: 2 });
  },
} satisfies SignupAdapter;
