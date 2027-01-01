import { type Expiry, type Figure, type OfferTerms, type Stated, TERMS_KEPT, offered } from "../../shared/offers";
import type { PrequalResult } from "../../shared/types";
import { quote, sentences } from "./softPull";

// What a prequalification's result page says about its offer (OfferTerms), read from the page's
// text a sentence at a time, for the Offers board. Each term is kept only where a sentence states
// it, with that sentence; a sentence that names a term without stating one clear value (two fees,
// an introductory rate beside the regular one, an amount written "5K") keeps its words and no
// value. A number is never made up, added, rounded or taken from anything but the sentence.

/** A figure found in a sentence, and where; `signs`, how many of the sentence's $ or % signs are its own. */
interface Found {
  start: number;
  end: number;
  figure: Figure;
  signs: number;
}

const UP_TO = /\b(up to|as much as|as high as|a maximum of|maximum of|no more than)\s*$/i;
const FROM = /\b(as low as|starting at|starting from|start at|starts at|from|at least|a minimum of|minimum of)\s*$/i;
/** Between a range's two ends: "$1,000 - $5,000", "19.99% to 29.99%". */
const RANGE = /^\s*(-|–|\u2014|to|through)\s*$/i;
const BETWEEN = /\bbetween\s*$/i;

/** A dollar amount as sites write one: "$3,000", "$ 3,000.00", "$500". Not "$5K" or "$1.5 million". */
const DOLLARS = /\$\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{2})?(?!\d|,\d|\.\d|\s?(?:[kKmM]\b|thousand|million))/g;
/** A percentage: "24.99%", "24.99 %", and a range whose first end has no sign, "19.99 - 29.99%". */
const PERCENT = /(?<![\d.,$])(?:(\d{1,2}(?:\.\d{1,3})?)\s*(?:-|–|\u2014|to)\s*)?(\d{1,2}(?:\.\d{1,3})?)\s?%/g;

/**
 * The figures `sentence` states in dollars or in percent, in its order: two joined as a range
 * ("$1,000 to $5,000", "between 8.99% and 35.99%") are one, and "up to" or "as low as" before one
 * is its bound.
 */
function figures(sentence: string, unit: "$" | "%"): Found[] {
  const single: Found[] = [];
  if (unit === "$") {
    for (const m of sentence.matchAll(DOLLARS)) single.push({ start: m.index, end: m.index + m[0].length, signs: 1, figure: { low: Number(m[1]!.replace(/,/g, "") + (m[2] ?? "")) } });
  } else {
    for (const m of sentence.matchAll(PERCENT)) {
      const high = Number(m[2]);
      single.push({ start: m.index, end: m.index + m[0].length, signs: 1, figure: m[1] === undefined ? { low: high } : { low: Number(m[1]), high } });
    }
  }
  const found: Found[] = [];
  for (let i = 0; i < single.length; i++) {
    const one = single[i]!;
    const next = single[i + 1];
    const before = sentence.slice(0, one.start);
    const joint = next && one.figure.high === undefined && next.figure.high === undefined ? sentence.slice(one.end, next.start) : null;
    if (next && joint !== null && (RANGE.test(joint) || (/^\s*and\s*$/i.test(joint) && BETWEEN.test(before))) && one.figure.low <= next.figure.low) {
      found.push({ start: one.start, end: next.end, signs: 2, figure: { low: one.figure.low, high: next.figure.low } });
      i++;
      continue;
    }
    const bound = one.figure.high !== undefined ? undefined : UP_TO.test(before) ? "up-to" as const : FROM.test(before) ? "from" as const : undefined;
    found.push({ ...one, figure: { ...one.figure, ...(bound ? { bound } : {}) } });
  }
  return found;
}

/**
 * Whether `sentence` has a $ or % figure that `found` didn't read ("$5K", "$1.5 million", a value
 * the redactor took out): what was read may then be only a part of what it says ("$300 to $5K"),
 * so no value is taken from it.
 */
function unread(sentence: string, unit: "$" | "%", found: readonly Found[]): boolean {
  return sentence.split(unit).length - 1 > found.reduce((signs, f) => signs + f.signs, 0);
}

/** A term's statements, the page's order kept: those with a value, each value once; or the first without, where none has one. */
function kept<T>(all: Array<Stated<T>>): Array<Stated<T>> | undefined {
  const valued: Array<Stated<T>> = [];
  const seen = new Set<string>();
  for (const stated of all) {
    if (stated.value === undefined) continue;
    const key = JSON.stringify(stated.value);
    if (seen.has(key)) continue;
    seen.add(key);
    valued.push(stated);
  }
  if (valued.length) return valued.slice(0, TERMS_KEPT);
  return all.length ? [all[0]!] : undefined;
}

/** A sentence that names a term, with the value it states where it states exactly one. */
const stated = <T>(sentence: string, value: T | undefined): Stated<T> => ({ said: quote(sentence), ...(value !== undefined ? { value } : {}) });

// A credit limit or a loan amount

/** Wording that names the amount outright: a sentence with it is kept even where it states no figure. */
const AMOUNT_NAMED = /\b(credit limit|credit line|line of credit|spending limit|loan amount)\b/i;
/** Wording an amount comes with, which alone says nothing: kept only with its figure. */
const AMOUNT_HINTED = /\b(pre-?approved|pre-?qualif(?:y|ied)|approved|qualif(?:y|ied)|eligible|borrow)\b[^.!?$]{0,40}\$|\$\s?[\d,.]+\s+(?:[a-z-]+\s+){0,2}loan\b/i;
/** After a dollar figure, what makes it something else: a payment, a fee, a deposit, a bonus, a discount. */
const NOT_AMOUNT_AFTER = /^\s*(\/\s?mo\b|per month|a month|monthly|each month|annual|yearly|per year|a year|(?:\w+ )?fee\b|(?:security |refundable )?deposit|down\b|off\b|bonus|statement credit|cash ?back|back\b|in rewards|reward|payment|or more\b)/i;
const NOT_AMOUNT_BEFORE = /\b(fee|fees|deposit|payment|payments|bonus|save|saves|earn|spend|spending|purchase|purchases)\s*(of|is|are|:|-)?\s*(up to |as much as |only |just )?$/i;

function amountOf(sentence: string): Stated<Figure> | null {
  const named = AMOUNT_NAMED.test(sentence);
  if (!named && !AMOUNT_HINTED.test(sentence)) return null;
  const all = figures(sentence, "$");
  const found = all.filter((f) => !NOT_AMOUNT_AFTER.test(sentence.slice(f.end)) && !NOT_AMOUNT_BEFORE.test(sentence.slice(0, f.start)));
  if (found.length === 1 && !unread(sentence, "$", all)) return stated(sentence, found[0]!.figure);
  return named ? stated<Figure>(sentence, undefined) : null;
}

// An APR or interest rate

const RATE_NAMED = /\bAPR\b|\bannual percentage rate\b|\binterest rate\b/i;
/** "Your rate is 12.99%", "Rates from 8.99%": a rate only with its figure. */
const RATE_HINTED = /\brates?\b/i;
/** A percentage of something else in the sentence, or a rate that isn't the offer's own: none is taken from it. */
const NOT_RATE = /cash ?back|\brewards?\b|\bpoints\b|\bmiles\b|% off|\bdiscount\b|down payment|\bfees?\b|\bintro(ductory)?\b|\bpromotional\b|\bpenalty\b|\bfirst \d+ (months|billing)/i;

function rateOf(sentence: string): Stated<Figure> | null {
  const named = RATE_NAMED.test(sentence);
  const found = figures(sentence, "%");
  if (!named && !(RATE_HINTED.test(sentence) && found.length)) return null;
  if (found.length === 1 && !NOT_RATE.test(sentence) && !unread(sentence, "%", found)) return stated(sentence, found[0]!.figure);
  return named ? stated<Figure>(sentence, undefined) : null;
}

// An annual fee

const FEE_NAMED = /\b(annual|yearly)( membership)? fee\b/i;
const NO_FEE = /\bno (annual|yearly)( membership)? fee\b|\b(annual|yearly)( membership)? fee\s*(:|-|is|of)?\s*(none|waived)\b/i;
/** A fee that changes: "$0 the first year, then $95". */
const STAGED = /first year|thereafter|after that|\bthen\b|intro(ductory)?/i;

function feeOf(sentence: string): Stated<Figure> | null {
  const label = FEE_NAMED.exec(sentence);
  if (!label) return null;
  if (STAGED.test(sentence)) return stated<Figure>(sentence, undefined);
  const [start, end] = [label.index, label.index + label[0].length];
  // The figure the label is said of: just before it ("$95 annual fee") or just after ("Annual fee: $95", "annual fee of $0 - $99").
  const all = figures(sentence, "$");
  if (unread(sentence, "$", all)) return stated<Figure>(sentence, undefined);
  const beside = all.filter((f) => (f.end <= start && /^\s*$/.test(sentence.slice(f.end, start))) || (f.start >= end && /^\s*(:|-|is|of|as low as|up to|from)?\s*(only |just )?(as low as |up to |from )?$/i.test(sentence.slice(end, f.start))));
  if (beside.length === 1) return stated(sentence, beside[0]!.figure);
  if (!beside.length && NO_FEE.test(sentence)) return stated<Figure>(sentence, { low: 0 });
  return stated<Figure>(sentence, undefined);
}

// When the offer ends

const OFFER_WORD = /\b(offers?|pre-?approv\w*|pre-?qualif\w*|rates?|quotes?|terms)\b/i;
const ENDS = /\b(expires?|expiring|expiration|valid|good (until|through|thru|for)|available (until|through|thru)|ends? on|respond by|accept by|apply by)\b/i;
/** A date that says since when, not until when: "Rates valid as of 11/12/2026". */
const NOT_AN_END = /\bas of\b|\beffective\b|\bupdated\b|\bsince\b/i;
export const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export const MONTH = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember|t)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
const DATES: ReadonlyArray<[RegExp, (m: RegExpMatchArray) => [year: number, month: number, day: number]]> = [
  [/(?<![\d/-])(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?![\d/-])/g, (m) => [m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]), Number(m[1]), Number(m[2])]],
  [/(?<![\d/-])(\d{4})-(\d{2})-(\d{2})(?![\d/-])/g, (m) => [Number(m[1]), Number(m[2]), Number(m[3])]],
  [new RegExp(`\\b${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, "gi"), (m) => [Number(m[3]), MONTHS.indexOf(m[1]!.slice(0, 3).toLowerCase()) + 1, Number(m[2])]],
  [new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\.?,?\\s+(\\d{4})\\b`, "gi"), (m) => [Number(m[3]), MONTHS.indexOf(m[2]!.slice(0, 3).toLowerCase()) + 1, Number(m[1])]],
];

/** The dates `sentence` states, each with where it is, as ISO days: a real day of a real month, written the way US sites write one. */
export function datesAt(sentence: string): Array<{ start: number; end: number; day: string }> {
  const dates: Array<{ start: number; end: number; day: string }> = [];
  for (const [pattern, parts] of DATES) {
    for (const m of sentence.matchAll(pattern)) {
      const day = isoDay(...parts(m));
      if (day) dates.push({ start: m.index, end: m.index + m[0].length, day });
    }
  }
  return dates.sort((a, b) => a.start - b.start);
}

/** A year, month and day as an ISO day, or null where there is no such day. */
export function isoDay(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : null;
}

function expiryOf(sentence: string): Stated<Expiry> | null {
  if (!OFFER_WORD.test(sentence) || !ENDS.test(sentence) || NOT_AN_END.test(sentence)) return null;
  const dates = datesAt(sentence);
  if (dates.length === 1) return stated<Expiry>(sentence, { date: dates[0]!.day });
  const days = dates.length ? [] : [...sentence.matchAll(/\b(?:for|within|in)(?: the next)? (\d{1,3}) (?:calendar |business )?days\b/gi)];
  return stated<Expiry>(sentence, days.length === 1 ? { days: Number(days[0]![1]) } : undefined);
}

// The product's name

/** A word of a product's name: capitalised or a number ("Platinum", "360"), or a lower-case one with its mark ("it®"). */
const WORD = "(?:[A-Z0-9][\\w&'’.+-]*|[a-z]+(?=[®™℠]))[®™℠]?";
/** What a name ends with, which says what the product is. */
const KIND = "(?:Credit Card|credit card|Card|card|Mastercard|MasterCard|Visa|Loan|loan|Line of Credit|line of credit)[®™℠]?";
const NAME = `(?:${WORD}\\s+){1,6}${KIND}(?![\\w-])`;
/** "You're pre-approved for the Platinum Mastercard": the name follows. */
const NAMED_AFTER = /\b(?:pre-?approved|pre-?qualif(?:y|ied)|approved|qualif(?:y|ied)|eligible)\s+for\s+(?:the\s+|our\s+|your\s+|an?\s+)?/gi;
const NAME_NEXT = new RegExp(`^(${NAME})`);
/** A line that is a product's name and nothing else, as a page of offers lists each: "Quicksilver Rewards Credit Card". */
const NAME_ALONE = new RegExp(`^(${NAME})$`);
/** A line's first word that makes it a heading or a button, not a name: "Choose Your Card", "Apply For A Loan". */
const NOT_A_NAME = /^(Choose|Select|Pick|Compare|Get|Apply|See|View|Find|Add|Activate|Manage|Request|Replace|Use|Check|Continue|Start|Your|My|Our|This|That|These|The|A|An|New|Lost|Why|How|What|About|No|Not|Is|Are|Have|Need|Want|Open|Which|Any|Every|All|More|Other|Another|Accept|Decline)\b/;

/** A name alone on its line that names a kind of product, not one: "Credit Card", "Personal Loan". */
const GENERIC = /^(?:(?:Credit|Debit|Gift|Personal|Auto|Car|Home|Student|Business|Secured|Unsecured|Rewards|Prepaid|Store|Charge|Travel|Cash|Back)\s+)+\S+(?:\s+\S+)?$/;

function productOf(sentence: string): Stated<string> | null {
  for (const lead of sentence.matchAll(NAMED_AFTER)) {
    const name = NAME_NEXT.exec(sentence.slice(lead.index + lead[0].length))?.[1];
    if (name) return stated(sentence, name.replace(/\s+/g, " "));
  }
  const alone = sentence.length <= 60 && !NOT_A_NAME.test(sentence) && !GENERIC.test(sentence) ? NAME_ALONE.exec(sentence)?.[1] : undefined;
  return alone ? stated(sentence, alone.replace(/\s+/g, " ")) : null;
}

/**
 * What the result page `text` of a prequalification that came out `result` says about its offer,
 * or undefined where it shows none (declined, no decision) or says nothing of it. `text` is the
 * page's text with the profile's values redacted already, so none of them is ever kept: a figure
 * the redactor took out leaves its sentence without a value.
 */
export function offerTerms(text: string, result: PrequalResult): OfferTerms | undefined {
  if (!offered(result)) return undefined;
  const lines = sentences(text);
  const each = <T>(read: (sentence: string) => Stated<T> | null) => kept(lines.flatMap((line) => read(line) ?? []));
  const [product, amount, apr, fee, expires] = [each(productOf), each(amountOf), each(rateOf), each(feeOf), each(expiryOf)];
  const terms: OfferTerms = { ...(product ? { product } : {}), ...(amount ? { amount } : {}), ...(apr ? { apr } : {}), ...(fee ? { fee } : {}), ...(expires ? { expires } : {}) };
  return Object.keys(terms).length ? terms : undefined;
}
