import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Apollo's Fire (the Cleveland baroque orchestra's ticket and store account), on WooCommerce: its account page's Register form takes the email alone; "Register" creates the account and emails a link to set its password, opened from Gmail. */
export default {
  kind: "signup",
  id: "apollosfire-signup",
  name: "Apollo's Fire",
  startUrl: "https://apollosfire.org/my-account/",
  allowedDomains: ["apollosfire.org"],
  emailed: { from: ["apollosfire.org"], link: "apollosfire.org" },
  category: "entertainment",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
