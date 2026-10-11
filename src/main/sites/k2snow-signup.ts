import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * K2 Snow's BigCommerce store (headless): email twice, password twice, first and last name, list
 * boxes, unticked, and a privacy box; "Submit" makes the account.
 */
export default {
  kind: "signup",
  id: "k2snow-signup",
  name: "K2 Snow",
  startUrl: "https://k2snow.com/en-us/account/create",
  allowedDomains: ["k2snow.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#new-customer-form input[name="confirmPassword"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form: 'form#new-customer-form', maxSteps: 2 });
  },
} satisfies SignupAdapter;
