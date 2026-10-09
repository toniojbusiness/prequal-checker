import type { SiteQuestionEntry } from "../shared/types";

/**
 * Site questions known ahead of time, from the site reports' "Questions handed to the user":
 * listed under Profile > Site questions before any run asks them, so the user can answer them all
 * at once. Added to a profile once per `version`; one the user removes stays removed. Bump the
 * version when adding to the list. Codes, bot checks, password rules and questions the profile
 * has a field for aren't site questions.
 */
export const SITE_QUESTIONS_LISTED: { version: number; questions: SiteQuestionEntry[] } = {
  version: 1,
  questions: [
    {
      site: "six-flags-signup",
      siteName: "Six Flags, Cedar Point and Knott's Berry Farm",
      question: "Select Home Park",
      control: "choice",
      options: [],
      answer: "",
      note: "Type the park as the site lists it; once a run has seen the list, pick it from there.",
    },
    {
      site: "asics-signup",
      siteName: "ASICS",
      question: "Gender",
      control: "choice",
      options: ["Men", "Women", "Prefer Not to Disclose", "Not Specified"],
      answer: "",
      note: "Used only where your profile's gender is not set or has no match here (non-binary).",
    },
    {
      site: "birkenstock-signup",
      siteName: "Birkenstock",
      question: "Salutation",
      control: "choice",
      options: ["Ms.", "Mr.", "Mrs.", "Mx.", "No salutation"],
      answer: "",
      note: "Used only where your profile's title is not set, or is Miss or Dr.",
    },
  ],
};
