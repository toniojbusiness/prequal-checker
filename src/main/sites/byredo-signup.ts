import { choice, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its phone prefix list offers the US prefix only, after its placeholder. */
const QUESTIONS: SiteQuestion[] = [
  { id: "phonePrefix", ask: [/\bselect phone prefix\b/], controls: ["select"], answer: () => choice(/^(?!select\b).+/i) },
];

/**
 * Byredo's free account (US store, Puig group): email, name prefix, first and last name, mobile
 * with its prefix and password twice, its date of birth left as it is and its two required terms
 * boxes ticked. "Create Account" makes it.
 */
export default {
  kind: "signup",
  id: "byredo-signup",
  name: "Byredo",
  startUrl: "https://www.byredo.com/us_en/register",
  allowedDomains: ["byredo.com"],
  category: "retail-beauty",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
