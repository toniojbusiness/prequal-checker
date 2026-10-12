import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Budget Fastbreak's own enrollment (Avis Budget Group): country, names, phone, email, username, a
 * password of 10 or more characters and an address, with an invisible reCAPTCHA (no box); "Save"
 * makes the free profile. The sign-in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "budget-signup",
  name: "Budget Fastbreak",
  startUrl: "https://www.budget.com/en/loyalty-profile/fastbreak/enrollment",
  allowedDomains: ["budget.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#enrollmentForm input[name="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^save$/i, signUp: true, form: 'form#enrollmentForm', maxSteps: 2 });
  },
} satisfies SignupAdapter;
