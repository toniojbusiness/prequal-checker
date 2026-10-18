import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Urban Mattress (mattress showrooms, Colorado), on WooCommerce. Its main site sends a browser on
 * to a showroom's site (Boulder's, in two runs), so the run starts there. Its account page holds
 * the log-in form and, beside it, "Register": email, one password and a Mailchimp updates box,
 * unticked if the site ticks it; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "urban-mattress-signup",
  name: "Urban Mattress",
  startUrl: "https://boulder.urbanmattress.com/my-account/",
  allowedDomains: ["urbanmattress.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
