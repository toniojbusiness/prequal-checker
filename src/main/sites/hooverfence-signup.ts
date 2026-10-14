import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Hoover Fence Co. (fencing supplies and kits, Newton Falls, Ohio), on its own site. Its register
 * page is one form: first and last name, the email twice, the password twice and a sales-emails
 * box (left unticked); "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "hooverfence-signup",
  name: "Hoover Fence Co.",
  startUrl: "https://www.hooverfence.com/register",
  allowedDomains: ["hooverfence.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    const run = withPasswordRule(
      ctx,
      /^(?=.*[A-Z])(?=.*[a-z])(?=.*\d).{6,}$/,
      "Hoover Fence takes only passwords of 6 or more characters with an upper and a lower case letter and a digit",
    );
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
