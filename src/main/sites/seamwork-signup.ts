import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Seamwork (sewing patterns and magazine), on its own site: its register page asks the name, email and password twice; "Create Account" creates the account. */
export default {
  kind: "signup",
  id: "seamwork-signup",
  name: "Seamwork",
  startUrl: "https://www.seamwork.com/account/register",
  allowedDomains: ["seamwork.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
