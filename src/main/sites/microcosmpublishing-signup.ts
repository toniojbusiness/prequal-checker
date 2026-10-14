import { choice, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/**
 * Its customer-type choice is "I'm just getting stuff for myself or as a gift"; its hidden phone box
 * is a trap for bots, never filled.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "customerType", ask: [/\bwholesale_customer\b/, /\bgetting stuff for myself\b/], controls: ["radio"], answer: () => choice(/\bmyself\b/i) },
  { id: "phoneTrap", ask: [/\bphone_number\b/], controls: ["text"], answer: () => leave() },
];

/**
 * Microcosm Publishing (books and zines), on its own site: a username (the profile's), email, one
 * password, the customer type and "I am at least 16 years of age", ticked; "Submit" makes the account.
 */
export default {
  kind: "signup",
  id: "microcosmpublishing-signup",
  name: "Microcosm Publishing",
  startUrl: "https://microcosmpublishing.com/signup?redir=%2F",
  allowedDomains: ["microcosmpublishing.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    const form = 'form[action="/signup"]';
    await ctx.cdp.waitFor(`${form} input#pwd`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
