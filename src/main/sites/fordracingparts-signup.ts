import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its rule, shown above the box: 12 or more characters with an upper- and a lower-case letter, a digit and a symbol. */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{12,}$/;

/**
 * Ford Performance Parts (Ford Racing Parts), its free account: /register's "Step 1: Create
 * Account Profile" asks the email twice and the password twice; "Create Account" creates the
 * account.
 */
export default {
  kind: "signup",
  id: "fordracingparts-signup",
  name: "Ford Performance Parts",
  startUrl: "https://www.fordracingparts.com/register/",
  allowedDomains: ["fordracingparts.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = "form#signupEmailForm";
    await ctx.cdp.waitFor(`${form} #inputPasswordConfirm`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Ford Performance Parts takes only passwords of 12 or more characters with an upper- and a lower-case letter, a digit and a symbol");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
