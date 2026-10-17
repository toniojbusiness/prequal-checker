import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Duke City Games (a trading card and board game store, Albuquerque, New Mexico), on the Talaria
 * store platform: its register page asks the first and last name, the email and the password
 * twice (its password boxes labelled for the filler); "Sign Up" creates the account.
 */
export default {
  kind: "signup",
  id: "duke-city-games-signup",
  name: "Duke City Games",
  startUrl: "https://dukecity.games/register",
  allowedDomains: ["dukecity.games"],
  category: "retail-hobbies",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[type="password"][autocomplete="new-password"]', 30_000);
    // Its labels are plain divs, so its password boxes (no name or id) read as nothing; each is
    // given its label's words.
    await ctx.cdp.evaluate(`document.querySelectorAll('form input[type="password"]').forEach((el, i) => el.setAttribute("aria-label", i ? "Retype password" : "Password"))`);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^sign up$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
