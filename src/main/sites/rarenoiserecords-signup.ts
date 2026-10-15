import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * RareNoiseRecords (independent jazz and progressive label and its store), on WooCommerce: My
 * Account's Register form asks a username, the email and the password twice; "Register" creates
 * the account. The Log in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "rarenoiserecords-signup",
  name: "RareNoiseRecords",
  startUrl: "https://www.rarenoiserecords.com/my-account/",
  allowedDomains: ["rarenoiserecords.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
