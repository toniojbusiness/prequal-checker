import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Northern Bay Organics (an organic farm with an online farmstand, Maine), on WooCommerce. Its account page holds the log-in form and, beside it, "Register": a username (the profile's), the email, one password and a newsletter box, unticked if the site ticks it; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "northern-bay-organics-signup",
  name: "Northern Bay Organics",
  startUrl: "https://www.northernbayorganics.com/my-account/",
  allowedDomains: ["northernbayorganics.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
