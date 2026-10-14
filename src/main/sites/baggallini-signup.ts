import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Baggallini (travel bags), on its own site: its sign-up page asks the name, email and password
 * twice; "Create Account" creates the account, and its "Check your inbox" page
 * (`?verificationSent=true`) waits for the link it emails, from a sender not yet known.
 */
export default {
  kind: "signup",
  id: "baggallini-signup",
  name: "Baggallini",
  startUrl: "https://www.baggallini.com/signup",
  allowedDomains: ["baggallini.com"],
  category: "retail-apparel",
  asks: ["emailed-link"],
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
