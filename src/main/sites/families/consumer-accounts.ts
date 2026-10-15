import { choice, uncheck, type SiteQuestion } from "../../adapters/questions";
import { waitForBox } from "../../adapters/kit/signupSteps";
import { fillSteps } from "../../adapters/stepFiller";
import type { Category } from "../../../shared/categories";
import type { SignupAdapter } from "../../adapters/types";

/**
 * A grocer's required store (none of them has one in Nevada): its first one, a preference. Its
 * ticked "Weekly ad alert" box, named only "email subscribe checkbox" (its label points elsewhere),
 * which the global marketing wording doesn't know: unticked.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "storeNumber", ask: [/\bstore\b/], controls: ["select"], answer: () => choice(/^(?!(please )?(select|choose)\b).+/i) },
  { id: "marketingConsent", ask: [/\bemail subscribe\b|\bweekly ad alert\b/], controls: ["checkbox"], answer: () => uncheck() },
];

/**
 * A grocer's online-shopping and digital-coupon account on the shared grocery-website platform
 * (/consumers/retailers/<n>/accounts/new): first and last name, a phone (optional or required by
 * the grocer), a required store, an optional address, the email and the password twice, and a
 * ticked "Weekly ad alert" box. "Save Account" makes the account, with that grocer alone.
 */
export function consumerAccountsSignup(id: string, name: string, host: string, domain: string, retailer: number, category: Category = "retail-food"): SignupAdapter {
  return {
    kind: "signup",
    id,
    name,
    startUrl: `https://${host}/consumers/retailers/${retailer}/accounts/new`,
    allowedDomains: [domain],
    category,
    async fill(ctx) {
      await waitForBox(ctx, /e-?mail/i);
      // One page, so there is never a button to advance with.
      return fillSteps(ctx, { next: /(?!)/, submit: /^save account$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
    },
  };
}
