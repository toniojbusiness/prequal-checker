import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Golf Locker (golf equipment), on its own site. Its log-in page holds the create form: first and
 * last name, email and the password twice; "Create your account" makes the account.
 */
export default {
  kind: "signup",
  id: "golflocker-signup",
  name: "Golf Locker",
  startUrl: "https://www.golflocker.com/login.html",
  allowedDomains: ["golflocker.com"],
  category: "retail-sports",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="PasswordVerify"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create your account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
