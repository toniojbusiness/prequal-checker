import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Covercraft's own SAP Commerce store: first and last name, email twice, password twice, a
 * newsletter box, unticked, and a terms box, with reCAPTCHA v3 (no box); "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "covercraft-signup",
  name: "Covercraft",
  startUrl: "https://www.covercraft.com/login/register",
  allowedDomains: ["covercraft.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="confirmpassword"]', 30_000);
    // "Password cannot contain consecutive identical characters".
    const run = withPasswordRule(ctx, /^(?!.*(.)\1).+$/, "Covercraft takes only passwords without the same character twice in a row");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input[name="confirmpassword"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
