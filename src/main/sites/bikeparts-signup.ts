import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** "Please enter your password, between 5 and 12 characters." */
const PASSWORD_RULE = /^.{5,12}$/;

/**
 * Bikeparts.com (bike parts), on its own ASP.NET site. Its log-in page holds "Already registered?"
 * and, beside it, "Create an account": first and last name, email and the password twice; "Create
 * an account" makes the account.
 */
export default {
  kind: "signup",
  id: "bikeparts-signup",
  name: "Bikeparts.com",
  startUrl: "https://www.bikeparts.com/Account/Login",
  allowedDomains: ["bikeparts.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = 'form[action="/Account/CreateAccount"]';
    await ctx.cdp.waitFor(`${form} input#ConfirmPassword`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Bikeparts.com takes only passwords of 5 to 12 characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
