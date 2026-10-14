import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Linvilla Orchards (family farm market, Media, Pennsylvania), on WooCommerce. Its account page holds
 * the log-in form and, beside it, "Register": email and one password (and a hidden anti-spam box,
 * left empty); "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "linvilla-signup",
  name: "Linvilla Orchards",
  startUrl: "https://www.linvilla.com/my-account",
  allowedDomains: ["linvilla.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
