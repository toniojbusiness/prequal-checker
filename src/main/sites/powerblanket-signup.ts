import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Powerblanket (heated blankets, wraps and pipe heaters), on WooCommerce. Its account page holds
 * the log-in form and, beside it, "Register": email, one password and an updates box, unticked if
 * the site ticks it; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "powerblanket-signup",
  name: "Powerblanket",
  startUrl: "https://www.powerblanket.com/my-account/",
  allowedDomains: ["powerblanket.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
