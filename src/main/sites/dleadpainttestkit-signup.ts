import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * D Lead (ESCA Tech's lead paint test kits, Milwaukee), on WooCommerce. Its account page holds the
 * log-in form and, beside it, "Register": a username (the profile's), email and one password;
 * "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "dleadpainttestkit-signup",
  name: "D Lead (ESCA Tech)",
  startUrl: "https://dleadpainttestkit.com/my-account/",
  allowedDomains: ["dleadpainttestkit.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
