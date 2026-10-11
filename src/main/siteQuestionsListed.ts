import type { SiteQuestionEntry } from "../shared/types";

/**
 * Site questions known ahead of time, from the site reports' "Questions handed to the user":
 * listed under Profile > Site questions before any run asks them, so the user can answer them all
 * at once. Added to a profile once per `version`; one the user removes stays removed. Bump the
 * version when adding to the list. Codes, bot checks, password rules and questions the profile
 * has a field for aren't site questions.
 */
export const SITE_QUESTIONS_LISTED: { version: number; questions: SiteQuestionEntry[] } = {
  version: 2,
  questions: [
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
    {
      site: "replay-signup",
      siteName: "Replay Jeans",
      question: "Purchase preferences Male Female Not Specified",
      control: "choice",
      options: ["Male", "Female", "Not Specified"],
      answer: "Not Specified",
      note: "Which collection you shop, not your gender. Answered with no preference, by the standing rule for product interests.",
    },
  ],
};
