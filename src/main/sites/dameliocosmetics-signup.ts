import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * D'Amelio Cosmetics (makeup artist's shop and online beauty courses), on WooCommerce. Its account
 * page holds the log-in form and, beside it, "Register": email, one password and a newsletter box
 * the site ticks (unticked); "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "dameliocosmetics-signup",
  name: "D'Amelio Cosmetics",
  startUrl: "https://dameliocosmetics.com/my-account/",
  allowedDomains: ["dameliocosmetics.com"],
  category: "retail-beauty",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
