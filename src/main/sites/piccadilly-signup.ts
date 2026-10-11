import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Piccadilly's own site: phone, first and last name, email, password twice, a terms box and a
 * marketing box, unticked; "Sign up" makes the account.
 */
export default {
  kind: "signup",
  id: "piccadilly-signup",
  name: "Piccadilly",
  startUrl: "https://www.piccadilly.com/signup",
  allowedDomains: ["piccadilly.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="confirmPassword"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[name="confirmPassword"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
