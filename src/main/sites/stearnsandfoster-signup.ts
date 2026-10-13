import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Stearns & Foster (Tempur Sealy's mattresses), on its own store: its register page asks the email and a password; "Create Account" creates the account. */
export default {
  kind: "signup",
  id: "stearnsandfoster-signup",
  name: "Stearns & Foster",
  startUrl: "https://www.stearnsandfoster.com/store/accounts/register/",
  allowedDomains: ["stearnsandfoster.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
