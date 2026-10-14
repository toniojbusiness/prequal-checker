import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Porch (the home-projects marketplace), on its own site: its free account's "Create an account"
 * form asks first and last name, phone, email and the password twice. "Sign Up", greyed out until
 * every box is valid, creates the account and agrees to the terms by the click itself. No
 * insurance quote or policy is ever started.
 */
export default {
  kind: "signup",
  id: "porch-signup",
  name: "Porch",
  startUrl: "https://porch.com/signup",
  allowedDomains: ["porch.com"],
  category: "services",
  async fill(ctx) {
    const form = 'form:has(input[name="confirmPassword"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
