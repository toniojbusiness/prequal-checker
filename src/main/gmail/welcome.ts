import { dayIn, type WelcomeOffer } from "../../shared/welcomeOffers";
import { datesAt, isoDay, MONTH, MONTHS } from "../adapters/offerTerms";
import { quote, sentences } from "../adapters/softPull";
import { emailKind, type EmailText, type GmailMessage, header, htmlToText } from "./extract";

// What a store's email says of a welcome offer, read a sentence at a time with no Electron or
// network, for Welcome offers (src/main/welcomeOffers.ts). Each part is kept only where the email
// states it clearly, with its sentence: an email with two codes that could be the offer's gives
// none, and so does an end day that could be read two ways. Nothing is guessed, and nothing else
// of an email is kept.

/** What an email states of its welcome offer: a WelcomeOffer without what the store and the user add. */
export type FoundOffer = Pick<WelcomeOffer, "discount" | "said" | "code" | "ends" | "endsSaid">;

// Which emails are read

/** Subjects of email that isn't an offer, whose text is never read: the account's security, an order, a payment, a booking, an application. */
const PRIVATE_SUBJECT = /\b(passwords?|passcodes?|security|secure|sign[- ]?in|log[- ]?in|login|verif\w*|confirm\w*|activat\w*|one[- ]?time|otp|pin|your (recent |latest )?orders?|orders? (number|status|update|details|#)|receipts?|invoices?|payments?|paid|refunds?|returns?|shipped|shipment|shipping (update|notice)|delivered|out for delivery|tracking|statements?|bills?|billing|balance|due|applications?|applied|pre-?qualif\w*|pre-?approv\w*|approv\w*|declin\w*|decision|loans?|bookings?|reservations?|itinerar(y|ies)|appointments?|tickets?|privacy|terms|policy)\b/i;
/** What makes a subject's "code" a discount's: "Your welcome code: 15% off". */
const PROMO_SUBJECT = /\b(welcome|promo\w*|coupon|discount|offer|save|savings|off)\b/i;
/** Gmail's labels of mail never read: anyone can write a store's name on spam, and the rest isn't the store's. */
const NEVER_READ = new Set(["SPAM", "TRASH", "SENT", "DRAFT", "CHAT"]);

/** Whether an email's text may be read for an offer, by its labels and subject alone. */
export function mayHoldOffer(message: GmailMessage): boolean {
  if (message.labelIds?.some((label) => NEVER_READ.has(label))) return false;
  const subject = header(message, "Subject");
  return !PRIVATE_SUBJECT.test(subject) && (emailKind(subject) !== "code" || PROMO_SUBJECT.test(subject));
}

// The discount

/** "15%", "$10": never a part of a longer figure ("$1,000") or a range's end ("10-15%"). */
const AMOUNT = String.raw`(?:(?<![\d.,$%–-]\s?)\b\d{1,2}\s?%|\$\s?\d{1,4}(?:\.\d{2})?(?![\d.,]*\d))`;
const AMOUNTS = new RegExp(AMOUNT, "g");
const MORE = "(?:up to |(?:an )?(?:extra|additional) )?";
/** A discount as stores write one: "15% off", "save $10", "a $5 coupon", "buy one, get one free", "free shipping", "a free drink". */
const DISCOUNTS: readonly RegExp[] = [
  new RegExp(`${MORE}${AMOUNT} ?off\\b`, "i"),
  new RegExp(`\\bsave ${MORE}${AMOUNT}`, "i"),
  new RegExp(`${AMOUNT} (?:[a-z-]+ ){0,2}(?:discount|coupon|voucher|credit|reward)\\b`, "i"),
  /\bbuy one,? get one (?:free|half off|\d{1,2}% off)/i,
  /\bfree (?:standard |ground |express )?(?:shipping|delivery)\b/i,
  /\b(?:a|one|your) free (?:[a-z'’-]+ ){0,3}(?:drink|beverage|coffee|tea|smoothie|sandwich|burger|pizza|taco|burrito|bowl|entr[eé]e|appetizer|dessert|cookie|donut|doughnut|fries|side|gift|sample)\b/i,
];
/** Before a figure, another it is a range or a choice with: "10% to 15% off" states neither alone. */
const RANGED = /[%\d]\s*(?:-|–|\u2014|to|or)\s*$/i;

/** Words that make an offer a welcome's: for joining, or for a first order. */
const WELCOME = /\bwelcome\b|\b(?:first|1st|next) (?:[a-z-]+ )?(?:orders?|purchases?|visits?|buy|stay|trip|ride|class|meal)\b|\bfor (?:joining|signing[- ]up|subscribing|registering)\b|\bnew (?:members?|customers?|subscribers?)\b|\bsign(?:ing)?[- ]?up (?:offer|gift|bonus|discount|reward)\b/i;
/** A sale for everyone, or a perk of every order: a welcome offer only where its own sentence says so. */
const GENERAL = /\b(?:site-?wide|sale|clearance|select(?:ed)? (?:styles|items|products)|today only|black friday|cyber monday|flash|up to|free (?:[a-z]+ )?(?:shipping|delivery))\b/i;
/** A sentence about an offer's limits, a points program or a friend's reward, not an offer. */
const NOT_OFFER = /\b(?:exclu\w+|cannot|can['’]t|may not|not (?:valid|eligible|combinable)|points?|for every|per dollar|refer|referral|friends?|unsubscribe)\b/i;

/** Where a discount's words end: "15% off" goes on with "your first order of $50 or more", not with "when you use code HELLO". */
const CLAUSE_END = /[!?;:|•*()[\]"“”]|[.,](?!\d)| [-–\u2014] | (?:with|using|when|by|use|enter|apply|at checkout|just|because|as a thank|plus|and|valid|expires?|ends?|until|through)\b/i;
/** The longest a discount is said with its clause; past it, its first words alone. */
const DISCOUNT_LENGTH = 80;

const flat = (text: string) => text.replace(/\s+/g, " ").trim();

/** The first discount `sentence` states, in its own words, or null. */
function discountIn(sentence: string): string | null {
  const found = DISCOUNTS.flatMap((pattern) => {
    const m = pattern.exec(sentence);
    return m && !RANGED.test(sentence.slice(0, m.index)) ? [{ start: m.index, text: m[0] }] : [];
  }).sort((a, b) => a.start - b.start || b.text.length - a.text.length)[0];
  if (!found) return null;
  const rest = sentence.slice(found.start + found.text.length);
  const whole = flat(found.text + rest.slice(0, CLAUSE_END.exec(rest)?.index ?? rest.length)).replace(/[\s.,]+$/, "");
  return whole.length <= DISCOUNT_LENGTH ? whole : flat(found.text);
}

/** The dollar and percent figures in `text`, spaces out. */
const amountsIn = (text: string) => [...text.matchAll(AMOUNTS)].map((m) => m[0].replace(/\s/g, ""));

/**
 * An email's text as sentences, what its layout split put back together: "15%", "OFF" and "YOUR
 * FIRST ORDER", each in a box of its own, are one.
 */
function linesOf(text: string): string[] {
  const lines: string[] = [];
  for (const line of sentences(text)) {
    const last = lines.at(-1);
    const goesOn = last !== undefined && last.length <= DISCOUNT_LENGTH
      && ((/(?:%|\$\s?\d+(?:\.\d{2})?)$/.test(last) && /^off\b/i.test(line)) || (/\boff$/i.test(last) && /^(?:on )?(?:your|the|any|a) (?:first|next|entire|order|purchase)\b/i.test(line)));
    if (goesOn) lines[lines.length - 1] = `${last} ${line}`;
    else lines.push(line);
  }
  return lines;
}

/** How many sentences away the words that make a discount a welcome's may be. */
const NEAR = 2;

/** The welcome discount `lines` (or the subject) state, with its sentence and place (-1, the subject): one whose own sentence says it is a welcome's first, then one beside such words. */
function welcomeDiscount(subject: string, lines: readonly string[]): { discount: string; said: string; at: number } | null {
  const near: Array<{ discount: string; said: string; at: number }> = [];
  for (const [at, line] of lines.entries()) {
    const discount = NOT_OFFER.test(line) ? null : discountIn(line);
    if (!discount) continue;
    const found = { discount, said: quote(line), at };
    if (WELCOME.test(line)) return found;
    if (!GENERAL.test(line) && (WELCOME.test(subject) || lines.slice(Math.max(0, at - NEAR), at + NEAR + 1).some((l) => WELCOME.test(l)))) near.push(found);
  }
  if (near[0]) return near[0];
  const discount = WELCOME.test(subject) && !NOT_OFFER.test(subject) ? discountIn(subject) : null;
  return discount ? { discount, said: quote(flat(subject)), at: -1 } : null;
}

// The code

const TOKEN = "([A-Za-z0-9][A-Za-z0-9-]{1,22}[A-Za-z0-9])(?![A-Za-z0-9])";
/** What may stand between "code" and the code itself. */
const QUOTES = `[\\s:"'“”‘’\\[(*]*`;
const CODE_AFTER = new RegExp(`\\bcodes?\\b(?: is)?${QUOTES}${TOKEN}`, "gi");
const CODE_COLON = new RegExp(`\\bcodes?\\b[^.!?:]{1,40}:${QUOTES}${TOKEN}`, "gi");
const CODE_BEFORE = new RegExp(`\\b${TOKEN} is your [^.!?]{0,30}\\bcode\\b`, "gi");
const AT_CHECKOUT = new RegExp(`\\b(?:use|enter|apply|with) ${QUOTES}${TOKEN}["'”’]? (?:at|during) checkout\\b`, "gi");
/** A line that asks for the code on the next: "Use this code at checkout:". */
const CODE_NEXT = /\bcode\b[^.!?]{0,30}$/i;
const TOKEN_ALONE = new RegExp(`^${QUOTES}${TOKEN}["'”’\\])*]*$`);
/** Codes that are no discount's: before "code", or in the sentence. */
const OTHER_CODE = /\b(?:zip|postal|area|qr|bar|source|verification|security|access|dress|country|member|customer|confirmation|tracking|order|item|style|product|pass|sign-?in|log-?in)[\s-]+$/i;
const PROMO_CODE = /\b(?:promo(?:tion(?:al)?)?|coupon|discount|offer|voucher|welcome|savings)\s+$/i;
/** Words in capitals that follow "CODE", or stand in a button, and are no code. */
const NOT_CODE = new Set("ABOVE ACTIVATE AND APPLIED APPLIES APPLY AUTOMATICALLY BELOW BUY CHECKOUT CODE CODES COPY DURING ENTER EXPIRES FOR FREE FROM GET HERE HOME INSIDE INSTORE IN-STORE JOIN MEN MENU NEEDED NEW NONE NOT NOW OFF OFFER ONLINE ONLY ORDER REDEEM REQUIRED SALE SAVE SHOP SIGN START TAP THAT THE THEN THIS TODAY USE VALID VISIT WHEN WILL WITH WOMEN YOU YOUR".split(" "));

/** Whether `token` reads as a discount code: letters with digits, capitals alone, or digits alone where it is called a promo code (`promo`). */
function isCode(token: string, promo: boolean): boolean {
  if (NOT_CODE.has(token.toUpperCase()) || /^\d+(?:st|nd|rd|th)$/i.test(token)) return false;
  if (/^[\d-]+$/.test(token)) return promo && token.length >= 4;
  return /\d/.test(token) || /^[A-Z][A-Z-]{3,}$/.test(token);
}

/** The codes `lines` state, each once, with the lines it is in. */
function codesIn(lines: readonly string[]): Map<string, number[]> {
  const codes = new Map<string, number[]>();
  const add = (code: string, at: number) => codes.set(code, [...(codes.get(code) ?? []), at]);
  for (const [at, line] of lines.entries()) {
    if (/\b(?:refer|referral|friends?|verification)\b/i.test(line)) continue;
    let stated = false;
    for (const pattern of [CODE_AFTER, CODE_COLON, CODE_BEFORE, AT_CHECKOUT]) {
      for (const m of line.matchAll(pattern)) {
        const before = line.slice(0, m.index);
        if (OTHER_CODE.test(before) || !isCode(m[1]!, PROMO_CODE.test(before))) continue;
        if (!codes.get(m[1]!)?.includes(at)) add(m[1]!, at);
        stated = true;
      }
    }
    const next = !stated && CODE_NEXT.test(line) && !OTHER_CODE.test(line.slice(0, line.search(/\bcode\b/i))) ? TOKEN_ALONE.exec(lines[at + 1] ?? "")?.[1] : undefined;
    // A word alone in capitals is a code only right after "code" or a colon: it may be a button otherwise.
    if (next && isCode(next, /\b(?:promo\w*|coupon|discount) code\b/i.test(line)) && (/\d/.test(next) || /(?:\bcode|:)\s*$/i.test(line))) add(next, at + 1);
  }
  return codes;
}

/** The one code `lines` state for the discount of line `at`: the email's only one, or the only one in the discount's sentence. One beside another discount isn't it. */
function codeFor(discount: string, at: number, lines: readonly string[]): { code: string; at: number } | null {
  const amounts = amountsIn(discount);
  const codes = [...codesIn(lines)].filter(([, places]) => places.some((place) => {
    const there = amountsIn(discountIn(lines[place]!) ?? "");
    return place === at || !there.length || there.some((amount) => amounts.includes(amount));
  }));
  const own = codes.filter(([, places]) => places.includes(at));
  const one = codes.length === 1 ? codes[0] : own.length === 1 ? own[0] : undefined;
  return one ? { code: one[0], at: one[1].includes(at) ? at : one[1][0]! } : null;
}

// The day it ends

const ENDS = /\bexpir\w+\b|\b(?:valid|good|available|redeemable)\b[^.!?]{0,40}\b(?:until|till|through|thru|for|to)\b|\b(?:offer|code|coupon|discount|deal|promo\w*)\b[^.!?]{0,40}\b(?:ends?|ending|through|until|by)\b|\b(?:use|redeem)\b[^.!?]{0,40}\b(?:by|until|within)\b|\bvalid\b[^.!?]{0,12}\d/i;
/** A day that isn't the offer's last, or a term said from a day the email doesn't give. */
const NOT_AN_END = /\bas of\b|\beffective\b|\bsince\b|\bbefore\b|\blinks?\b|\bpoints?\b|\bmemberships?\b|\bcards?\b|\bsale\b|\b(?:of|after|from) (?:the |your |you |first )*(?:purchase|order|activation|activate|delivery|birthday|use|issue)\b/i;
/** Between two days that are one offer's first and last: "12/30/2026 - 1/31/2027", "December 30, 2026 at 9am through January 31, 2027". */
const SPAN = /^\s*(?:(?:at )?[\d:]+\s?[ap]\.?m\.?(?: [A-Z]{2,3})?)?\s*(?:-|–|\u2014|to|through|thru|until|till)\s*$/i;
/** A day with no year: "January 14", "1/14". */
const NO_YEAR: ReadonlyArray<[RegExp, (m: RegExpMatchArray) => [month: number, day: number]]> = [
  [new RegExp(`\\b${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!,?\\s+\\d{4})`, "gi"), (m) => [MONTHS.indexOf(m[1]!.slice(0, 3).toLowerCase()) + 1, Number(m[2])]],
  [/(?<![\d/-])(\d{1,2})\/(\d{1,2})(?![\d/-])/g, (m) => [Number(m[1]), Number(m[2])]],
];
/** How far past its email a day with no year may be: a year's turn is clear within it ("January 14", emailed in December). */
const NO_YEAR_DAYS = 120;
const DAY_MS = 24 * 60 * 60_000;
const UNIT_DAYS = { hour: 1 / 24, day: 1, week: 7 } as const;

/** The last day `sentence` states of an offer emailed at `arrived`, or null for none, or none clear. */
function endIn(sentence: string, arrived: Date): string | null {
  if (!ENDS.test(sentence) || NOT_AN_END.test(sentence)) return null;
  const today = dayIn(arrived);
  const dated = datesAt(sentence);
  const bare = NO_YEAR.flatMap(([pattern, parts]) => [...sentence.matchAll(pattern)].map((m) => {
    const [month, day] = parts(m);
    const latest = dayIn(new Date(arrived.getTime() + NO_YEAR_DAYS * DAY_MS));
    const found = [arrived.getFullYear(), arrived.getFullYear() + 1].map((year) => isoDay(year, month, day)).find((d) => d && d >= today && d <= latest);
    return { start: m.index, end: m.index + m[0].length, day: found ?? null };
  })).filter((b) => !dated.some((d) => b.start < d.end && d.start < b.end));
  const days = [...dated, ...bare].sort((a, b) => a.start - b.start);
  if (days.length) {
    // One day, or a first and a last.
    const last = days.length === 1 || (days.length === 2 && SPAN.test(sentence.slice(days[0]!.end, days[1]!.start))) ? days.at(-1)!.day : null;
    return last && last >= today ? last : null;
  }
  const spans = [...sentence.matchAll(/\b(?:for|in|within)(?: (?:the )?next)? (\d{1,3}) (hour|day|week)s?\b/gi)];
  if (spans.length !== 1) return null;
  const [, count, unit] = spans[0]!;
  return dayIn(new Date(arrived.getTime() + Number(count) * UNIT_DAYS[unit!.toLowerCase() as keyof typeof UNIT_DAYS] * DAY_MS));
}

/** The day the offer ends: as the discount's or the code's own sentence states it (`places`), else the one day the email states. */
function endFor(places: readonly number[], lines: readonly string[], arrived: Date): { ends: string; endsSaid: string } | null {
  const stated = lines.flatMap((line, at) => {
    const ends = endIn(line, arrived);
    return ends ? [{ ends, endsSaid: quote(line), at }] : [];
  });
  const own = stated.filter(({ at }) => places.includes(at));
  const from = own.length ? own : stated;
  return new Set(from.map(({ ends }) => ends)).size === 1 ? { ends: from[0]!.ends, endsSaid: from[0]!.endsSaid } : null;
}

// The whole

/** An HTML body's words, its pictures' descriptions among them: many stores' offers are a picture. */
function htmlWords(html: string): string {
  return htmlToText(html.replace(/<img\b[^>]*?\balt\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi, (_, a?: string, b?: string) => `<br>${a ?? b ?? ""}<br>`));
}

/**
 * The welcome offer `email`, which arrived at `arrivedAt` (ms), states: its discount in the
 * email's words with the sentence that says it, and its code and last day where the email states
 * one clearly. Null where it states no discount for joining or for a first order.
 */
export function offerIn(email: EmailText, arrivedAt: number): FoundOffer | null {
  const arrived = new Date(arrivedAt);
  const subject = flat(email.subject);
  // The HTML is what the email shows; its plain text may say less, or only it may be there.
  const bodies = [htmlWords(email.html), /<[a-z][^>]*>/i.test(email.text) ? htmlWords(email.text) : email.text].filter((body) => body.trim());
  const offers = (bodies.length ? bodies : [""]).flatMap((body) => {
    const lines = linesOf(body);
    const found = welcomeDiscount(subject, lines);
    if (!found) return [];
    // The subject counts as a line of its own for the code and the day.
    const all = [...lines, subject];
    const at = found.at === -1 ? lines.length : found.at;
    const code = codeFor(found.discount, at, all);
    const end = endFor([at, ...(code ? [code.at] : [])], all, arrived);
    return [{ discount: found.discount, said: found.said, ...(code ? { code: code.code } : {}), ...(end ?? {}) }];
  });
  return offers.find((offer) => offer.code) ?? offers[0] ?? null;
}
