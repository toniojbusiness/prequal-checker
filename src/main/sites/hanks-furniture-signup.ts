import { leave, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its optional gender and date of birth: left as they are. */
const QUESTIONS: SiteQuestion[] = [
  { id: "gender", ask: [/\bgender\b/i], controls: ["radio"], answer: () => leave() },
  { id: "dateOfBirth", ask: [/\bdate of birth\b/i, /^(day|month|year)$/i], controls: ["select"], answer: () => leave() },
];

/**
 * Hank's Fine Furniture (furniture stores, Florida and the Gulf Coast), on its own site: its
 * register page asks the first and last name, the email and the password twice, beside optional
 * gender and date-of-birth boxes; "Register" creates the account.
 */
export default {
  kind: "signup",
  id: "hanks-furniture-signup",
  name: "Hank's Fine Furniture",
  startUrl: "https://www.hanksfurniture.com/register?returnUrl=%2F",
  allowedDomains: ["hanksfurniture.com"],
  category: "retail-home",
  async fill(ctx) {
    await ctx.cdp.waitFor('input[name="ConfirmPassword"]', 30_000);
    // One page, so there is never a button to advance with.
    return fillSteps(ctx, { next: /(?!)/, submit: /^register$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
