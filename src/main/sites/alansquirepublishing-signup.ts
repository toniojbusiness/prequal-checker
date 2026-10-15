import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Alan Squire Publishing (independent literary press, Bethesda, Maryland), on WooCommerce: My
 * Account's Register form asks the email and a password (its ticked Mailchimp newsletter box
 * unticked); "Register" creates the account. The Log in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "alansquirepublishing-signup",
  name: "Alan Squire Publishing",
  startUrl: "https://alansquirepublishing.com/my-account/",
  allowedDomains: ["alansquirepublishing.com"],
  category: "retail-print",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
