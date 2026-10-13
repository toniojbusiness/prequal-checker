import { choice, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its required store (the account is for digital coupons): its first one, a preference. */
const QUESTIONS: SiteQuestion[] = [
  { id: "storeNumber", ask: [/\bstore\b/], controls: ["select"], answer: () => choice(/^(?!(select|choose)\b).+/i) },
];

/**
 * County Market's free digital-coupon account: first and last name, email, an optional mobile,
 * password twice and a store, its list boxes left unticked. "Save Account" makes it.
 */
export default {
  kind: "signup",
  id: "countymarket-signup",
  name: "County Market",
  startUrl: "https://www3.mycountymarket.com/consumers/retailers/2411/accounts/new",
  allowedDomains: ["mycountymarket.com"],
  category: "retail-food",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^save account$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
