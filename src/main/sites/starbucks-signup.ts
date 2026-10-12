import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Starbucks Rewards on its own sign-in service (auth.starbucks.com): its account page's create
 * button opens the sign-up form there, drawn by script, with a password; "Create account" makes the
 * free Rewards account. The sign-in service's own sign-up address needs the session that page starts.
 */
export default {
  kind: "signup",
  id: "starbucks-signup",
  name: "Starbucks Rewards",
  startUrl: "https://www.starbucks.com/account/create",
  allowedDomains: ["starbucks.com"],
  async fill(ctx) {
    await clickButton(ctx.cdp, /^(create (an )?account|join now|sign up)$/i, 30_000);
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    return fillSteps(ctx, { next: /^continue$/i, submit: /^create account$/i, signUp: true, maxSteps: 4 });
  },
} satisfies SignupAdapter;
