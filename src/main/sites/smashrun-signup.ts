import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Smashrun (run statistics), on its own site: first and last name, email, one password and "I
 * certify that I am at least 16 years of age.", ticked; "Create Account" makes the free account.
 */
export default {
  kind: "signup",
  id: "smashrun-signup",
  name: "Smashrun",
  startUrl: "https://secure.smashrun.com/signup",
  allowedDomains: ["smashrun.com"],
  category: "fitness",
  async fill(ctx) {
    const form = "form#registerForm";
    await ctx.cdp.waitFor(`${form} input#password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
