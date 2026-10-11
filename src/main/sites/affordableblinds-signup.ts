import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Affordable Blinds' own site: first and last name, email and password twice; "Create Account"
 * makes it.
 */
export default {
  kind: "signup",
  id: "affordableblinds-signup",
  name: "Affordable Blinds",
  startUrl: "https://affordableblinds.com/signup",
  allowedDomains: ["affordableblinds.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#signup-confirm-password', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input#signup-confirm-password)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
