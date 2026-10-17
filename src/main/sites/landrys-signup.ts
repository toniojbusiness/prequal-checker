import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Landry's Bicycles (bike shops, Massachusetts), on the bike-shop storefront Black Mountain Bicycles uses: its register page asks the
 * first and last name, the email, an optional phone and the password twice; "Create account"
 * creates the account.
 */
export default {
  kind: "signup",
  id: "landrys-signup",
  name: "Landry's Bicycles",
  startUrl: "https://www.landrys.com/register",
  allowedDomains: ["landrys.com"],
  category: "retail-sports",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="confirmPassword"], input#confirmPassword', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
