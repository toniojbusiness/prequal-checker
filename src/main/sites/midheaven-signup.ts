import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Midheaven Mailorder (records, CDs and tapes), on its own site: its login page holds the login form and, beside it, "Create Account" (name, email and password), its button, outside the form, creates the account. */
export default {
  kind: "signup",
  id: "midheaven-signup",
  name: "Midheaven Mailorder",
  startUrl: "https://midheaven.com/login",
  allowedDomains: ["midheaven.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
