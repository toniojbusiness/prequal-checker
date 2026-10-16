import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * American Grassfed Association (grassfed producer certification and consumer membership store), on WooCommerce. Its account page holds the log-in form and, beside it,
 * "Register": email and one password; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "american-grassfed-signup",
  name: "American Grassfed Association",
  startUrl: "https://www.americangrassfed.org/my-account/",
  allowedDomains: ["americangrassfed.org"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
