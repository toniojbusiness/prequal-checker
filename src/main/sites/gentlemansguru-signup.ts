import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Gentleman's Guru (men's formal wear and tuxedo rental), on WooCommerce. Its account page holds
 * the log-in form and, beside it, "Register": a username (the profile's), email and one password;
 * "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "gentlemansguru-signup",
  name: "Gentleman's Guru",
  startUrl: "https://www.gentlemansguru.com/my-account/",
  allowedDomains: ["gentlemansguru.com"],
  category: "retail-apparel",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
