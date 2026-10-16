import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Unfinished Furniture of Wilmington (a solid-wood furniture store, Wilmington, North Carolina), on WooCommerce. Its account page holds the log-in form and, beside it,
 * "Register": email and one password; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "unfinished-furniture-wilmington-signup",
  name: "Unfinished Furniture of Wilmington",
  startUrl: "https://unfinishedfurnitureofwilmington.com/my-account-2/",
  allowedDomains: ["unfinishedfurnitureofwilmington.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
