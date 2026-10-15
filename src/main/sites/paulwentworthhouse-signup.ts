import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The Association for Rollinsford Culture and History's Paul Wentworth House (1701 house museum,
 * Rollinsford, New Hampshire), on WooCommerce: My Account's Register form asks the email and a
 * password and a username (the profile's); "Register" creates the account. The Log in form beside
 * it is never filled.
 */
export default {
  kind: "signup",
  id: "paulwentworthhouse-signup",
  name: "Paul Wentworth House",
  startUrl: "https://www.paulwentworthhouse.org/my-account/",
  allowedDomains: ["paulwentworthhouse.org"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
