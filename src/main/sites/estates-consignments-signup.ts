import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Estates Consignments (a jewelry and watch consignment store, Pleasant Hill, California), on WooCommerce. Its account page holds the log-in form and, beside it,
 * "Register": email and one password, beside a newsletter box (unticked); "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "estates-consignments-signup",
  name: "Estates Consignments",
  startUrl: "https://www.estatesconsignments.com/my-account/",
  allowedDomains: ["estatesconsignments.com"],
  category: "retail-jewelry",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
