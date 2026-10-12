import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Songsterr (guitar tabs), on its own site: a free account from the name, email, a password and a
 * terms box (ticked), under an invisible reCAPTCHA badge (no box). "Create an account" creates it;
 * Plus is optional, never started.
 */
export default {
  kind: "signup",
  id: "songsterr-signup",
  name: "Songsterr",
  startUrl: "https://www.songsterr.com/signup",
  allowedDomains: ["songsterr.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
