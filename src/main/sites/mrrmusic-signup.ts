import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Melodic Revolution Records (independent progressive-rock record label and shop), on WooCommerce:
 * My Account's Register form asks the email and a password (its MailPoet mailing-list box left
 * unticked); "Register" creates the account. The Log in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "mrrmusic-signup",
  name: "Melodic Revolution Records",
  startUrl: "https://mrrmusic.com/my-account/",
  allowedDomains: ["mrrmusic.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} #reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
