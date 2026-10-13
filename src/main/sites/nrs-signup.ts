import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** NRS (Northwest River Supplies, paddling gear), on its own site: its registration page asks the email and the password twice; "Create New Account" creates the account and agrees to its terms by the click. */
export default {
  kind: "signup",
  id: "nrs-signup",
  name: "NRS",
  startUrl: "https://www.nrs.com/shop/account-registration",
  allowedDomains: ["nrs.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create new account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
