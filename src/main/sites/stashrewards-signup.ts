import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Stash Hotel Rewards' own site: first and last name, email, password and an email box, unticked;
 * "Join" makes the free membership.
 */
export default {
  kind: "signup",
  id: "stashrewards-signup",
  name: "Stash Hotel Rewards",
  startUrl: "https://www.stashrewards.com/join",
  allowedDomains: ["stashrewards.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#join-page-form input#user_password', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^join$/i, signUp: true, form: 'form#join-page-form', maxSteps: 2 });
  },
} satisfies SignupAdapter;
