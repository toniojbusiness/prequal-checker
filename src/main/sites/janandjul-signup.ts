import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Jan & Jul (sun hats, outdoor clothing and footwear for kids), on WooCommerce. Its account page holds the log-in form and, beside it,
 * "Register": email and one password, beside an optional school-uniform box and access code, left empty; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "janandjul-signup",
  name: "Jan & Jul",
  startUrl: "https://janandjul.com/my-account/",
  allowedDomains: ["janandjul.com"],
  category: "retail-kids",
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
