import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * iHeartCats (cat products and a pet-cause shop), on WooCommerce. Its account page holds the log-in form and, beside it,
 * "Register": email and one password; "Register" makes the account and emails a link to verify
 * it ("Verification email has been sent").
 */
export default {
  kind: "signup",
  id: "iheartcats-signup",
  name: "iHeartCats",
  startUrl: "https://iheartcats.com/my-account/",
  allowedDomains: ["iheartcats.com"],
  category: "pets",
  emailed: { from: ["iheartcats.com"], link: "iheartcats.com" },
  async fill(ctx) {
    const form = "form.woocommerce-form-register, form.register";
    await ctx.cdp.waitFor(`${form} input#reg_password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
