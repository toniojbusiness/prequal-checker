import { fillRateCheck } from "../adapters/kit/rateCheck";
import { QUESTIONS as GLOBAL, type SiteQuestion } from "../adapters/questions";
import type { PrequalAdapter } from "../adapters/types";

/**
 * Step 2's box "Provide Legal Certification and Consent to Pull Credit", which its button needs:
 * the global credit report consent, ticked only where the profile agrees.
 */
const QUESTIONS: SiteQuestion[] = [{ id: "creditReportConsent", ask: [/\bconsent to pull credit\b/], controls: ["checkbox"], answer: GLOBAL.find((q) => q.id === "creditReportConsent")!.answer }];

// DriveTime's own financing terms ("Your terms with no hit to your credit! Unlock your
// personalized down payment and monthly payment in two clicks."), linked as "Get Your Personalized
// Terms" from drivetime.com: no car is chosen first. Step 1 asks the name, phone number and ZIP
// code, with optional boxes agreeing to DriveTime's calls and texts and to its promotions (left as
// they are), then "Accept and Continue". Step 2 asks the home address (a lookup), email, gross
// monthly income, "Cash Down" (the user's to say), date of birth and Social Security number, and
// the consent to pull credit, ending at "Accept and See Terms", which the run stops on. The
// header's "Get Your Terms" only opens this page. Step 2's consent says "Website inquiry is a soft
// pull. To finalize financing, a hard pull is required, which may impact my credit score": the
// check is a soft inquiry by DriveTime's own words, and a hard one follows only the financing, so
// it is a review-only rate check (PrequalAdapter.reviewOnly), filled for the user to review and
// submit and never submitted by the app.
export default {
  id: "drivetime",
  name: "DriveTime Auto Financing",
  startUrl: "https://www.drivetime.com/auto-financing",
  allowedDomains: ["drivetime.com"],
  softPullPhrases: ["no hit to your credit", "no credit hit", "website inquiry is a soft pull"],
  reviewOnly: true,
  fill: (ctx) =>
    fillRateCheck(ctx, {
      next: /^accept and continue$/i,
      submit: /^accept and see terms$/i,
      questions: QUESTIONS,
      maxSteps: 4,
    }),
} satisfies PrequalAdapter;
