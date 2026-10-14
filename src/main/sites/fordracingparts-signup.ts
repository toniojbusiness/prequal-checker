import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Ford Performance Parts (Ford Racing Parts), its free account: /register shows its log-in form,
 * whose "Create Account" opens the sign-up form beside it: the email twice and the password twice;
 * its own "Create Account" creates the account.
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
    await ctx.cdp.waitFor("form#login-form #loginUserPassword", 30_000);
    // The sign-up form shows once the log-in form's "Create Account" is clicked.
    if (!(await ctx.cdp.exists(`${form} #inputPasswordConfirm`))) await clickButton(ctx.cdp, /^create (an )?account$/i, 30_000);
    await ctx.cdp.waitFor(`${form} #inputPasswordConfirm`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
