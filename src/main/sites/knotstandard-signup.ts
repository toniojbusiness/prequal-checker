import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Knot Standard (custom menswear and womenswear), on its own site: its create page asks the name, email and a password; "Create Your Account" creates the account. */
export default {
  kind: "signup",
  id: "knotstandard-signup",
  name: "Knot Standard",
  startUrl: "https://www.knotstandard.com/account/create/?retref=set",
  allowedDomains: ["knotstandard.com"],
  category: "retail-apparel",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create your account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
