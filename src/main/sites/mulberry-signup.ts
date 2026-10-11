import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Mulberry's own US site: email, title, names, country, gender and birthday, password twice, a
 * product-emails box, unticked, and a terms box; "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "mulberry-signup",
  name: "Mulberry",
  startUrl: "https://www.mulberry.com/us/create-account",
  allowedDomains: ["mulberry.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#registerForm input[name="checkPwd"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form#registerForm', maxSteps: 2 });
  },
} satisfies SignupAdapter;
