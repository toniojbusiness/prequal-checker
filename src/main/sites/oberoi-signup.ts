import { choice, QUESTIONS as GLOBAL_QUESTIONS, type SiteQuestion } from "../adapters/questions";
import { waitForBox } from "../adapters/kit/signupSteps";
import { fillSteps } from "../adapters/stepFiller";
import type { SignupAdapter } from "../adapters/types";

const globalQuestion = (id: string) => GLOBAL_QUESTIONS.find((q) => q.id === id)!;

/** Its salutation and country-code lists have no label, only their names (ddlSalutation, ddlCountryCode). */
const QUESTIONS: SiteQuestion[] = [
  { ...globalQuestion("namePrefix"), ask: [/\bddlsalutation\b/], controls: ["select"] },
  { id: "phoneCountryCode", ask: [/\bddlcountrycode\b/], controls: ["select"], answer: () => choice(/^united states of america \+1$/i) },
];

/**
 * Oberoi One, The Oberoi Group's free guest recognition programme: its log-in page holds the join
 * form, with salutation, first and last name, mobile with its country code, email and password
 * twice, an acknowledgement and a terms box. "Submit" makes the membership.
 */
export default {
  kind: "signup",
  id: "oberoi-signup",
  name: "Oberoi One",
  startUrl: "https://www.oberoihotels.com/oberoi-one/login/",
  allowedDomains: ["oberoihotels.com"],
  category: "travel",
  async fill(ctx) {
    await waitForBox(ctx, /e-?mail/i);
    return fillSteps(ctx, { next: /(?!)/, submit: /^submit$/i, signUp: true, form: 'form:has(input[type="password"] ~ input[type="password"]), form:has(input[name*="confirm" i])', questions: QUESTIONS, maxSteps: 2 });
  },
} satisfies SignupAdapter;
