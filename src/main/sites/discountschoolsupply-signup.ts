import { clickButtonIfShown } from "../adapters/kit/popups";
import { choice, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** "I typically purchase for": Myself. */
const QUESTIONS: SiteQuestion[] = [{ id: "purchaseFor", ask: [/\btypically purchase for\b/], controls: ["radio", "select"], answer: () => choice(/^myself$/i) }];

/**
 * Discount School Supply, on SAP Commerce: its register page (name, email, password, purchasing
 * for Myself); "Create Account" creates the account. Its email offer pop-up is answered "no,
 * thanks", and its GSA and offers boxes are left unticked.
 */
export default {
  kind: "signup",
  id: "discountschoolsupply-signup",
  name: "Discount School Supply",
  startUrl: "https://www.discountschoolsupply.com/register",
  allowedDomains: ["discountschoolsupply.com"],
  category: "retail-hobbies",
  async fill(ctx) {
    await clickButtonIfShown(ctx.cdp, /^no,? thanks$/i, 8000);
    await ctx.cdp.waitFor('input[type="password"]', 30_000);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, form: 'form:has(input[type="password"])', questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
