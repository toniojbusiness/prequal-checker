import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = "form.woocommerce-form-register, form.register";

/**
 * Great Plains Black History Museum, on WooCommerce: its My Account page's Register form (beside
 * the log-in form, never filled) asks email and password; "Register" makes the shop account.
 */
export default {
  kind: "signup",
  id: "gpblackhistory-signup",
  name: "Great Plains Black History Museum",
  startUrl: "https://gpblackhistorymuseum.org/my-account/",
  allowedDomains: ["gpblackhistorymuseum.org"],
  category: "entertainment",
  async fill(ctx) {
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
