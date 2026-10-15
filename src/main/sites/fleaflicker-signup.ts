import { text, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** "Display Name" ("To identify you to other Fleaflicker users"): the profile's username. */
const QUESTIONS: SiteQuestion[] = [{ id: "username", ask: [/^display name\b/], controls: ["text"], answer: (p) => (p.username ? text(p.username) : null) }];

/**
 * Fleaflicker (free fantasy football, baseball, basketball and hockey leagues), on its own site:
 * /nfl/signup asks the email, the password twice and a display name (see QUESTIONS), with "Keep me signed in"
 * left as it is; "Start Playing!" creates the account and agrees to the terms by the click itself
 * ("By clicking the button, you agree to our Terms of Service").
 */
export default {
  kind: "signup",
  id: "fleaflicker-signup",
  name: "Fleaflicker",
  startUrl: "https://www.fleaflicker.com/nfl/signup",
  allowedDomains: ["fleaflicker.com"],
  category: "entertainment",
  async fill(ctx) {
    const form = 'form[action="/nfl/signup"]';
    await ctx.cdp.waitFor(`${form} input[name="passwordAgain"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^start playing!?$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
