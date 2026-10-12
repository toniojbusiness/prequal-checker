import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * ClearVue Cyclones' WooCommerce store: its register form beside the sign-in form (a username,
 * email and password); "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "clearvuecyclones-signup",
  name: "ClearVue Cyclones",
  startUrl: "https://www.clearvuecyclones.com/my-account/",
  allowedDomains: ["clearvuecyclones.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form.woocommerce-form-register input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: 'form.woocommerce-form-register', maxSteps: 2 });
  },
} satisfies SignupAdapter;
