import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Furniture Row's own site: first and last name, email, a username, password and an email-list box,
 * unticked; "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "furniturerow-signup",
  name: "Furniture Row",
  startUrl: "https://www.furniturerow.com/register",
  allowedDomains: ["furniturerow.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input#login', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input#login)', maxSteps: 2 });
  },
} satisfies SignupAdapter;
