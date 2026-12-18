import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The form's password rule, in its own words under the box: "Minimum 8 characters with at least 1
 * numeric, 1 special character, 1 capital letter & 1 lower case letter". The filler can't read a
 * rule worded with figures ("1 special character") out of what the site says when it turns a
 * password down, so it is declared: the first saved password that fits is typed.
 */
const PASSWORD_RULE = /^(?=.*\d)(?=.*[^A-Za-z0-9])(?=.*[A-Z])(?=.*[a-z]).{8,}$/;

/** De Beers Jewellers, on its own US store: its login page holds the login form and, beside it, "Create Account" (email, name, password and a newsletter box, left unticked), the form with a name box; its button creates the account. */
export default {
  kind: "signup",
  id: "debeers-signup",
  name: "De Beers Jewellers",
  startUrl: "https://www.debeers.com/en-us/customer/account/login/view",
  allowedDomains: ["debeers.com"],
  category: "retail-jewelry",
  async fill(ctx) {
    const form = 'form:has(input[type="password"]):has(input[name*="first" i], input[id*="first" i])';
    await ctx.cdp.waitFor(form, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "De Beers takes only passwords of 8 or more characters with a number, a special character, a capital and a lowercase letter");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
