import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its marketing-communications Yes or No is answered No. */
const QUESTIONS: SiteQuestion[] = [{ id: "marketingChoice", ask: [/\bmarketing\b/], controls: ["radio"], answer: () => choice(/^no\b/i) }];

/**
 * Soho Home (furniture and interiors; Soho House's), on its own US store: first and last name, a
 * telephone (country United States), email, the password twice and a marketing Yes or No;
 * "Register" makes the account (no Soho House membership is needed).
 */
export default {
  kind: "signup",
  id: "sohohome-signup",
  name: "Soho Home",
  startUrl: "https://www.sohohome.com/account/register",
  allowedDomains: ["sohohome.com"],
  category: "retail-home",
  async fill(ctx) {
    const form = 'form:has(input[type="password"])';
    await ctx.cdp.waitFor(`${form} input[type="password"]`, 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, form, maxSteps: 2 });
  },
} satisfies SignupAdapter;
