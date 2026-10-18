import { check, leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional social title and birthdate are left empty, and its required "Customer data privacy" box is ticked. */
const QUESTIONS: SiteQuestion[] = [
  { id: "socialTitle", ask: [/\bsocial title\b/, /\bid_gender\b/], controls: ["radio"], answer: () => leave() },
  { id: "birthDate", ask: [/^birthdate\b/, /\bbirthday\b/], controls: ["text"], answer: () => leave() },
  { id: "termsAgreement", ask: [/^customer data privacy\b/], controls: ["checkbox"], answer: () => check() },
];

/**
 * Aquatic N Exotic (aquarium fish, corals and reptile supplies, Stuart, Florida), on PrestaShop:
 * its create form asks the first and last name, email and a password, with a partners' offers box
 * and a newsletter box (unticked if the site ticks them) and two required boxes, its data privacy
 * and terms boxes, which are ticked; "Register" makes the account.
 */
export default {
  kind: "signup",
  id: "aquatic-n-exotic-signup",
  name: "Aquatic N Exotic",
  startUrl: "https://aquaticnexotic.com/login?create_account=1",
  allowedDomains: ["aquaticnexotic.com"],
  category: "pets",
  async fill(ctx) {
    const form = 'form#customer-form[action*="create_account"]';
    await ctx.cdp.waitFor(`${form} input[name="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, form, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
