import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** RJourney's rule, in its own words: at least 6 characters with a number, an upper-case and a lower-case letter. */
const PASSWORD_RULE = /^(?=.*[A-Z])(?=.*[a-z])(?=.*\d).{6,}$/;

/**
 * RJourney (campgrounds and RV parks in about 20 states; its free guest account), on its ASP.NET
 * customer portal: "Customer Portal Registration" asks the email and the password twice;
 * "Register" creates the account. No site is ever booked.
 */
export default {
  kind: "signup",
  id: "rjourney-signup",
  name: "RJourney",
  startUrl: "https://portal.rjourney.com/Account/Register",
  allowedDomains: ["rjourney.com"],
  category: "travel",
  async fill(ctx) {
    const run = withPasswordRule(ctx, PASSWORD_RULE, "RJourney takes only passwords of 6 or more characters with a number, an upper-case and a lower-case letter");
    const form = "form#frmRegister";
    await run.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
