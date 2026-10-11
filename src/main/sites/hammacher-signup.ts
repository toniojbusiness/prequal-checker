import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Hammacher Schlemmer, on its own storefront. Its sign-up page is one form: a username, a
 * password and an email. "Sign Up" creates the free account and agrees to the terms by the click
 * itself ("By continuing, you agree to our terms of use and privacy policy"). Its paid Best
 * Rewards membership is a separate offer, never started here.
 */
export default {
  kind: "signup",
  id: "hammacher-signup",
  name: "Hammacher Schlemmer",
  startUrl: "https://hammacher.com/account/signup",
  allowedDomains: ["hammacher.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="username"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
