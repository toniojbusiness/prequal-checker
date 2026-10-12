import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Ben Nye's WooCommerce store: its account page's "Sign Up" tab shows the sign-up form (email,
 * first and last name, password twice and a terms box), with reCAPTCHA v3 (no box); "Sign Up"
 * makes the account.
 */
export default {
  kind: "signup",
  id: "bennye-signup",
  name: "Ben Nye",
  startUrl: "https://www.bennye.com/my-account/",
  allowedDomains: ["bennye.com"],
  async fill(ctx) {
    // The sign-up form shows on its "Sign Up" tab, beside "Sign in".
    await ctx.cdp.click("li.xoo-el-reg-tgr", 30_000);
    await ctx.cdp.waitFor('form.xoo-el-form-register input[name="xoo_el_reg_pass_again"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form.xoo-el-form-register', maxSteps: 2 });
  },
} satisfies SignupAdapter;
