import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * ProofTech (screen protectors and phone cases; Luvvitt's), on WooCommerce. Its account page holds
 * the log-in form and, beside it, "Register": a username (the profile's), the email twice and the
 * password twice; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "getprooftech-signup",
  name: "ProofTech",
  startUrl: "https://getprooftech.com/my-account/",
  allowedDomains: ["getprooftech.com"],
  category: "retail-electronics",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
