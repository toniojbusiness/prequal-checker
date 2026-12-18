import { check, choice, stateName, type SiteQuestion } from "../adapters/questions";
import { fillRateCheck } from "../adapters/kit/rateCheck";
import { clickButton } from "../adapters/stepFiller";
import type { PrequalAdapter } from "../adapters/types";

/** U.S. Bank's purposes, as its radios read, for the profile's loan purpose. */
const PURPOSES: Record<string, RegExp> = {
  "debt-consolidation": /^debt consolidation$/i,
  "credit-card-refinancing": /^debt consolidation$/i,
  "home-improvement": /^home improvements?$/i,
  car: /^auto purchase$/i,
};

/** U.S. Bank's sources of income, as its list reads, for the profile's employment status. */
const SOURCES: Record<string, RegExp> = {
  employed: /^employment$/i,
  "self-employed": /^business ownership/i,
  retired: /^retirement \/ pension/i,
};

/**
 * Questions the global ones don't know: "How will you primarily use this loan?" (Auto
 * purchase, Debt consolidation, Home improvements, Other), the profile's purpose where U.S. Bank
 * lists it, else "Other"; and "Source of income" (Employment, Social Security, Retirement /
 * pension / annuity, Business ownership / sole proprietor and 15 more), from the profile's
 * employment status where one fits, else the user's. "Add a co-applicant?" is No: a profile is one
 * person applying alone.
 */
const QUESTIONS: SiteQuestion[] = [
  { id: "loanPurpose", ask: [/how will you (primarily )?use this loan/i], controls: ["radio"], answer: (p) => choice(PURPOSES[p.loanPurpose] ?? /^other$/i) },
  { id: "employmentStatus", ask: [/(^|\| )source of income( \||$)/], controls: ["select"], answer: (p) => (SOURCES[p.employmentStatus] ? choice(SOURCES[p.employmentStatus]!) : null) },
  { id: "coApplicant", ask: [/add a co-?applicant/i], controls: ["radio"], answer: () => choice(/^no$/i) },
  // The housing step's State list has no label: only its name says what it is. Its options are
  // the states' names ("Washington D.C." for DC). Left unpicked when its street lookup offers no
  // suggestion that fills it.
  { id: "state", ask: [/\bprimaryaddress_state\b/], controls: ["select"], answer: (p) => choice(p.state === "DC" ? /^washington d\.?c\.?$/i : new RegExp(`^${stateName(p.state)}$`, "i")) },
  // The "Credit consent" step's box: the global creditReportConsent, ticked only where the profile agrees.
  { id: "creditReportConsent", ask: [/authori[sz]e a soft credit inquiry/i], controls: ["checkbox"], answer: (p) => (p.agreeToTerms === "yes" ? check() : null) },
];

// U.S. Bank's personal loan "Check your rate", on U.S. Bank's own onboarding platform
// (usbank.com/loans-credit-lines/personal-loans-and-lines-of-credit.html: "Check your rate
// before completing a full application to see what you may be eligible to borrow. It won't
// affect your credit score."). Open to non-clients, up to $25,000. Its start address moves on
// within onboarding.usbank.com to the check-your-rate funnel, drawn by script after a
// "Loading" screen: "Checking rates won’t affect your credit score.", with "Log in" for clients
// and "Continue as guest", which the run takes. Then one step a page, each "Save & continue",
// titled "... | Get a personal loan | U.S. Bank": "Are you a current U.S. Bank client?" (a site
// question), loan details, personal info, housing info, employment and income, "Add a
// co-applicant", and "Credit consent" ("To check your rate and term options, U.S. Bank and its
// third-party service provider will perform a soft credit inquiry, which does not affect your
// credit score.", and "I authorize a soft credit inquiry."), whose "Save & continue" sends the
// check, so there it is the final button and never a Next. That page also says "If you submit an
// application, U.S. Bank will request a full credit report, which is considered a hard credit
// inquiry": the rate check is a soft inquiry by U.S. Bank's own words, and a hard one follows only
// an application, so it is a review-only rate check (PrequalAdapter.reviewOnly), filled for the
// user to review and submit and never submitted by the app. Removed in 2026-11, as no YOLO run
// could ever submit it, and back as one.
export default {
  id: "us-bank-loan",
  name: "U.S. Bank Personal Loan",
  startUrl: "https://onboarding.usbank.com/access/usbank-diy-ca2-cyr-ploan",
  allowedDomains: ["usbank.com"],
  softPullPhrases: ["won't affect your credit score", "won’t affect your credit score", "will not affect your credit score"],
  reviewOnly: true,
  async fill(ctx) {
    await clickButton(ctx.cdp, /^continue as guest$/i, 60_000);
    await ctx.cdp.waitUntil(`!!document.querySelector("input, select, [role=combobox]")`, 60_000, "U.S. Bank's check-your-rate form");
    // Its own data-intake service answers each "Save & continue" with a 200 that reads as a
    // failure: the address check's "Address has been modified to match U.S. Postal Service
    // standards. Please confirm.", the step's save its product name. The page then moves on by
    // itself a moment later, showing nothing to confirm, so only its error statuses are answers
    // to wait on; a field it turns down still shows its own message.
    const replies = ctx.replies && (async (at: number) => (await ctx.replies!(at)).filter((r) => r.status >= 400 || !/\/onboarding\/data-intake\//.test(r.url)));
    return fillRateCheck({ ...ctx, replies }, {
      // Not "Continue to verification", which texts a code to the mobile number.
      next: /^(save (&|and) )?continue$|^next$/i,
      nextOnlyAt: /^https:\/\/onboarding\.usbank\.com\/(?!.*\/credit-consent\b)/,
      submit: /^(check|see|get) (my |your )?rates?$|^see (my |your )?offers?$|^save (&|and) continue$/i,
      submitOnlyIfText: /\bauthori[sz]e a soft credit inquiry\b/i,
      questions: QUESTIONS,
      maxSteps: 8,
    });
  },
} satisfies PrequalAdapter;
