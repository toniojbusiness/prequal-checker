import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = "form.woocommerce-form-register, form.register";

/**
 * Heathcote Botanical Gardens, on WooCommerce: its My Account page's Register form (beside the
 * log-in form, never filled) asks username, email and password; "Register" makes the shop and
 * ticket account.
 */
export default {
  kind: "signup",
  id: "heathcote-signup",
  name: "Heathcote Botanical Gardens",
  startUrl: "https://heathcotebotanicalgardens.org/my-account/",
  allowedDomains: ["heathcotebotanicalgardens.org"],
  category: "entertainment",
  async fill(ctx) {
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
