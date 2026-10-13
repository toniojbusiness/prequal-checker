import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = "form.woocommerce-form-register, form.register";

/**
 * Art Museum of Southeast Texas, on WooCommerce: its My Account page's Register form (beside the
 * log-in form, never filled) asks username, email and password, its newsletter box left unticked;
 * "Register" makes the shop account.
 */
export default {
  kind: "signup",
  id: "amset-signup",
  name: "Art Museum of Southeast Texas",
  startUrl: "https://amset.org/my-account/",
  allowedDomains: ["amset.org"],
  category: "entertainment",
  async fill(ctx) {
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
