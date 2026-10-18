import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Lord Fletcher's Old Lake Lodge (a lakeside restaurant, Spring Park, Minnesota; online gift shop), on WooCommerce. Its account page holds the log-in form and, beside it, "Register": email and one password; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "lord-fletchers-signup",
  name: "Lord Fletcher's Old Lake Lodge",
  startUrl: "https://www.lordfletchers.com/my-account/",
  allowedDomains: ["lordfletchers.com"],
  category: "dining",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
