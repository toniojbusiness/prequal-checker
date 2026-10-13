import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** All Filters (water and air filters), on its own site: its create page asks the name, email, password twice and phone; "Register" creates the account. */
export default {
  kind: "signup",
  id: "allfilters-signup",
  name: "All Filters",
  startUrl: "https://www.allfilters.com/create",
  allowedDomains: ["allfilters.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
