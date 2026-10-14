import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Cinema Treasures (the historic movie-theater database and community), on its own Rails site:
 * /signup asks a username, the email and the password twice, with an optional avatar upload left
 * empty; "Sign Up" creates the account.
 */
export default {
  kind: "signup",
  id: "cinematreasures-signup",
  name: "Cinema Treasures",
  startUrl: "https://www.cinematreasures.org/signup",
  allowedDomains: ["cinematreasures.org"],
  category: "entertainment",
  async fill(ctx) {
    const form = "form#new_user";
    await ctx.cdp.waitFor(`${form} #user_password_confirmation`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
