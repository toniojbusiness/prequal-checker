import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Specimen Products (guitar and amp maker), on WooCommerce. Its account page holds the log-in form
 * and, beside it, "Register": email and one password, and a newsletter box, unticked if the site
 * ticks it; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "specimenproducts-signup",
  name: "Specimen Products",
  startUrl: "https://www.specimenproducts.com/my-account/",
  allowedDomains: ["specimenproducts.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
