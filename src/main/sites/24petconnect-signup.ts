import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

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
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
