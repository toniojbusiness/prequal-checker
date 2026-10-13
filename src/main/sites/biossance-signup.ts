import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Biossance (clean skincare), on THG's storefront: its register page asks the full name, the email and the password twice, with an optional birth date, referrer code and phone, and an SMS box left unticked; "Create Account" creates the account. */
export default {
  kind: "signup",
  id: "biossance-signup",
  name: "Biossance",
  startUrl: "https://www.biossance.com/account/register/",
  allowedDomains: ["biossance.com"],
  category: "retail-beauty",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input[type="password"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
