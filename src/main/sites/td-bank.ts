import { check, type SiteQuestion } from "../adapters/questions";
import { fillSteps } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

/**
 * The one box above the button, labelled with the whole disclosure ('By selecting "Check for
 * offers," you agree to and understand the following ... authorizing TD Bank to obtain information
 * from your personal credit report ... This is not an application for credit'): the button stays
 * greyed out until it is ticked. Ticked only where the profile agrees to terms, as the global
 * credit report consent is.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "creditReportConsent", ask: [/^by selecting .check for offers/i], controls: ["checkbox"], answer: (p) => (p.agreeToTerms === "yes" ? check() : null) },
];

/**
 * TD Bank's credit card prequalification, which td.com links as "Check if I'm prequalified for
 * credit cards" (createpersonalprofile.td.com/prequal) and frames on its "Prequalify now" page
 * (td.com/us/en/personal-banking/prequal-form: "Check if you're eligible for one of our credit
 * card offers"). One page: name, date of birth, SSN, home address, and the disclosure's box,
 * ending at "Check for offers". The disclosure calls it a prequalification request, an inquiry
 * under the Fair Credit Reporting Act to see which offers one could qualify for, and says "This
 * is not an application for credit": a credit decision takes a separate application. Nothing is
 * texted or emailed on the way.
 */
export default {
  id: "td-bank",
  name: "TD Bank",
  startUrl: "https://createpersonalprofile.td.com/prequal",
  allowedDomains: ["td.com"],
  softPullPhrases: ["this is not an application for credit"],
  fill: (ctx) =>
    fillSteps(ctx, {
      // One page, so there is never a button to advance with.
      next: /(?!)/,
      submit: /^check for offers$/i,
      questions: QUESTIONS,
      maxSteps: 2,
    }),
} satisfies PrequalAdapter;
