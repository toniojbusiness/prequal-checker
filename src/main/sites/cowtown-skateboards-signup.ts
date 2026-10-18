import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional gender, date of birth and "how did you hear" are left empty; its email choice is made before the form is filled. */
const QUESTIONS: SiteQuestion[] = [
  { id: "gender", ask: [/\bgender\b/], controls: ["radio"], answer: () => leave() },
  { id: "birthDate", ask: [/\bdate of birth\b/, /\bdob\b/], controls: ["text"], answer: () => leave() },
  { id: "howHeard", ask: [/\bhow ?heard\b/], controls: ["select"], answer: () => leave() },
  { id: "emailOptOut", ask: [/\bemailoptout\b/, /\bopt-?(in|out) emails\b/], controls: ["radio"], answer: () => leave() },
];

/**
 * Cowtown Skateboards (a skate shop, Phoenix, Arizona; ships nationwide), on its own store: its
 * new-account page asks the name, email, a password, a phone (no code is texted) and the address,
 * with optional gender, birth date and "how did you hear" (left empty) and an email choice
 * ("Opt-Out Emails"); "Create Account" makes the account.
 */
export default {
  kind: "signup",
  id: "cowtown-skateboards-signup",
  name: "Cowtown Skateboards",
  startUrl: "https://www.cowtownskateboards.com/my_account_new_account.cfm",
  allowedDomains: ["cowtownskateboards.com"],
  category: "retail-sports",
  async fill(ctx) {
    const form = 'form:has(input[name="Password"])';
    await ctx.cdp.waitFor(`${form} input#password`, 30_000);
    // Its styled email choice covers its radios, so "Opt-Out Emails" (the second, value 1) is chosen here.
    await ctx.cdp.evaluate(`document.querySelector('input[name="EmailOptOut"][value="1"]')?.click()`);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
