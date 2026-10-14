import { withPasswordRule } from "../adapters/kit/password";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * ASP.NET Identity's default password rule, which the site keeps: a lower-case and a capital
 * letter, a digit and a character that is neither, 6 to 100 characters. A password without one
 * gets only "An error occurred while processing your request."
 */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{6,100}$/;

/**
 * 24Petconnect (lost, found and adoptable animals from partner shelters, by Pethealth's 24Pet), on
 * ASP.NET: /account/register asks the email and the password twice (6 or more characters);
 * "Register" creates the account.
 */
export default {
  kind: "signup",
  id: "24petconnect-signup",
  name: "24Petconnect",
  startUrl: "https://24petconnect.com/account/register",
  allowedDomains: ["24petconnect.com"],
  category: "pets",
  async fill(ctx) {
    const form = 'form[action="/Account/Register"]';
    await ctx.cdp.waitFor(`${form} #ConfirmPassword`, 30_000);
    const run = withPasswordRule(ctx, PASSWORD_RULE, "24Petconnect takes only passwords of 6 to 100 characters with a lower-case and a capital letter, a digit and a symbol");
    // One page, so there is never a button to advance with.
    return fillSteps(run, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
