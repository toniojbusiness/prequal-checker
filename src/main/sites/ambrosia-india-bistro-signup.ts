import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Ambrosia India Bistro (an Indian restaurant, Monterey, California; online orders), on WooCommerce. Its account page holds the log-in form and, beside it, "Register": email and one password; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "ambrosia-india-bistro-signup",
  name: "Ambrosia India Bistro",
  startUrl: "https://ambrosiaib.com/my-account/",
  allowedDomains: ["ambrosiaib.com"],
  category: "dining",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
