import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Bully Tools (American-made shovels, rakes and tools), on WooCommerce. Its account page holds the
 * log-in form and, beside it, "Register": a username (the profile's), email, one password and a
 * Mailchimp newsletter box the site ticks (unticked); "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "bullytools-signup",
  name: "Bully Tools",
  startUrl: "https://www.bullytools.com/my-account/",
  allowedDomains: ["bullytools.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
