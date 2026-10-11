import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Wine.com, on its own storefront. Its register page's form is first and last name, email and a
 * password; "Create Account" creates the account. The header's ship-to state, search box and the
 * footer's email box are outside it. Its reCAPTCHA v3 scores only.
 */
export default {
  kind: "signup",
  id: "wine-com-signup",
  name: "Wine.com",
  startUrl: "https://www.wine.com/auth/register?next=%2F",
  allowedDomains: ["wine.com"],
  async fill(ctx) {
    const form = 'form:has(input[name="firstName"])';
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
