import { withPasswordRule } from "../adapters/kit/password";
import { clickButtonIfShown } from "../adapters/kit/popups";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The site's password rule: 6 or more characters with a lower-case letter, a capital and a digit. */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{6,}$/;

/** The cookie notice's one button. */
const COOKIE_NOTICE = /^i accept$/i;

/**
 * Mezco Toyz (collectible pop-culture figures and toys, Long Island City, New York), on its own
 * site: /register asks first and last name, the email twice and the password twice, with a sales
 * and promotions box left unticked; its "Register" creates the account. Its cookie notice, a dialog
 * over the whole page with only "I Accept" ("By continuing to use this site ... your consent is
 * deemed to be provided"), opens some seconds in, so it is waited for (up to 15 s) and answered
 * before the form is filled and at the start of each step. The search and footer buttons are
 * never clicked.
 */
export default {
  kind: "signup",
  id: "mezcotoyz-signup",
  name: "Mezco Toyz",
  startUrl: "https://www.mezcotoyz.com/register",
  allowedDomains: ["mezcotoyz.com"],
  category: "retail-kids",
  async fill(ctx) {
    const form = "form:has(.register-btn)";
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    await clickButtonIfShown(ctx.cdp, COOKIE_NOTICE, 15_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Mezco Toyz takes only passwords of 6 or more characters with a lower-case letter, a capital and a digit");
    // One page, so there is never a button to advance with.
    return fillSteps(run, {
      next: /(?!)/,
      submit: /^register$/i,
      signUp: true,
      form,
      maxSteps: 2,
      beforePage: async ({ cdp }) => {
        await clickButtonIfShown(cdp, COOKIE_NOTICE, 500);
      },
    });
  },
} satisfies SignupAdapter;
