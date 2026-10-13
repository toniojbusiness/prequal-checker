import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** RIPT Apparel (pop-culture T-shirts), on its own site: its register page asks the email and the password twice; "Create Account" creates the account. */
export default {
  kind: "signup",
  id: "riptapparel-signup",
  name: "RIPT Apparel",
  startUrl: "https://riptapparel.com/register",
  allowedDomains: ["riptapparel.com"],
  category: "retail-apparel",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
