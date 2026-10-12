import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Spotify (the free plan), on its own site: "Sign up to start listening" takes the email first
 * (Next), then the password, the name, birthday and gender, and the terms, a page each (Next);
 * "Sign up" creates the account.
 */
export default {
  kind: "signup",
  id: "spotify-signup",
  name: "Spotify (Free)",
  startUrl: "https://www.spotify.com/us/signup",
  allowedDomains: ["spotify.com"],
  category: "entertainment",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^next$/i, submit: /^sign up$/i, signUp: true, maxSteps: 8 });
  },
} satisfies SignupAdapter;
