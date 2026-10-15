import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Gideon's Bakehouse (cookie bakery, Orlando, Florida), on WooCommerce: My Account's Register form
 * asks first and last name, the email and a password; "Register" creates the account. The Log in
 * form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "gideonsbakehouse-signup",
  name: "Gideon's Bakehouse",
  startUrl: "https://gideonsbakehouse.com/my-account/",
  allowedDomains: ["gideonsbakehouse.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
