import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The page's password rule, in its own words: "at least between four (4) to ten (10) characters long". */
const PASSWORD_RULE = /^.{4,10}$/;

/**
 * Phonica Records (independent vinyl record shop, Soho, London; ships worldwide), on its own site:
 * /user/register asks a username, first and last name, the email and the password twice (see
 * PASSWORD_RULE); "Register" creates the account.
 */
export default {
  kind: "signup",
  id: "phonica-signup",
  name: "Phonica Records",
  startUrl: "https://www.phonicarecords.com/user/register",
  allowedDomains: ["phonicarecords.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form.form-register";
    await ctx.cdp.waitFor(`${form} input[name="register-password2"]`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Phonica Records takes only passwords of 4 to 10 characters");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
