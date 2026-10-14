import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional company and fax are left empty. */
const QUESTIONS: SiteQuestion[] = [{ id: "companyFax", ask: [/^(company|fax)\b/, /\b(company|fax)\b/], controls: ["text"], answer: () => leave() }];

/**
 * Purple Martin Place (purple martin houses and bird supplies), on osCommerce: name, email, the
 * address, phone, a newsletter box the site ticks, unticked, and the password twice; "Continue"
 * makes the account.
 */
export default {
  kind: "signup",
  id: "purplemartinplace-signup",
  name: "Purple Martin Place",
  startUrl: "https://purplemartinplace.com/create_account.php",
  allowedDomains: ["purplemartinplace.com"],
  category: "pets",
  async fill(ctx) {
    const form = 'form[name="create_account"]';
    await ctx.cdp.waitFor(`${form} input[name="confirmation"]`, 30_000);
    // One page: its "Continue" makes the account.
    return fillSteps(ctx, { next: /(?!)/, submit: /^continue$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
