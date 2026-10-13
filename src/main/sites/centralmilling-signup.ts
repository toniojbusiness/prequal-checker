import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Central Milling (flour and grains), on WooCommerce. Its account page holds the log-in form and,
 * beside it, "Register": a username (the profile's), email, one password and an email-news box,
 * unticked if the site ticks it; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "centralmilling-signup",
  name: "Central Milling",
  startUrl: "https://centralmilling.com/my-account/",
  allowedDomains: ["centralmilling.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
