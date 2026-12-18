import { fillRateCheck } from "../adapters/kit/rateCheck";
import { choice, leave, QUESTIONS as GLOBAL, type SiteQuestion } from "../adapters/questions";
import type { AdapterContext, PrequalAdapter } from "../adapters/types";

/** A global question's own answer, for a box only this site's wording names. */
const globalAnswer = (id: string): SiteQuestion["answer"] => GLOBAL.find((q) => q.id === id)!.answer;

/** The site question the loan's term is asked as, and listed as ahead of time (SITE_QUESTIONS_LISTED). */
const TERM = /\bloan term\b/i;

/**
 * Marks the term radio (named loanTerm) for `months`, where the term shows with none picked, for
 * clicking. Says whether it found it.
 */
const markTerm = (months: string) => `(() => {
  const radios = [...document.querySelectorAll('input[type="radio"]')].filter(r => /loanterm/i.test(r.name + " " + r.id));
  if (!radios.length || radios.some(r => r.checked)) return false;
  const said = r => ((r.labels && r.labels[0] ? r.labels[0].innerText : "") || "").trim();
  const radio = radios.find(r => r.value === ${JSON.stringify(months)} || new RegExp("^" + ${JSON.stringify(months)} + "(?!\\\\d)").test(said(r)));
  if (!radio) return false;
  ((radio.labels && radio.labels[0]) || radio).setAttribute("data-pq-term", "");
  return true;
})()`;

/**
 * "How much do you need?" and "What's the purpose?" are the loan's amount and purpose, answered as
 * the global questions answer them. "What's the loan term? (months)", 36 to 84, is the user's
 * choice and no profile field: a site question. The form draws its term radios anew once the
 * amount is typed, and a pick made after that didn't take, so the term is picked first, here
 * (pickTerm), from the user's saved answer by its number of months, and the filler leaves it alone.
 */
export const QUESTIONS: SiteQuestion[] = [
  { id: "loanAmount", ask: [/\bhow much do you need\b/i], controls: ["text"], answer: globalAnswer("loanAmount") },
  { id: "loanPurpose", ask: [/\bwhat['’]s the purpose\b/i], controls: ["text", "select", "radio"], answer: globalAnswer("loanPurpose") },
  { id: "loanTerm", ask: [TERM], controls: ["radio", "select"], answer: () => leave() },
  // The second step's optional boxes "Additional Household Income" and "Non-taxable Income" are
  // other income, never the profile's own annual income, and "Work E-mail Address" isn't the
  // profile's email: left empty.
  { id: "otherIncome", ask: [/\badditional household income\b/i, /\bnon-?taxable income\b/i], controls: ["text"], answer: () => leave() },
  { id: "workEmail", ask: [/\bwork e-?mail\b/i], controls: ["text"], answer: () => leave() },
  // "Citizenship", a list: a U.S. citizen's where the profile says so, else the user's.
  { id: "usCitizen", ask: [/^citizenship\b/i], controls: ["select", "radio"], answer: (p) => (p.usCitizen === "yes" ? choice(/^(u\.?s\.?a?\.?|united states)( citizen)?$/i, /\b(u\.?s\.?|united states) citizen\b/i) : null) },
];

/** Picks the loan's term from the user's answer under Profile > Site questions, once, while none is picked; without one, the user picks. */
async function pickTerm({ cdp, log, handOff, siteQuestions }: AdapterContext): Promise<void> {
  const months = (siteQuestions ?? []).find((q) => TERM.test(q.question))?.answer.match(/\d+/)?.[0];
  if (months && (await cdp.evaluate<boolean>(markTerm(months)))) {
    await cdp.click("[data-pq-term]");
    log("What's the loan term? (months): filled from your answer under Profile > Site questions");
  } else if (await cdp.evaluate<boolean>(TERM_OPEN)) {
    await handOff(`Pick the loan term in the panel, then click Continue in the sidebar. Answer "What's the loan term? (months)" once under Profile > Site questions and later runs fill it in.`);
  }
}

/** Whether the term shows with none picked. */
const TERM_OPEN = `(radios => radios.length > 0 && radios.every(r => !r.checked))([...document.querySelectorAll('input[type="radio"]')].filter(r => /loanterm/i.test(r.name + " " + r.id)))`;

/**
 * The tooltip beside "This won't impact your credit score", on each step: "After you check your
 * rate, if you move forward with an application for a new Discover personal loan, you will need to
 * consent to a hard credit inquiry that will appear on your credit report."
 */
const TOOLTIP = /^After you check your rate, if you move forward with an application for a new Discover personal loan, you will need to consent to a hard credit inquiry that will appear on your credit report\.$/;

/**
 * Discover's personal loan rate check ("Check Your Rate" on discover.com/personal-loans: "Check
 * the rates you qualify for with no impact to your credit score", which opens
 * personalloans.discover.com/web/application/dplprequal: "No commitment - see your rate and
 * monthly payment with no impact to your credit score"). Three steps, "Personal Info",
 * "Employment Info" and "Get Qualified": the first asks the amount, purpose and term, name, home
 * address, phone and email, then Continue; the second the employment, occupation (a list of
 * Discover's own, the user's to pick where none fits), income, housing payment, SSN, date of birth
 * and citizenship, where a run stops, as it asks the SSN. The check is a soft inquiry by
 * Discover's own words, and its tooltip says a hard credit inquiry follows if the application goes
 * on, so it is a review-only rate check: filled for the user to submit.
 */
export default {
  id: "discover-loan",
  name: "Discover Personal Loan",
  startUrl: "https://personalloans.discover.com/web/application/dplprequal/ac1",
  allowedDomains: ["discover.com"],
  softPullPhrases: ["no impact to your credit score", "won't impact your credit score", "won’t impact your credit score"],
  reviewOnly: true,
  fill: (ctx) =>
    fillRateCheck(ctx, {
      next: /^continue$/i,
      submit: /^(check|see|view) (my|your) rate$/i,
      standingNotice: TOOLTIP,
      questions: QUESTIONS,
      maxSteps: 10,
      beforePage: (page) => pickTerm(page),
    }),
} satisfies PrequalAdapter;
