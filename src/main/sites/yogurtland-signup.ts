import { choice, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const QUESTIONS: SiteQuestion[] = [
  // The required "Favorite Store", one radio per store labelled "City, ST - Store": a store in the
  // profile's city, else the first one in its state. A state with none goes to the user.
  {
    id: "favoriteStore",
    ask: [/\bfavorite store\b/],
    controls: ["radio"],
    answer: (p) => choice(new RegExp(`^${escape(p.city)}, ${p.state} - `, "i"), new RegExp(`, ${p.state} - `, "i")),
  },
  // "Filter stores" only narrows the list above, so it is left.
  { id: "storeFilter", ask: [/\bfavstorefilterselect\b/], controls: ["select"], answer: () => leave() },
];

/**
 * Yogurtland, on its own site. Its Real Rewards register page is one form: email, the password
 * twice, an optional salutation, first and last name, date of birth, state and postal code, and a
 * required favorite store (see QUESTIONS). "Register" creates the account.
 */
export default {
  kind: "signup",
  id: "yogurtland-signup",
  name: "Yogurtland",
  startUrl: "https://www.yogurtland.com/register",
  allowedDomains: ["yogurtland.com"],
  async fill(ctx) {
    const form = "form#rewards-registration";
    await ctx.cdp.waitFor(form, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
