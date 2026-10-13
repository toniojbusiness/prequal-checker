import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** De Beers Jewellers, on its own US store: its login page holds the login form and, beside it, "Create Account" (email, name, password and a newsletter box, left unticked), the form with a name box; its button creates the account. */
export default {
  kind: "signup",
  id: "debeers-signup",
  name: "De Beers Jewellers",
  startUrl: "https://www.debeers.com/en-us/customer/account/login/view",
  allowedDomains: ["debeers.com"],
  category: "retail-jewelry",
  async fill(ctx) {
    const form = 'form:has(input[type="password"]):has(input[name*="first" i], input[id*="first" i])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
