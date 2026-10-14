import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The Swoondle Society (kids' clothing trade-in and resale), on its own site: its register page asks the email and the password twice, with a required terms box (ticked), an optional referral code left empty and a promotions box left unticked; "Register" creates the account. */
export default {
  kind: "signup",
  id: "swoondlesociety-signup",
  name: "The Swoondle Society",
  startUrl: "https://www.swoondlesociety.com/register.html",
  allowedDomains: ["swoondlesociety.com"],
  category: "retail-kids",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
