import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Sundara Inn & Spa (Wisconsin Dells spa resort), on WooCommerce. Its account page holds the log-in
 * form and, beside it, "Register": email and one password; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "sundaraspa-signup",
  name: "Sundara Inn & Spa",
  startUrl: "https://www.sundaraspa.com/my-account/",
  allowedDomains: ["sundaraspa.com"],
  category: "travel",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
