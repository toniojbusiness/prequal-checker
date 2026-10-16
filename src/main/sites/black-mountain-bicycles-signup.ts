import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Black Mountain Bicycles (a bike shop, San Diego), on its own site: its register page asks the
 * first and last name, the email, an optional phone and the password twice; "Create account"
 * creates the account.
 */
export default {
  kind: "signup",
  id: "black-mountain-bicycles-signup",
  name: "Black Mountain Bicycles",
  startUrl: "https://www.blackmountainbicycles.com/register",
  allowedDomains: ["blackmountainbicycles.com"],
  category: "retail-sports",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="confirmPassword"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
