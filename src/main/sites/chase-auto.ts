import { check, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

/**
 * The one box above Submit: "I understand that Chase will run a “soft inquiry” on my credit
 * report, which won’t impact my credit score, and send me an email with my offer details." Ticked
 * only where the profile agrees to terms, as the global credit report consent is.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "creditReportConsent", ask: [/chase will run a .soft inquiry. on my credit report/i], controls: ["checkbox"], answer: (p) => (p.agreeToTerms === "yes" ? check() : null) },
];

/**
 * Chase Auto's prequalification for buying or refinancing a car ("Prequalify" on
 * chase.com/personal/auto, which opens secure.chase.com/web/auth/shared#/auto/prequalify:
 * "Prequalify to buy or refi. No impact to your credit score"). One page, titled "Prequalification
 * Form | Chase Auto": name, home address, yearly income, SSN and email, and the soft-inquiry box,
 * ending at Submit. Its FAQ says "Prequalification isn't an application or a guaranteed offer" and
 * that a prequalification's review of the credit report is a soft inquiry. The answer is also
 * emailed. No phone number is asked and nothing is texted. A different product from Chase's card
 * prequalification (chase.ts).
 */
export default {
  id: "chase-auto",
  name: "Chase Auto",
  startUrl: "https://secure.chase.com/web/auth/shared#/auto/prequalify",
  allowedDomains: ["chase.com"],
  softPullPhrases: ["no impact to your credit score"],
  fill: (ctx) =>
    fillSteps(ctx, {
      // One page, so there is never a button to advance with.
      next: /(?!)/,
      submit: /^submit$/i,
      questions: QUESTIONS,
      maxSteps: 2,
    }),
} satisfies PrequalAdapter;
