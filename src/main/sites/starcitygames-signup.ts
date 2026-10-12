import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Star City Games' own sign-in site: names, email, password twice, phone and a newsletter box,
 * unticked, with reCAPTCHA v3 (no box); "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "starcitygames-signup",
  name: "Star City Games",
  startUrl: "https://login.starcitygames.com/register",
  allowedDomains: ["starcitygames.com"],
  emailed: { from: ["starcitygames.com"], link: "starcitygames.com" },
  async fill(ctx) {
    await ctx.cdp.waitFor('form#login-form input[name="password_confirmation"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form#login-form', maxSteps: 2 });
  },
} satisfies SignupAdapter;
