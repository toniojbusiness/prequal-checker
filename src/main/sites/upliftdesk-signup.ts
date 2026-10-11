import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * UPLIFT Desk's BigCommerce store (headless): first and last name, company, phone, email and
 * password twice; "Create account" makes it.
 */
export default {
  kind: "signup",
  id: "upliftdesk-signup",
  name: "UPLIFT Desk",
  startUrl: "https://www.upliftdesk.com/register/",
  allowedDomains: ["upliftdesk.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="customer-confirmPassword"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input[name="customer-confirmPassword"])', maxSteps: 2 });
  },
} satisfies SignupAdapter;
