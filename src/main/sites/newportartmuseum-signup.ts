import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = "form.woocommerce-form-register, form.register";

/**
 * Newport Art Museum, on WooCommerce: its My Account page's Register form (beside the log-in form,
 * never filled) asks email and password; "Register" makes the shop account.
 */
export default {
  kind: "signup",
  id: "newportartmuseum-signup",
  name: "Newport Art Museum",
  startUrl: "https://newportartmuseum.org/my-account/",
  allowedDomains: ["newportartmuseum.org"],
  category: "entertainment",
  async fill(ctx) {
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
