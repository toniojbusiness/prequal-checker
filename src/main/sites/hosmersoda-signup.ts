import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Hosmer Mountain Soda (soda maker since 1912, Willimantic, Connecticut), on WooCommerce: My
 * Account's Register form asks the email, a password and first and last name; "Register" creates
 * the account (a script-filled anti-spam check rides along). The Log in form beside it is never
 * filled.
 */
export default {
  kind: "signup",
  id: "hosmersoda-signup",
  name: "Hosmer Mountain Soda",
  startUrl: "https://hosmersoda.com/my-account/",
  allowedDomains: ["hosmersoda.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
