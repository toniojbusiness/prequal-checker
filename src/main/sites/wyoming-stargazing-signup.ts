import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Wyoming Stargazing (a dark-sky education nonprofit's shop and member account, Jackson WY), on WooCommerce. Its account page holds the log-in form and, beside it,
 * "Register": email and one password; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "wyoming-stargazing-signup",
  name: "Wyoming Stargazing",
  startUrl: "https://www.wyomingstargazing.org/my-account/",
  allowedDomains: ["wyomingstargazing.org"],
  category: "education",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
