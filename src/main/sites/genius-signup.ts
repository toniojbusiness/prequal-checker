import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Genius (song lyrics), on its own site. Its sign-up page is one form: a username, email and a
 * password. "Sign Up" creates the account and agrees to the Terms of Service by the click itself.
 * Its reCAPTCHA v3 scores only.
 */
export default {
  kind: "signup",
  id: "genius-signup",
  name: "Genius",
  startUrl: "https://genius.com/signup",
  allowedDomains: ["genius.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="login"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
