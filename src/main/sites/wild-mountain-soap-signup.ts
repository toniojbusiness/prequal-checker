import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Wild Mountain Soap (handmade soap and bath products, West Virginia), on WooCommerce. Its account page holds the log-in form and, beside it,
 * "Register": email and one password; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "wild-mountain-soap-signup",
  name: "Wild Mountain Soap",
  startUrl: "https://www.wmsoap.com/my-account/",
  allowedDomains: ["wmsoap.com"],
  category: "retail-beauty",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
