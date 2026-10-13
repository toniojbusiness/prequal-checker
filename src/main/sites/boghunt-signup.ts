import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional birthday, gender and game-species interest boxes are left as the site has them. */
const QUESTIONS: SiteQuestion[] = [
  { id: "birthday", ask: [/\bdwfrm_profile_customer_date\b/, /^birthday\b/], controls: ["text"], answer: () => leave() },
  { id: "gender", ask: [/\bgender\b/], controls: ["radio"], answer: () => leave() },
  { id: "gameInterests", ask: [/\bcustomerpreference\b/, /\bselectall\b/], controls: ["checkbox"], answer: () => leave() },
];

/**
 * BOG (hunting tripods, blinds and gear), on Salesforce Commerce Cloud: first and last name, an
 * optional birthday, gender and game-species interests (left as they are), the email twice, the
 * password twice and "Please add me to the BOG email list", unticked if the site ticks it; "Create
 * account" makes the account.
 */
export default {
  kind: "signup",
  id: "boghunt-signup",
  name: "BOG",
  startUrl: "https://www.boghunt.com/create-account/",
  allowedDomains: ["boghunt.com"],
  platform: "sfcc",
  category: "retail-sports",
  async fill(ctx) {
    const form = 'form[action*="Account-RegistrationForm"]';
    await ctx.cdp.waitFor(`${form} input#dwfrm_profile_customer_emailconfirm`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
