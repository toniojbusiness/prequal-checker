import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Farm King (farm, home and clothing stores, Illinois), on its own site: its register page asks
 * the email, the name and the password twice; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "farm-king-signup",
  name: "Farm King",
  startUrl: "https://www.farmking.com/Account/Register",
  allowedDomains: ["farmking.com"],
  category: "retail-tools",
  async fill(ctx) {
    const form = 'form[action="/Account/Register"]';
    await ctx.cdp.waitFor(`${form} input#ConfirmPassword`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
