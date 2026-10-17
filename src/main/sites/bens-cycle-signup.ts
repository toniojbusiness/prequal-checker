import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Ben's Cycle (a bike shop, Milwaukee, Wisconsin), on the bike-shop storefront Black Mountain Bicycles uses: its register page asks the
 * first and last name, the email, an optional phone and the password twice; "Create account"
 * creates the account.
 */
export default {
  kind: "signup",
  id: "bens-cycle-signup",
  name: "Ben's Cycle",
  startUrl: "https://www.benscycle.com/register",
  allowedDomains: ["benscycle.com"],
  category: "retail-sports",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="confirmPassword"], input#confirmPassword', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
