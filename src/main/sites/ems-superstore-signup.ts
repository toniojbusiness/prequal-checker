import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The EMS Superstore (EMS, first-aid and AED equipment, Georgia), on WooCommerce. Its account page holds the log-in form and, beside it,
 * "Register": the email and one password, the first and last name, and optional phone, company and address boxes; "Register" makes the shop account. No prescription, insurance or patient
 * relationship is asked.
 */
export default {
  kind: "signup",
  id: "ems-superstore-signup",
  name: "The EMS Superstore",
  startUrl: "https://theemssuperstore.com/my-account/",
  allowedDomains: ["theemssuperstore.com"],
  category: "health",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
