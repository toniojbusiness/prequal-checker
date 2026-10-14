import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Cooks Cake and Candy (cake decorating and candy-making supplies, West Allis, Wisconsin), on
 * WooCommerce: /my-account/ holds a log-in form and a register form (the email and a password);
 * the register form's "Register" creates the account with that password. The log-in form is never
 * sent.
 */
export default {
  kind: "signup",
  id: "cookscakeandcandy-signup",
  name: "Cooks Cake and Candy",
  startUrl: "https://www.cookscakeandcandy.com/my-account/",
  allowedDomains: ["cookscakeandcandy.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
