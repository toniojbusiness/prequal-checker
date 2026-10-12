import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * New England Coffee's WooCommerce store: its register form beside the sign-in form (email,
 * password and a newsletter box, unticked); "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "newenglandcoffee-signup",
  name: "New England Coffee",
  startUrl: "https://www.newenglandcoffee.com/my-account/",
  allowedDomains: ["newenglandcoffee.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form.woocommerce-form-register input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: 'form.woocommerce-form-register', maxSteps: 2 });
  },
} satisfies SignupAdapter;
