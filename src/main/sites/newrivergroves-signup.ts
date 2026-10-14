import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Bob Roth's New River Groves (Florida citrus and gift boxes), on WooCommerce. Its account page
 * holds the log-in form and, beside it, "Register": a username (the profile's), email and one
 * password; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "newrivergroves-signup",
  name: "Bob Roth's New River Groves",
  startUrl: "https://newrivergroves.com/my-account/",
  allowedDomains: ["newrivergroves.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
