import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The Historic Shuler Theater (Raton, New Mexico), on WooCommerce: its My Account page's Register
 * form (beside the log-in form, never filled) takes the email and a password; "Register" creates
 * the account.
 */
export default {
  kind: "signup",
  id: "shulertheater-signup",
  name: "The Historic Shuler Theater",
  startUrl: "https://shulertheater.com/cart/my-account/",
  allowedDomains: ["shulertheater.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
