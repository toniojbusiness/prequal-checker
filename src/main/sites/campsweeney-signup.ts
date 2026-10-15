import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Camp Sweeney (camp for children with diabetes, Gainesville, Texas), on WooCommerce: My Account's
 * Register form asks the email and a password and a username (the profile's); "Register" creates
 * the account. The Log in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "campsweeney-signup",
  name: "Camp Sweeney",
  startUrl: "https://campsweeney.org/shop/my-account/",
  allowedDomains: ["campsweeney.org"],
  category: "health",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
