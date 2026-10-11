import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Wind & Weather's own site: first and last name, email, password twice and a newsletter box,
 * unticked; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "windandweather-signup",
  name: "Wind & Weather",
  startUrl: "https://www.windandweather.com/create-account",
  allowedDomains: ["windandweather.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#registerPasswordConfirm', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: 'form:has(input#registerPasswordConfirm)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
