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
 * The form's password rule, from its register script: 8 to 16 characters with a digit, a
 * lowercase and an uppercase letter and a character that is no letter, digit or underscore, and no
 * space. The page says only "at least 8 characters with at least one lowercase letter, one
 * uppercase letter, one digit, and one special character": a longer saved password that had all
 * of those was flagged all the same, and "Create Account" stayed greyed out.
 */
const PASSWORD_RULE = /^(?=.*[0-9])(?=.*[a-z])(?=.*[A-Z])(?=.*\W)(?!.* ).{8,16}$/;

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
    const run = withPasswordRule(ctx, PASSWORD_RULE, "Byredo takes only passwords of 8 to 16 characters with a lowercase and an uppercase letter, a digit and a special character, and no space");
    return fillSteps(run, { next: /(?!)/, submit: /^create account$/i, signUp: true, questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
