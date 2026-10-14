import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Auromère (ayurvedic toothpaste, soaps and incense, California), on WooCommerce. Its account page
 * holds the log-in form and, beside it, "Register": first and last name, email and one password;
 * "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "auromere-signup",
  name: "Auromère",
  startUrl: "https://www.auromere.com/my-account/",
  allowedDomains: ["auromere.com"],
  category: "retail-beauty",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
