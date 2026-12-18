import { msg } from "../shared/i18n";
import type { SiteQuestionEntry } from "../shared/types";

/**
 * Site questions known ahead of time, from the site reports' "Questions handed to the user":
 * listed under Profile > Site questions before any run asks them, so the user can answer them all
 * at once. Added to a profile once per `version`; one the user removes stays removed. Bump the
 * version when adding to the list. Codes, bot checks, password rules and questions the profile
 * has a field for aren't site questions.
 */
export const SITE_QUESTIONS_LISTED: { version: number; questions: SiteQuestionEntry[] } = {
  version: 6,
  questions: [
    {
      site: "discover-loan",
      siteName: "Discover Personal Loan",
      question: "What's the loan term? (months)",
      control: "choice",
      options: ["36 months", "48 months", "60 months", "72 months", "84 months"],
      answer: "",
    },
    {
      site: "us-bank-loan",
      siteName: "U.S. Bank Personal Loan",
      question: "Are you a current U.S. Bank client?",
      control: "choice",
      options: ["Yes", "No"],
      answer: "",
    },
    {
      site: "asics-signup",
      siteName: "ASICS",
      question: "Gender",
      control: "choice",
      options: ["Men", "Women", "Prefer Not to Disclose", "Not Specified"],
      answer: "",
      note: msg("Used only where your profile's gender is not set or has no match here (non-binary)."),
    },
    {
      site: "birkenstock-signup",
      siteName: "Birkenstock",
      question: "Salutation",
      control: "choice",
      options: ["Ms.", "Mr.", "Mrs.", "Mx.", "No salutation"],
      answer: "",
      note: msg("Used only where your profile's title is not set, or is Miss or Dr."),
    },
  ],
};
