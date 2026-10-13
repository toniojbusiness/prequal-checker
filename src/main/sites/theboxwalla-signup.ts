import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Boxwalla (book, beauty and film subscription boxes), on WooCommerce. Its account page holds the
 * log-in form and, beside it, "Register": a username (the profile's), email and one password;
 * "Register" makes the free account (no box is ordered).
 */
export default {
  kind: "signup",
  id: "theboxwalla-signup",
  name: "Boxwalla",
  startUrl: "https://www.theboxwalla.com/my-account/",
  allowedDomains: ["theboxwalla.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
