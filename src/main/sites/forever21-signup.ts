import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Forever 21's US online store still sells after the 2025 store closures (Brands Online, LLC,
 * on Shopify, in USD) and uses
 * Shopify's customer accounts, which have no password and no separate sign-up: the email
 * page's "Continue" emails a 6-digit code, and the account exists once that code is submitted
 * on the next page. The code goes to the user. Its sign-in page first bounces through shop.app
 * to look for a Shop session, so that domain is allowed; "Continue with" Shop is never clicked.
 * The "Email me with news and offers" box is left as it is.
 */
export default {
  kind: "signup",
  id: "forever21-signup",
  name: "Forever 21",
  // Redirects to Shopify's sign-in page for the store (shopify.com/authentication/70278479906/login).
  startUrl: "https://www.forever21.com/account",
  allowedDomains: ["forever21.com", "shopify.com", "shop.app"],
  testRunSideEffect: "emails you a verification code",
  async fill(ctx) {
    const outcome = await fillSteps(ctx, { next: /^continue$/i, submit: /^submit$/i, signUp: true, maxSteps: 3 });
    // Once the user has entered the code during the hand-off, the run may find itself on the
    // new account's page, which has nothing to fill.
    const url = await ctx.cdp.evaluate<string>("location.href");
    return outcome === "unrecognized-page" && /^https:\/\/(shopify\.com\/70278479906\/account|www\.forever21\.com\/account)/.test(url) ? "submitted" : outcome;
  },
} satisfies SignupAdapter;
