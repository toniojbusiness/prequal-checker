import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Ultimate Sandbag Training (DVRT training education, programs and sandbag gear), on WooCommerce. Its account page holds the log-in form and, beside it,
 * "Register": a username (the profile's), the email and one password; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "ultimatesandbag-signup",
  name: "Ultimate Sandbag Training",
  startUrl: "https://ultimatesandbagtraining.com/my-account/",
  allowedDomains: ["ultimatesandbagtraining.com"],
  category: "fitness",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
