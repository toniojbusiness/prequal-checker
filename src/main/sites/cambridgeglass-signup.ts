import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * National Cambridge Collectors (the National Museum of Cambridge Glass and its shop, Cambridge,
 * Ohio), on WooCommerce: My Account's Register form asks the email and a password; "Register"
 * creates the account. The Log in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "cambridgeglass-signup",
  name: "National Cambridge Collectors",
  startUrl: "https://cambridgeglass.org/my-account/",
  allowedDomains: ["cambridgeglass.org"],
  category: "retail-home",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
