import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Playland's Castaway Cove (Ocean City, New Jersey boardwalk amusement park), on WooCommerce. Its
 * account page holds the log-in form and, beside it, "Register": email and one password; "Register"
 * makes the account.
 */
export default {
  kind: "signup",
  id: "oceancityfun-signup",
  name: "Playland's Castaway Cove",
  startUrl: "https://oceancityfun.com/my-account/",
  allowedDomains: ["oceancityfun.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
