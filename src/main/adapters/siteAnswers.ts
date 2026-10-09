import { answerKey, siteQuestionKey, type SiteAnswerInput, type SiteQuestionEntry } from "../../shared/types";
import { choice, text, type Answer, type Control } from "./questions";

/**
 * What a run saw of a required question the profile couldn't answer, or of a saved site answer
 * the site turned down, for the site questions (SiteQuestionEntry). Site wording only: never a
 * profile value.
 */
export interface AskedQuestion {
  question: string;
  control: SiteQuestionEntry["control"];
  options: string[];
  /** What the site said about the saved answer it turned down. */
  rejected?: string;
}

/** A field's kind of answer: typed, or picked among options. Checkboxes are never site questions. */
export function answerControl(control: Control): SiteQuestionEntry["control"] | null {
  return control === "text" ? "text" : control === "select" || control === "radio" ? "choice" : null;
}

/** Words that change nothing about what is asked: "Select your home park" asks for a home park. */
const FILLER = new Set(["a", "an", "the", "your", "my", "of", "for", "to", "in", "is", "are", "do", "you", "what", "which", "please", "select", "choose", "pick", "enter", "provide", "tell", "us", "would", "like"]);

function words(question: string): Set<string> {
  return new Set(answerKey(question).split(" ").filter((w) => w && !FILLER.has(w)).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w)));
}

/**
 * Whether two wordings ask the same question, tolerant of small changes a site makes: the same
 * once normalised ("Home Park*" and "home park"), or sharing nearly all their meaningful words
 * ("Select Home Park" and "Your home park", "Membership type" and "Type of membership"). Not
 * "Home park" and "Preferred park", nor "Security question" and "Security answer".
 */
export function sameQuestion(a: string, b: string): boolean {
  if (answerKey(a) === answerKey(b)) return true;
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return false;
  const shared = [...x].filter((w) => y.has(w)).length;
  return (2 * shared) / (x.size + y.size) >= 0.75;
}

/** The entry for a question, among one site's: by its kind of answer and its wording, the exact wording first. */
export function findSiteQuestion(entries: readonly SiteQuestionEntry[], question: string, control: SiteQuestionEntry["control"]): SiteQuestionEntry | undefined {
  const same = entries.filter((e) => e.control === control);
  return same.find((e) => answerKey(e.question) === answerKey(question)) ?? same.find((e) => sameQuestion(e.question, question));
}

/** A saved answer as the filler gives it: typed, or the option whose text is the answer's, however spaced or cased. */
export function answerOf(entry: SiteQuestionEntry): Answer | null {
  if (!entry.answer) return null;
  if (entry.control === "text") return text(entry.answer);
  const want = answerKey(entry.answer);
  return choice({ test: (option) => answerKey(option) === want });
}

/**
 * Adds what a run asked to the site questions: one entry per site and question. A question asked
 * again keeps its answer, unless the site turned it down, and takes the latest wording and options.
 */
export function addAsked(entries: readonly SiteQuestionEntry[], site: string, siteName: string, asked: readonly AskedQuestion[], at?: string): SiteQuestionEntry[] {
  const list = entries.map((e) => ({ ...e }));
  for (const q of asked) {
    const entry = findSiteQuestion(list.filter((e) => e.site === site), q.question, q.control);
    if (!entry) {
      list.push({ site, siteName, question: q.question, control: q.control, options: [...q.options], answer: "", ...(q.rejected ? { rejected: q.rejected } : {}), ...(at ? { at } : {}) });
      continue;
    }
    Object.assign(entry, { siteName, question: q.question, ...(q.options.length ? { options: [...q.options] } : {}), ...(at ? { at } : {}) });
    if (q.rejected) Object.assign(entry, { answer: "", rejected: q.rejected });
  }
  return list;
}

/** Applies the editor's answers and removals. A new answer clears what the site said about the last one. */
export function applySiteAnswers(entries: readonly SiteQuestionEntry[], inputs: readonly SiteAnswerInput[]): SiteQuestionEntry[] {
  const byKey = new Map(inputs.map((i) => [siteQuestionKey(i), i]));
  return entries.flatMap((entry) => {
    const input = byKey.get(siteQuestionKey(entry));
    if (!input) return [entry];
    if (input.remove) return [];
    const answer = typeof input.answer === "string" ? input.answer.trim() : entry.answer;
    if (answer === entry.answer) return [entry];
    const { rejected: _, ...rest } = entry;
    return [{ ...rest, answer }];
  });
}

/** Only well-formed entries, trimmed, one per site and wording: for profiles read from disk. */
export function cleanSiteQuestions(value: unknown): SiteQuestionEntry[] {
  if (!Array.isArray(value)) return [];
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const seen = new Set<string>();
  const clean: SiteQuestionEntry[] = [];
  for (const v of value as Array<Partial<SiteQuestionEntry> | null>) {
    const entry: SiteQuestionEntry = {
      site: str(v?.site),
      siteName: str(v?.siteName) || str(v?.site),
      question: str(v?.question),
      control: v?.control === "choice" ? "choice" : "text",
      options: Array.isArray(v?.options) ? v.options.map(str).filter(Boolean) : [],
      answer: str(v?.answer),
      ...(str(v?.rejected) ? { rejected: str(v?.rejected) } : {}),
      ...(str(v?.at) ? { at: str(v?.at) } : {}),
      ...(str(v?.note) ? { note: str(v?.note) } : {}),
    };
    const key = siteQuestionKey(entry);
    if (!entry.site || !answerKey(entry.question) || seen.has(key)) continue;
    seen.add(key);
    clean.push(entry);
  }
  return clean;
}
