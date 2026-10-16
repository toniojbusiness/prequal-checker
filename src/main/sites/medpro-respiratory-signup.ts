import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * MedPro Respiratory Care (respiratory and sleep-apnea equipment), on WooCommerce. Its account page holds the log-in form and, beside it,
 * "Register": email and one password, beside a newsletter box (unticked); "Register" makes the shop account. No prescription, insurance or patient
 * relationship is asked.
 */
export default {
  kind: "signup",
  id: "medpro-respiratory-signup",
  name: "MedPro Respiratory Care",
  startUrl: "https://www.medprorespiratory.com/my-account/",
  allowedDomains: ["medprorespiratory.com"],
  category: "health",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
