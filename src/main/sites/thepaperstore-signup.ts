import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * The Paper Store's own site: email, first and last name, phone, birthday month and day, password
 * twice and a marketing box, unticked; "Create an Account" makes it.
 */
export default {
  kind: "signup",
  id: "thepaperstore-signup",
  name: "The Paper Store",
  startUrl: "https://www.thepaperstore.com/register",
  allowedDomains: ["thepaperstore.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="confirmPassword"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create an account$/i, signUp: true, form: 'form:has(input[name="confirmPassword"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
