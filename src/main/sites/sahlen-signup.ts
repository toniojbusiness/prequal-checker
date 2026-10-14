import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Sahlen's (Buffalo hot dogs, sausage and deli meats), on WooCommerce. Its account page shows the
 * log-in form and the register form under "Login" and "Register" tabs (the Salient theme's), and
 * `?tab=2` opens it on the register form: a username (the profile's), email, one password and a
 * Mailchimp newsletter box the site ticks (unticked); "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "sahlen-signup",
  name: "Sahlen's",
  startUrl: "https://sahlen.com/my-account/?tab=2",
  allowedDomains: ["sahlen.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
