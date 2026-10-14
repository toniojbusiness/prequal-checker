import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** E-Z Optical (eyeglasses and sunglasses, Tamworth, New Hampshire), on WooCommerce: its account page's Register form asks a username, the email and a password; "Register" creates the account. */
export default {
  kind: "signup",
  id: "ezoptical-signup",
  name: "E-Z Optical",
  startUrl: "https://ezopticalnh.com/my-account/",
  allowedDomains: ["ezopticalnh.com"],
  category: "vision",
  async fill(ctx) {
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
