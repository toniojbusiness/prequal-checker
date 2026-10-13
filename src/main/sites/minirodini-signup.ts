import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Mini Rodini (kids' clothing), on its own US store: its register page asks the name, email and password twice, with a required terms box, ticked; "Register Account" creates the account. */
export default {
  kind: "signup",
  id: "minirodini-signup",
  name: "Mini Rodini",
  startUrl: "https://www.minirodini.com/us/account/register",
  allowedDomains: ["minirodini.com"],
  category: "retail-kids",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
