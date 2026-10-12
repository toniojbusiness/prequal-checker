import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Starbucks Rewards on its own sign-in service (auth.starbucks.com): its sign-up form, drawn by
 * script, with a password; "Create account" makes the free Rewards account.
 */
export default {
  kind: "signup",
  id: "starbucks-signup",
  name: "Starbucks Rewards",
  startUrl: "https://auth.starbucks.com/u/signup",
  allowedDomains: ["starbucks.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^create account$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
