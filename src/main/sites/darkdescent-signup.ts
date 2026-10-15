import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Dark Descent Records (underground metal label and mail order, Colorado), on WooCommerce: My
 * Account's Register form asks a username, the email and a password; "Register" creates the
 * account. The Log in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "darkdescent-signup",
  name: "Dark Descent Records",
  startUrl: "https://www.darkdescentrecords.com/shop/my-account/",
  allowedDomains: ["darkdescentrecords.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
