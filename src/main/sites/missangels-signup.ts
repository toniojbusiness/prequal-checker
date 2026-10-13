import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Miss Angel's Heavenly Pies (pies and baked goods), on WooCommerce. Its account page holds the
 * log-in form and, beside it, "Register": email and one password; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "missangels-signup",
  name: "Miss Angel's Heavenly Pies",
  startUrl: "https://www.missangelsheavenlypiesinc.com/my-account/",
  allowedDomains: ["missangelsheavenlypiesinc.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
