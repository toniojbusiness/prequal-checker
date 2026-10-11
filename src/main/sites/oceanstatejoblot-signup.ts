import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Ocean State Job Lot's own site: its Insider form (name, email, phone, ZIP, password twice);
 * "Create Account" makes it. The page also carries hidden copies of the form and a sign-in form.
 */
export default {
  kind: "signup",
  id: "oceanstatejoblot-signup",
  name: "Ocean State Job Lot",
  startUrl: "https://www.oceanstatejoblot.com/new-insider-signup",
  allowedDomains: ["oceanstatejoblot.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#mz-insider-signupform input#passwordSignup', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form#mz-insider-signupform', maxSteps: 2 });
  },
} satisfies SignupAdapter;
