import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Byourbed (oversized bedding), on its own storefront: its register page asks the email, password twice, country, name and address, with address line 2 and company left empty; "Create Account" creates the account. */
export default {
  kind: "signup",
  id: "byourbed-signup",
  name: "Byourbed",
  startUrl: "https://byourbed.com/register",
  allowedDomains: ["byourbed.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
