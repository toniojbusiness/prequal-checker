import { handOffIfBlocked } from "../adapters/guards";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * NerdWallet's free account, on its Auth0 sign-in (auth.nerdwallet.com), which
 * nerdwallet.com/register opens at its sign-up page: "See all your money, all in one place with
 * a NerdWallet account". The first step asks only the email, beside a Cloudflare Turnstile check
 * (it clears itself, or goes to the user), and its "CONTINUE" only looks the email up. A step
 * offering a passkey follows (/u/signup/passkeys), left with "Continue without a passkey"; "SET
 * UP PASSKEY" is never clicked. The last step (/u/signup/password) shows the email again and asks
 * the first and last name and a password, ending in "CREATE AN ACCOUNT" ("By signing up, I agree
 * to NerdWallet's Terms of Service and Privacy Policy": there is no terms box). "CONTINUE WITH
 * APPLE" and "CONTINUE WITH GOOGLE" are never clicked.
 */
export default {
  kind: "signup",
  id: "nerdwallet-signup",
  name: "NerdWallet",
  startUrl: "https://www.nerdwallet.com/register",
  allowedDomains: ["nerdwallet.com"],
  category: "finance",
  async fill(ctx) {
    await handOffIfBlocked(ctx);
    await ctx.cdp.waitFor("form input", 30_000);
    return fillSteps(ctx, { next: /^continue$/i, skip: /^continue without a passkey$/i, submit: /^create an account$/i, signUp: true, maxSteps: 5 });
  },
} satisfies SignupAdapter;
