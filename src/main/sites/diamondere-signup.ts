import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Diamondere's own site: its create form beside the sign-in form (first and last name, email,
 * password and a box); "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "diamondere-signup",
  name: "Diamondere",
  startUrl: "https://www.diamondere.com/login",
  allowedDomains: ["diamondere.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#register_pass', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input#register_pass)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
