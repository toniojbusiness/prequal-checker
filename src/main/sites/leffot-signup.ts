import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Leffot (men's shoes, New York), on its own site: its create page asks the name, email and password twice; "Create Account" creates the account (not the footer's "Subscribe"). */
export default {
  kind: "signup",
  id: "leffot-signup",
  name: "Leffot",
  startUrl: "https://leffot.com/account/create",
  allowedDomains: ["leffot.com"],
  category: "retail-apparel",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
