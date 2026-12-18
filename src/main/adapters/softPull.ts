import { msg } from "../../shared/i18n";
import { PREQUAL_RESULTS, type PrequalOutcome, type PrequalResult } from "../../shared/types";

// What a YOLO run reads on a prequalification's final step before it submits it, and on the page
// the site shows next. Submitting is fine as long as it makes no hard inquiry, so only a page that
// says so itself is submitted (submitDecision).

/**
 * Wording that says checking is a soft pull: it won't affect the credit score ("Checking won't
 * affect your credit score", "with no impact to your credit score", "Your credit score has not
 * been impacted"), it is a soft pull or soft inquiry, it is a prequalification or preapproval check
 * ("See if I prequalify", "Check for Pre-Approval", "See if I’m pre-approved"), or it needs no
 * credit check. Read a sentence at a time.
 */
const SOFT_PULL: readonly RegExp[] = [
  // A few words at most between the "not" and the verb, and no "may" or "could" among them:
  // "Not all applicants qualify, and checking may affect your credit" says the opposite.
  /\b(won['’]t|will not|wouldn['’]t|would not|doesn['’]t|does not|didn['’]t|did not|isn['’]t|is not|no|not|without|zero)\b(\W+(?!(may|might|could|can|will|would)\b)\w+){0,3}?\W+(impact|impacts|impacting|affect|affects|affecting|effect|harm|harms|hurt|hurts|hurting|hit|ding|lower|lowers|damage)\b(\W+\w+){0,5}?\W+credit\b/i,
  /\bcredit( score| scores| rating| report)?( has| have| will| would| is| was)?( not|n['’]t| never) (be |been )?(impacted|affected|harmed|hurt|lowered)\b/i,
  /\bno (negative )?credit( score)? (impact|effect|harm)\b/i,
  /\bsoft[- ](credit[- ])?(pulls?|inquir(y|ies)|checks?)\b/i,
  /\b(check|see|find out) (if|whether) (you|i)( pre-?qualify| are pre-?(approved|qualified)| am pre-?(approved|qualified)|['’]re pre-?(approved|qualified)|['’]m pre-?(approved|qualified))\b/i,
  /\bcheck for pre-?(approval|qualification)\b|\bpre-?(qualification|approval) (check|request)\b|\b(this|it) is (only |just )?an? pre-?(qualification|approval)\b/i,
  /\bno credit check\b|\bwithout (a |any )?credit check\b|\b(doesn['’]t|does not|won['’]t|will not)( \w+)? (require|need|involve|include|run|do|perform) (a |any )?credit check\b|\bno credit (check |inquiry )?(is )?(needed|required)\b/i,
];

/**
 * Wording that mentions a hard inquiry or hard pull, which keeps a page from being submitted,
 * whatever it says beside it. Also where "hard" is quoted or bracketed (Upstart's "a (hard) credit
 * inquiry", a “hard” pull), and a "hard credit posting" (Prosper's card).
 */
export const HARD_INQUIRY = /\bhard["”’')\]]*[- ](credit[- ])?(pulls?|inquir(y|ies)|checks?|postings?)\b/i;

/** Whether a YOLO run submits a prequalification's final step: with the wording that let it, or why not. */
export type SubmitDecision = { submit: true; wording: string } | { submit: false; wording: string; why: string };

/** A page's text as sentences and lines, for quoting the one that says something. */
export function sentences(text: string): string[] {
  return text.split(/\n+|(?<=[.!?])\s+/).map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
}

/** A sentence short enough to quote in a summary: the site's own words, cut at a word past 160 characters. */
export function quote(sentence: string): string {
  return sentence.length <= 160 ? sentence : `${sentence.slice(0, 160).replace(/\s+\S*$/, "")}...`;
}

/**
 * Whether the prequalification page `text` (its final step, as filled) may be submitted: only
 * where it states the check is a soft pull (SOFT_PULL, or one of the site's own `phrases`, as
 * PrequalAdapter.softPullPhrases declares them, matched in any case) and mentions no hard inquiry
 * or hard pull anywhere.
 */
export function submitDecision(text: string, phrases: readonly string[] = []): SubmitDecision {
  const lines = sentences(text);
  const hard = lines.find((s) => HARD_INQUIRY.test(s));
  if (hard) return { submit: false, wording: quote(hard), why: msg("it mentions a hard inquiry") };
  const soft = softSentence(lines, phrases);
  if (soft) return { submit: true, wording: quote(soft) };
  return { submit: false, wording: "", why: msg("it doesn't say checking won't affect your credit score") };
}

/** The first of `lines` that says the check is a soft pull: one of the site's own `phrases`, or the shared wording. */
function softSentence(lines: readonly string[], phrases: readonly string[]): string | undefined {
  const own = phrases.map((p) => p.toLowerCase()).filter(Boolean);
  return lines.find((s) => own.some((p) => s.toLowerCase().includes(p)) || SOFT_PULL.some((re) => re.test(s)));
}

/**
 * The page's own sentence that says the check is a soft pull (as submitDecision finds it), quoted
 * for a message, or "" where it shows none: what a review-only rate check's user is shown beside
 * the form filled for them (PrequalAdapter.reviewOnly). It decides nothing: such a check is never
 * submitted by the app, whatever its page says.
 */
export function softPullSaid(text: string, phrases: readonly string[] = []): string {
  const soft = softSentence(sentences(text), phrases);
  return soft ? quote(soft) : "";
}

/** Wording on the page a submitted prequalification leads to, by what it means; the first that matches wins. */
const RESULTS: ReadonlyArray<[Exclude<PrequalResult, "no-decision">, RegExp]> = [
  ["declined", /\bunfortunately\b|\bwe(['’]re| are) (sorry|unable)\b|\b(unable|not able) to (approve|offer|pre-?approve|pre-?qualify|find)\b|\b(can['’]t|cannot|couldn['’]t|could not) (match|find) you (with )?(an|any) (\w+ )?offers?\b|\b(don['’]t|do not) have (an|any) (\w+ )?offers?\b|\bno (\w+ )?offers? (available|for you|at this time)\b|\b(aren['’]t|are not|weren['’]t|were not) (pre-?)?(approved|qualified)\b|\b(didn['’]t|did not) (pre-?)?qualify\b|\bdeclined\b/i],
  ["approved", /\bcongratulations\b|\byou(['’]re| are|['’]ve been| have been) (pre-?)?(approved|qualified)\b|\byou (pre-?)?qualified\b/i],
  ["offers", /\b(your|here are your|we found|you have|see your) (\w+ ){0,2}offers?\b|\b(choose|select) (a|an|your) (card|offer|loan)\b|\byour (rate|rates|offer|offers) (is|are)\b|\bprequalified offers?\b/i],
];

/**
 * How a submitted prequalification came out, from the page the site shows next (`text`), with the
 * site's sentence that says so. Offers count only off a form: a page that still shows a form step
 * (`formStep`), as OneMain's full-SSN step after its prequalification does, has no decision yet
 * unless it says approved or declined.
 */
export function prequalResult(text: string, formStep: boolean): PrequalOutcome {
  const lines = sentences(text);
  for (const [result, re] of RESULTS) {
    if (result === "offers" && formStep) continue;
    const said = lines.find((s) => re.test(s));
    if (said) return { result, said: quote(said) };
  }
  return { result: "no-decision", said: "" };
}

/** Quoted words as a sentence's end: `"Checking won't affect your credit score."` keeps its own period, `"See if I prequalify".` gets one. */
function sentenceOf(words: string): string {
  return /[.!?]$/.test(words) ? `"${words}"` : `"${words}".`;
}

/** A YOLO run's summary of a prequalification it submitted, quoting the page's soft-pull wording and the site's answer. */
export function submittedMessage(wording: string, { result, said }: PrequalOutcome): string {
  const answer = said ? msg("{@result}: {said}", { result: PREQUAL_RESULTS[result], said: sentenceOf(said) }) : result === "no-decision" ? msg("No decision yet: the site shows another step or nothing it decided.") : msg("{@result}.", { result: PREQUAL_RESULTS[result] });
  return msg("Submitted, as its page says {wording} {@answer}", { wording: sentenceOf(wording), answer });
}

/** The same for a prequalification it left unsubmitted (SubmitDecision): under Needs you, to review. */
export function reviewMessage(decision: Extract<SubmitDecision, { submit: false }>): string {
  return decision.wording
    ? msg("Filled up to its final step but not submitted, as {@why}: {wording} Review before submitting: run it again to see it in the panel.", { why: decision.why, wording: sentenceOf(decision.wording) })
    : msg("Filled up to its final step but not submitted, as {@why}. Review before submitting: run it again to see it in the panel.", { why: decision.why });
}

/**
 * A review-only rate check filled for the user to submit (PrequalAdapter.reviewOnly), which the app
 * never submits: in front of them in the panel, or (`parked`) under Needs you once a YOLO run's
 * panel has moved on. `said` is the lender's own soft-inquiry sentence on the step the run stopped
 * on (softPullSaid), quoted where the page shows one.
 */
export function rateCheckMessage(said: string, parked: boolean): string {
  if (parked) {
    return said
      ? msg("Prequalification filled, ready for you to submit. Its page says {wording} Run it again to review it in the panel and submit it yourself.", { wording: sentenceOf(said) })
      : msg("Prequalification filled, ready for you to submit. Run it again to review it in the panel and submit it yourself.");
  }
  return said
    ? msg("Prequalification filled, ready for you to submit. Its page says {wording} Review it in the panel and submit it yourself: OneProfile never submits this one.", { wording: sentenceOf(said) })
    : msg("Prequalification filled, ready for you to submit. Review it in the panel and submit it yourself: OneProfile never submits this one.");
}
