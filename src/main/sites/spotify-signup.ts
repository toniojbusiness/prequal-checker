import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Spotify (the free plan), on its own site: "Sign up to start listening" takes the email first
 * (Next), then the password, the name, birthday and gender, and the terms, a page each (Next);
 * "Sign up" creates the account. A browser signed in to an account is sent on to its web player
 * (open.spotify.com) instead, so there is nothing to create.
 */
export default {
  kind: "signup",
  id: "spotify-signup",
  name: "Spotify (Free)",
  startUrl: "https://www.spotify.com/us/signup",
  allowedDomains: ["spotify.com"],
  category: "entertainment",
  async fill(ctx) {
    await ctx.cdp.waitUntil(`location.hostname === "open.spotify.com" || !!document.querySelector('input[type="email"], input#username, input[name*="mail" i]')`, 30_000, "the form");
    if (await ctx.cdp.evaluate<boolean>(`location.hostname === "open.spotify.com"`)) {
      ctx.log("Spotify opened its web player, signed in, so there is an account and nothing to create");
      return "existing-account";
    }
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /^next$/i, submit: /^sign up$/i, signUp: true, maxSteps: 8 });
  },
} satisfies SignupAdapter;
