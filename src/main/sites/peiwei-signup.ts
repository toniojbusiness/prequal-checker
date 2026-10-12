import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Pei Wei's ordering site (on Olo): first and last name, email, phone, password, an optional
 * referral code and a terms box; "Sign Up" makes the account.
 */
export default {
  kind: "signup",
  id: "peiwei-signup",
  name: "Pei Wei",
  startUrl: "https://order.peiwei.com/sign-up?referrer=%2F",
  allowedDomains: ["peiwei.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#password', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input#password)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
