import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Mrs. Marty's Deli (a Jewish-style deli, Broomall, Pennsylvania), on WooCommerce. Its account page holds the log-in form and, beside it, "Register": email and one password; "Register" makes the account. The header's Login With Ajax log-in form is never used.
 */
export default {
  kind: "signup",
  id: "mrs-martys-deli-signup",
  name: "Mrs. Marty's Deli",
  startUrl: "https://mrsmartysdeli.com/my-account/",
  allowedDomains: ["mrsmartysdeli.com"],
  category: "dining",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
