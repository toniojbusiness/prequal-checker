import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * MouthWatch (teledentistry and oral care), on WooCommerce: its My Account page has the sign-in
 * form beside the register form (email, the password, reCAPTCHA v3 that only scores). "Register"
 * creates the account; the sign-in form is never filled.
 */
export default {
  kind: "signup",
  id: "mouthwatch-signup",
  name: "MouthWatch",
  startUrl: "https://www.mouthwatch.com/my-account",
  allowedDomains: ["mouthwatch.com"],
  category: "dental",
  async fill(ctx) {
    await ctx.cdp.waitFor("form.woocommerce-form-register", 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: "form.woocommerce-form-register", maxSteps: 2 });
  },
} satisfies SignupAdapter;
