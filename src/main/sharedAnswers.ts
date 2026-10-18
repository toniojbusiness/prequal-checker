import { type OfferedAnswer, type SiteQuestionEntry, siteQuestionKey } from "../shared/types";

/**
 * A site question that asks for the person's own data rather than a preference: the SSN, the date
 * of birth, a phone number, an address, an ID's or account's number. Another profile's answer to
 * one is never offered: it is that person's, and the profile's own fields hold this one's.
 */
export const PERSONAL_QUESTION = /\b(ssn|social security|tax ?id|tin|itin|ein|birth\w*|dob|born|age|phone\w*|mobile|cell( ?phone)?|telephone|fax|address\w*|street|apt|apartment|suite|city|state|province|zip( ?code)?|postal|post ?code|county|licen[cs]e\w*|passport|id (number|no)|identification|member(ship)? (number|no|id)|account (number|no)|routing|card (number|no)|cvv|pin|password\w*|security (question|answer)|mother'?s maiden|e-?mail\w*)\b/i;

/**
 * The answers another profile on this computer (`others`, in the profile list's order) gave to
 * this profile's unanswered site questions (`mine`), for the editor to offer one tap at a time,
 * never copied by itself: a question the same site asked in the same words, its answer one the
 * site took (not turned down) and, for a list, one of the options this profile was shown. Never one
 * that asks for personal data (PERSONAL_QUESTION). The first profile that has an answer is offered.
 */
export function answersFromOthers(mine: readonly SiteQuestionEntry[], others: ReadonlyArray<{ name: string; siteQuestions: readonly SiteQuestionEntry[] }>): OfferedAnswer[] {
  const offered: OfferedAnswer[] = [];
  for (const entry of mine) {
    if (entry.answer || PERSONAL_QUESTION.test(entry.question)) continue;
    const key = siteQuestionKey(entry);
    for (const other of others) {
      const theirs = other.siteQuestions.find((q) => siteQuestionKey(q) === key && q.answer && !q.rejected);
      if (!theirs) continue;
      if (entry.control === "choice" && entry.options.length && !entry.options.includes(theirs.answer)) continue;
      offered.push({ site: entry.site, question: entry.question, answer: theirs.answer, from: other.name });
      break;
    }
  }
  return offered;
}
