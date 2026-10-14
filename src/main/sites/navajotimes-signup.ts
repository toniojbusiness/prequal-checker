import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Navajo Times (the newspaper's store), on WooCommerce: its account page's Register form takes the email alone; "Register" creates the account and emails a link to set its password, opened from Gmail. */
export default {
  kind: "signup",
  id: "navajotimes-signup",
  name: "Navajo Times",
  startUrl: "https://store.navajotimes.com/my-account/",
  allowedDomains: ["navajotimes.com"],
  emailed: { from: ["navajotimes.com"], link: "navajotimes.com" },
  category: "entertainment",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
