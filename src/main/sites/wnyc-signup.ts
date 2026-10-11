import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * WNYC's own site (New York Public Radio): name, email twice and a password; "Sign up" makes the
 * account.
 */
export default {
  kind: "signup",
  id: "wnyc-signup",
  name: "WNYC",
  startUrl: "https://wnyc.org/signup",
  allowedDomains: ["wnyc.org"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="confirm_email"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form:has(input[name="confirm_email"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
