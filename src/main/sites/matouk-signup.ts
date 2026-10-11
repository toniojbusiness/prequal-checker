import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * MATOUK's own site: one sign-up form (title, first and last name, email, password); "Create an
 * account" makes it.
 */
export default {
  kind: "signup",
  id: "matouk-signup",
  name: "MATOUK",
  startUrl: "https://www.matouk.com/sign-up",
  allowedDomains: ["matouk.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="first_name"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form: 'form:has(input[name="first_name"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
