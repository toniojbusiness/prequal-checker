import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Lusty Monk (mustard maker, Asheville, North Carolina), its UltraCart store account: "My
 * Account"'s "Register to create a new Account" form asks the email and the password twice;
 * "Register" creates the account. The sign-in form beside it is never filled.
 */
export default {
  kind: "signup",
  id: "lustymonk-signup",
  name: "Lusty Monk",
  startUrl: "https://www.lustymonk.com/cgi-bin/UCMyAccount",
  allowedDomains: ["lustymonk.com"],
  category: "retail-food",
  async fill(ctx) {
    const form = 'form:has(input[name="passwordConfirm"])';
    await ctx.cdp.waitFor(`${form} input[name="passwordConfirm"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
