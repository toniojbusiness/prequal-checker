import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Source Outdoor's WooCommerce store: its sign-up form (email, password twice and a marketing box,
 * unticked); "Sign up" makes the account.
 */
export default {
  kind: "signup",
  id: "sourceoutdoor-signup",
  name: "Source Outdoor",
  startUrl: "https://sourceoutdoor.com/my-account/",
  allowedDomains: ["sourceoutdoor.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#user-register-form input#confirm_password', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form#user-register-form', maxSteps: 2 });
  },
} satisfies SignupAdapter;
