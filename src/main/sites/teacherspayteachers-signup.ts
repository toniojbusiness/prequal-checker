import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Teachers Pay Teachers' own site: first and last name, email, password and a box; "Sign up" makes
 * the account.
 */
export default {
  kind: "signup",
  id: "teacherspayteachers-signup",
  name: "Teachers Pay Teachers",
  startUrl: "https://www.teacherspayteachers.com/Signup",
  allowedDomains: ["teacherspayteachers.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#signupForm input#sc-password', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form#signupForm', maxSteps: 2 });
  },
} satisfies SignupAdapter;
