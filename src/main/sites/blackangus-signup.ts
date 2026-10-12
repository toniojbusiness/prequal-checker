import { clickButton, fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Black Angus Steakhouse's own site: its rewards page's "Register" tab, beside "Sign In", shows the
 * form (email, name, password twice, an email box, unticked); "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "blackangus-signup",
  name: "Black Angus Steakhouse",
  startUrl: "https://www.blackangus.com/rewards",
  allowedDomains: ["blackangus.com"],
  async fill(ctx) {
    // The form shows once its "Register" tab is picked.
    await ctx.cdp.waitFor("form#loginForm", 30_000);
    await clickButton(ctx.cdp, /^register$/i);
    await ctx.cdp.waitFor('form#registerForm input#regPassword', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form: 'form#registerForm', maxSteps: 2 });
  },
} satisfies SignupAdapter;
