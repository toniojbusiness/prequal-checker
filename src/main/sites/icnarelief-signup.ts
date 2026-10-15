import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * ICNA Relief USA (humanitarian relief and social services nonprofit), on WooCommerce: My Account's
 * Register form asks the email and a password and a username (the profile's); "Register" creates
 * the account. The Log in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "icnarelief-signup",
  name: "ICNA Relief USA",
  startUrl: "https://icnarelief.org/my-account/",
  allowedDomains: ["icnarelief.org"],
  category: "services",
  async fill(ctx) {
    const form = "form.register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
