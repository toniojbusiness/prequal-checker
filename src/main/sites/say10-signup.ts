import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * SAY-10 Records & Skateboards (skateboard and vinyl label and shop, Richmond, Virginia), on
 * WooCommerce: My Account's Register form asks the email and a password; "Register" creates the
 * account. The Log in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "say10-signup",
  name: "SAY-10 Records & Skateboards",
  startUrl: "https://www.say-10.com/my-account/",
  allowedDomains: ["say-10.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
