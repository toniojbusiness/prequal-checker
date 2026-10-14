import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Damariscotta River Cruises (river and lighthouse boat cruises, Damariscotta, Maine), on
 * WooCommerce. Its account page holds the log-in form and, beside it, "Register": email and one
 * password; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "damariscottarivercruises-signup",
  name: "Damariscotta River Cruises",
  startUrl: "https://damariscottarivercruises.com/my-account/",
  allowedDomains: ["damariscottarivercruises.com"],
  category: "travel",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
