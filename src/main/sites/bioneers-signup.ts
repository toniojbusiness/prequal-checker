import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Bioneers (environmental solutions conference and media nonprofit, Santa Fe, New Mexico), on
 * WooCommerce: My Account's Register form asks the email and a password (its Mailchimp newsletter
 * box left unticked); "Register" creates the account. The Log in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "bioneers-signup",
  name: "Bioneers",
  startUrl: "https://bioneers.org/my-account/",
  allowedDomains: ["bioneers.org"],
  category: "education",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
