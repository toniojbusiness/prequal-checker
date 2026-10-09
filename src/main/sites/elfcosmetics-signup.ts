import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * e.l.f. Cosmetics (its free Beauty Squad rewards) runs on Shopify, with Shopify's customer
 * accounts on shopify.com, as Forever 21's are: no password and no separate sign-up. The
 * store's /account redirects to the "Join or sign in to e.l.f. Beauty Squad" email page, whose
 * "Continue" emails a 6-digit code; the account exists once that code is submitted on the next
 * page, which the user does. An email that already has an account gets the same code and is
 * signed in. "Continue with" Shop is never clicked, and the page's "Submit" is a hidden
 * enter-key button, not a step. The "Sign up to receive emails" box is left as it is.
 */
export default {
  kind: "signup",
  id: "elfcosmetics-signup",
  name: "e.l.f. Cosmetics",
  // Redirects to Shopify's sign-in page for the store (shopify.com/authentication/66122514520/login).
  startUrl: "https://www.elfcosmetics.com/account",
  allowedDomains: ["elfcosmetics.com", "shopify.com", "shop.app"],
  testRunSideEffect: "emails you a verification code",
  async fill(ctx) {
    const outcome = await fillSteps(ctx, { next: /^continue$/i, submit: /^submit$/i, signUp: true, maxSteps: 3 });
    // Once the user has entered the code during the hand-off, the run may find itself on the
    // new account's page, which has nothing to fill.
    const url = await ctx.cdp.evaluate<string>("location.href");
    return outcome === "unrecognized-page" && /^https:\/\/(shopify\.com\/66122514520\/account|www\.elfcosmetics\.com\/account(?!\/login))/.test(url) ? "submitted" : outcome;
  },
} satisfies SignupAdapter;
