import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Geiger's own site: its create form beside the sign-in form (email and password); "Create Account"
 * makes it.
 */
export default {
  kind: "signup",
  id: "shopgeigers-signup",
  name: "Geiger's",
  startUrl: "https://www.shopgeigers.com/login.cfm",
  allowedDomains: ["shopgeigers.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#createAccount input#passwrdReg', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form#createAccount', maxSteps: 2 });
  },
} satisfies SignupAdapter;
