import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Modern Mobler (mid-century modern furniture, Washington, DC), on WooCommerce. Its account page holds the log-in form and, beside it, "Register": email, one password and a newsletter box, unticked if the site ticks it; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "modern-mobler-signup",
  name: "Modern Mobler",
  startUrl: "https://www.modernmobler.com/my-account",
  allowedDomains: ["modernmobler.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
