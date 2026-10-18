import { choice, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional gender, date of birth and "how did you hear" are left empty, and its email choice is "Opt-Out Emails". */
const QUESTIONS: SiteQuestion[] = [
  { id: "gender", ask: [/\bgender\b/], controls: ["radio"], answer: () => leave() },
  { id: "birthDate", ask: [/\bdate of birth\b/, /\bdob\b/], controls: ["text"], answer: () => leave() },
  { id: "howHeard", ask: [/\bhow ?heard\b/], controls: ["select"], answer: () => leave() },
  { id: "emailOptOut", ask: [/\bemailoptout\b/, /\bopt-?(in|out) emails\b/], controls: ["radio"], answer: () => choice(/^opt-?out emails$/i) },
];

/**
 * Switch Skate and Snow (a skate, snowboard and surf shop, Newark, Delaware), on its own store: its
 * new-account page asks the name, email, a password, a phone (no code is texted) and the address,
 * with optional gender, birth date and "how did you hear" (left empty) and an email choice
 * ("Opt-Out Emails"); "Create Account" makes the account.
 */
export default {
  kind: "signup",
  id: "switch-skate-signup",
  name: "Switch Skate and Snow",
  startUrl: "https://www.switchskateandsnow.com/my_account_new_account.cfm",
  allowedDomains: ["switchskateandsnow.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = 'form:has(input[name="Password"])';
    await ctx.cdp.waitFor(`${form} input#password`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
