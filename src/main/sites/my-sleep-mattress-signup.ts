import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * My Sleep Mattress (mattress stores, Southern California), on WooCommerce. Its account page holds the log-in form and, beside it, "Register": email and one password; "Register" makes the account. The theme's hidden log-in and register pop-ups are never filled.
 */
export default {
  kind: "signup",
  id: "my-sleep-mattress-signup",
  name: "My Sleep Mattress",
  startUrl: "https://mysleepmattress.com/my-account/",
  allowedDomains: ["mysleepmattress.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
