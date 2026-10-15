import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Dole Plantation (pineapple plantation visitor center, Wahiawa, Hawaii; its online store ships
 * across the US), on WooCommerce: My Account's Register form asks the email and a password;
 * "Register" creates the account. The Log in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "doleplantation-signup",
  name: "Dole Plantation",
  startUrl: "https://www.doleplantation.com/my-account/",
  allowedDomains: ["doleplantation.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
