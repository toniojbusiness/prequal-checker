import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** The title dropdown still on its prompt, "Select title", whose value is "N" rather than empty. */
const TITLE_UNCHOSEN = `document.querySelector('#newUserForm [name="Title"]')?.value === "N"`;

/**
 * Vacations To Go's account is a free membership without a password: "My Account" sends a
 * newcomer to its short registration form (title, name, email twice, country, ZIP and a
 * newsletter box the site ticks itself, which is unticked), ending in "Submit". The site's
 * login.js requires every box though none is marked, the title too (Mr., Ms., Mrs., Miss, Dr.,
 * Rev., "Other -- Specify" or "No Title Please"), which the profile doesn't hold.
 */
export default {
  kind: "signup",
  id: "vacations-to-go-signup",
  name: "Vacations To Go",
  startUrl: "https://www.vacationstogo.com/login.cfm?profile=yes",
  allowedDomains: ["vacationstogo.com"],
  async fill(ctx) {
    await ctx.cdp.waitFor("#newUserForm", 20_000);
    // Asked first: a prompt with a value of its own reads as answered to the filler, and the
    // site would refuse the form after the click.
    if (await ctx.cdp.evaluate<boolean>(TITLE_UNCHOSEN)) {
      await ctx.handOff('Choose your title in the "Title" dropdown (or "No Title Please"), then click Continue.');
    }
    // One form, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, maxSteps: 2 });
  },
} satisfies SignupAdapter;
