import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Mona Dermatology (a dermatology practice's skincare shop, Cincinnati), on WooCommerce. Its account page holds the log-in form and, beside it,
 * "Register": a username (the profile's), the email and one password; a shop account, no patient relationship; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "mona-dermatology-signup",
  name: "Mona Dermatology",
  startUrl: "https://www.monadermatology.com/my-account/",
  allowedDomains: ["monadermatology.com"],
  category: "retail-beauty",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
