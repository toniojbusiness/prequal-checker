import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** LAFCO (home fragrance and candles), on its own site: its create page asks the email, password and name; "Continue" creates the account. */
export default {
  kind: "signup",
  id: "lafco-signup",
  name: "LAFCO",
  startUrl: "https://www.lafco.com/register-account.html",
  allowedDomains: ["lafco.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
