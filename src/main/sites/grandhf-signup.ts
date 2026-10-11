import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Grand Home Furnishings' own site: first and last name, email and password twice, with an
 * invisible reCAPTCHA (no box); "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "grandhf-signup",
  name: "Grand Home Furnishings",
  startUrl: "https://www.grandhf.com/register",
  allowedDomains: ["grandhf.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#ConfirmPassword', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: 'form[action="/register"]', maxSteps: 2 });
  },
} satisfies SignupAdapter;
