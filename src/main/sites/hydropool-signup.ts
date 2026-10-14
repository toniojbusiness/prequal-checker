import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Hydropool (pool and spa supplies, Gaithersburg, Maryland), on Interchange. Its create-account
 * page is one form: email and the password twice; "Create Account" makes the account.
 */
export default {
  kind: "signup",
  id: "hydropool-signup",
  name: "Hydropool",
  startUrl: "https://www.hydropool.com/cgi-bin/hydro/create-account.html",
  allowedDomains: ["hydropool.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
