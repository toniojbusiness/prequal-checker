import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Soma Fabrications' own Odoo store: email, name and password twice; "Sign up" makes the account.
 */
export default {
  kind: "signup",
  id: "somafab-signup",
  name: "Soma Fabrications",
  startUrl: "https://www.somafab.com/web/signup",
  allowedDomains: ["somafab.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form.oe_signup_form input#confirm_password', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form: 'form.oe_signup_form', maxSteps: 2 });
  },
} satisfies SignupAdapter;
