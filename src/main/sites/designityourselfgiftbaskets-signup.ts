import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Design It Yourself Gift Baskets (Houston), on its own site: its register page asks the email, password twice, name, mobile number and billing address; "Create Account" creates the account. */
export default {
  kind: "signup",
  id: "designityourselfgiftbaskets-signup",
  name: "Design It Yourself Gift Baskets",
  startUrl: "https://www.designityourselfgiftbaskets.com/register",
  allowedDomains: ["designityourselfgiftbaskets.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
