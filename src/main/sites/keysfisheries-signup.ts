import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Keys Fisheries (Florida Keys seafood market), on WooCommerce. Its account page holds the log-in
 * form and, beside it, "Register": email and one password; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "keysfisheries-signup",
  name: "Keys Fisheries",
  startUrl: "https://www.keysfisheries.com/shop-online/my-account/",
  allowedDomains: ["keysfisheries.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
