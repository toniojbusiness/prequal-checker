import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** IBSpot (beauty, health and wellness brands), on Spree: its sign-up page asks the email and the password twice; "Sign Up" creates the account. */
export default {
  kind: "signup",
  id: "ibspot-signup",
  name: "IBSpot",
  startUrl: "https://www.ibspot.com/signup",
  allowedDomains: ["ibspot.com"],
  category: "retail-beauty",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
