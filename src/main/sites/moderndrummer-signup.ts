import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Modern Drummer (the drumming magazine), on WooCommerce: its account page's Register form takes a username, the email and a password, its news-and-promotions box left unticked; "Register" creates the account. */
export default {
  kind: "signup",
  id: "moderndrummer-signup",
  name: "Modern Drummer",
  startUrl: "https://www.moderndrummer.com/my-account/",
  allowedDomains: ["moderndrummer.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
