import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The Woodsmith Store (Woodsmith magazine's woodworking tools and supplies), on WooCommerce. Its
 * account page holds the log-in form and, beside it, "Register": a username (the profile's), email,
 * one password and a newsletter box the site ticks (unticked); "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "thewoodsmithstore-signup",
  name: "The Woodsmith Store",
  startUrl: "https://thewoodsmithstore.com/my-account/",
  allowedDomains: ["thewoodsmithstore.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
