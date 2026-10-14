import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Daybreak Coffee Roasters (coffee roaster, Glastonbury, Connecticut), on WooCommerce. Its account
 * page holds the log-in form and, beside it, "Register": email and one password; "Register" makes
 * the account.
 */
export default {
  kind: "signup",
  id: "daybreakcoffee-signup",
  name: "Daybreak Coffee Roasters",
  startUrl: "https://www.daybreakcoffee.com/my-account/",
  allowedDomains: ["daybreakcoffee.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
