import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Casey's Rewards, its own site: its sign-in page's "Create an account" opens the create form
 * (name, email, mobile number, birthday, ZIP, password); "Create account" creates the account. Its
 * email and text opt-ins are left unticked and its friend-invite code empty.
 */
export default {
  kind: "signup",
  id: "caseys-signup",
  name: "Casey's",
  startUrl: "https://www.caseys.com/login",
  allowedDomains: ["caseys.com"],
  category: "retail-food",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    await clickButton(ctx.cdp, /^create an account$/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
