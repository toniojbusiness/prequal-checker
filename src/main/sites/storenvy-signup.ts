import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Storenvy's own site: a username, email and password (its "create a store" box is left unticked);
 * "Join Now" makes the shopper account.
 */
export default {
  kind: "signup",
  id: "storenvy-signup",
  name: "Storenvy",
  startUrl: "https://www.storenvy.com/join?user_return_to=https%3A%2F%2Fwww.storenvy.com%2F",
  allowedDomains: ["storenvy.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor('form#join-form input#user_password', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^join now$/i, signUp: true, form: 'form#join-form', maxSteps: 2 });
  },
} satisfies SignupAdapter;
