import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Thrill Jockey (independent label and its store, Chicago), on Spree: /signup's "New Customer" form
 * asks the email and the password twice; "Create" creates the account.
 */
export default {
  kind: "signup",
  id: "thrilljockey-signup",
  name: "Thrill Jockey",
  startUrl: "https://www.thrilljockey.com/signup",
  allowedDomains: ["thrilljockey.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form#new_spree_user";
    await ctx.cdp.waitFor(`${form} #spree_user_password_confirmation`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
