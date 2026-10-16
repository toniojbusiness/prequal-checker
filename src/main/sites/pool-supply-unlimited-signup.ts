import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Pool Supply Unlimited (pool and spa supplies), on its own site: "Register" asks the first and
 * last name, the email and a password; its "Register" button creates the account.
 */
export default {
  kind: "signup",
  id: "pool-supply-unlimited-signup",
  name: "Pool Supply Unlimited",
  startUrl: "https://www.poolsupplyunlimited.com/register",
  allowedDomains: ["poolsupplyunlimited.com"],
  category: "retail-home",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="Register_UserPassword"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
