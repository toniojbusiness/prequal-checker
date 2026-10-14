import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Jonathan Green (lawn seed, fertilizer and soil care), on WooCommerce. Its account page holds the
 * log-in form and, beside it, "Register": email, one password and a Mailchimp newsletter box (left
 * unticked); "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "jonathangreen-signup",
  name: "Jonathan Green",
  startUrl: "https://www.jonathangreen.com/my-account/",
  allowedDomains: ["jonathangreen.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
