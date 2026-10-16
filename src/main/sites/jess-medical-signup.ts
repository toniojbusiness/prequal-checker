import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Jess Medical Supplies (home health care supplies, Maryland), on WooCommerce. Its account page holds the log-in form and, beside it,
 * "Register": email and one password; "Register" makes the shop account. No prescription, insurance or patient
 * relationship is asked.
 */
export default {
  kind: "signup",
  id: "jess-medical-signup",
  name: "Jess Medical Supplies",
  startUrl: "https://jessamedical.com/my-account/",
  allowedDomains: ["jessamedical.com"],
  category: "health",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
