import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Plaid Hat Games (board game publisher: Mice and Mystics, Dead of Winter), on Django allauth:
 * /accounts/signup/ asks the email and the password twice; "Sign Up" creates the account.
 */
export default {
  kind: "signup",
  id: "plaidhatgames-signup",
  name: "Plaid Hat Games",
  startUrl: "https://www.plaidhatgames.com/accounts/signup/",
  allowedDomains: ["plaidhatgames.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = "form#signup_form";
    await ctx.cdp.waitFor(`${form} #id_password2`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
