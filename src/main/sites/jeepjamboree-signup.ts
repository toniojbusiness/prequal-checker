import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const FORM = "form.woocommerce-form-register, form.register";

/**
 * Jeep Jamboree USA (guided off-road trips; trips are booked separately), on WooCommerce: its My
 * Account page's register form asks email and password. "Register" makes the free account (the
 * newsletter's "Sign Up" is never pressed).
 */
export default {
  kind: "signup",
  id: "jeepjamboree-signup",
  name: "Jeep Jamboree USA",
  startUrl: "https://jeepjamboreeusa.com/my-account/",
  allowedDomains: ["jeepjamboreeusa.com"],
  category: "travel",
  async fill(ctx) {
    await ctx.cdp.waitFor(FORM, 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: FORM, maxSteps: 2 });
  },
} satisfies SignupAdapter;
