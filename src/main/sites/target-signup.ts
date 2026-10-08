import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Target signs in and creates accounts from one email-first page ("Sign in or create account"):
 * after Continue, a new email gets the create-account form (first and last name, an optional
 * mobile number, a password) and a known one gets "Sign in to your account".
 */
export default {
  kind: "signup",
  id: "target-signup",
  name: "Target",
  // Redirects to the sign-in page; Target has no separate create-account address.
  startUrl: "https://www.target.com/account",
  allowedDomains: ["target.com"],
  async fill(ctx) {
    // The page shows "Loading content" for a few seconds before its email box.
    await ctx.cdp.waitFor('input[name="username"]', 30_000);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^create account$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
