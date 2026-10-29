import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";
import { declineCookies } from "../adapters/kit/cookieBanner";

/**
 * Fandango's "Join for free" page is one form: first name, email and a password (8 or more
 * characters with a number and a lowercase letter, no spaces), ending in "Create Account" ("Join
 * now for free" before October 2026), which creates the free FanRewards account. The page says "By
 * joining, you agree to the Terms & Policies & Privacy Policy & to receive email from Fandango
 * Media Brands": there is no box to opt out, so the account gets Fandango's promotional email
 * until the user unsubscribes. The run unticks only optional marketing boxes, so this is
 * unchanged. An email that already has an account gets "Welcome back! That Fandango account
 * already exists". A OneTrust notice ("This site is now part of Versant", "Continue") covers the
 * page as it loads and is answered through its preference center. Mapped with --explore and the
 * page's script.
 */
export default {
  kind: "signup",
  id: "fandango-signup",
  name: "Fandango",
  startUrl: "https://www.fandango.com/accounts/join-now",
  allowedDomains: ["fandango.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor("#join-now-form input#first-name", 30_000);
    await declineCookies(ctx.cdp, { oneTrust: true, timeoutMs: 10_000 });
    return fillSteps(ctx, {
      // One page, so there is never a button to advance with.
      next: /(?!)/,
      submit: /^(create account|join now for free)$/i,
      signUp: true,
      form: "#join-now-form",
      existingAccount: /\bthat fandango account already exists\b/i,
      maxSteps: 2,
    });
  },
} satisfies SignupAdapter;
