import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Bake from Scratch (Hoffman Media's baking magazine and recipes), on WooCommerce: its account page's Register form takes the email and a password; "Register" creates the account. */
export default {
  kind: "signup",
  id: "bakefromscratch-signup",
  name: "Bake from Scratch",
  startUrl: "https://bakefromscratch.com/my-account/",
  allowedDomains: ["bakefromscratch.com"],
  category: "entertainment",
  async fill(ctx) {
    // The header's own sign-in pop-up (form#loginForm) is another form; only WooCommerce's register one is filled.
    const form = "form.woocommerce-form-register";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
