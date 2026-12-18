import { choice, type SiteQuestion } from "../adapters/questions";
import { withPasswordRule } from "../adapters/kit/password";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

/** Its phone prefix list offers the US prefix only, after its placeholder. */
const QUESTIONS: SiteQuestion[] = [
  { id: "phonePrefix", ask: [/\bselect phone prefix\b/], controls: ["select"], answer: () => choice(/^(?!select\b).+/i) },
];

/**
 * The form's password rule, in its own words under both boxes: "at least 8 characters with at
 * least one lowercase letter, one uppercase letter, one digit, and one special character".
 */
const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;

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
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Byredo takes only passwords of 8 or more characters with a lowercase and an uppercase letter, a digit and a special character");
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
