import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Feeders Grain & Farm Supply (farm, feed, pet and garden supply, Iowa), on its own site: its
 * register page asks the name, the email, an optional phone and the password twice; "Create
 * account" creates the account.
 */
export default {
  kind: "signup",
  id: "feeders-grain-signup",
  name: "Feeders Grain & Farm Supply",
  startUrl: "https://feedersgrain.com/register",
  allowedDomains: ["feedersgrain.com"],
  category: "retail-tools",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="password_confirmation"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
