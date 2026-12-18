import { needsYou, type PrequalResult, type SiteRecord } from "./types";

// The Offers board: what each prequalification's result page said about its offer, kept with the
// site's record (the sealed site ledger, on the computer), and how the board lists and compares
// it. Nothing here leaves the computer: the site outcomes told to the backend (siteOutcomes.ts)
// carry a kind, a category and a scrubbed reason, never a record.

/** A figure a result page states: one number, a range, or a bound. Dollars for an amount or a fee, percent for an APR. */
export interface Figure {
  /** The number stated; a range's lower end. */
  low: number;
  /** A range's upper end: "$1,000 to $5,000", "19.99% - 29.99%". */
  high?: number;
  /** "up to $5,000" is "up-to"; "as low as 8.99%" and "starting at $300" are "from". */
  bound?: "up-to" | "from";
}

/** When an offer ends, as its page states it: a date (ISO, "2026-12-31"), or a number of days. */
export type Expiry = { date: string } | { days: number };

/**
 * One thing a result page said about its offer: the site's own sentence (profile values redacted,
 * cut as softPull.ts quotes one), and the value in it where the sentence states one clearly. A
 * sentence that doesn't keeps no value: no number is ever shown that the page didn't state.
 */
export interface Stated<T> {
  said: string;
  value?: T;
}

/** The most of a term's statements kept: a page of several offers states several. */
export const TERMS_KEPT = 4;

/**
 * What a prequalification's result page said about its offer, each term only where the page
 * states it, and each with the site's sentence. A page of several offers gives several of a term,
 * in the page's order (TERMS_KEPT at most); which goes with which product isn't known.
 */
export interface OfferTerms {
  /** The product's name: "Platinum Mastercard". */
  product?: Stated<string>[];
  /** A credit limit or a loan amount, in dollars. */
  amount?: Stated<Figure>[];
  /** An APR or interest rate, in percent. */
  apr?: Stated<Figure>[];
  /** An annual fee, in dollars: 0 where the page says there is none. */
  fee?: Stated<Figure>[];
  /** When the offer ends. */
  expires?: Stated<Expiry>[];
}

export const OFFER_TERMS = ["product", "amount", "apr", "fee", "expires"] as const satisfies ReadonlyArray<keyof OfferTerms>;
export type OfferTerm = (typeof OFFER_TERMS)[number];

/** A site's check as it was before its last one: what the board compares the last one with. */
export interface EarlierCheck {
  result: PrequalResult;
  /** ISO time of the run that read it. */
  at: string;
  terms?: OfferTerms;
}

/**
 * A prequalification's last submitted check (SiteRecord.offer): how it came out, in the site's
 * sentence, what its page said about the offer, and the check before it. Kept across the site's
 * later runs that submit nothing (one that failed, or went under Needs you), so the board shows
 * the last answer the site gave, with its date.
 */
export interface OfferCheck extends EarlierCheck {
  /** The site's sentence that says how it came out, profile values redacted; empty where none did. */
  said: string;
  previous?: EarlierCheck;
}

/** Whether a result is an offer: approved, or offers shown. */
export function offered(result: PrequalResult): boolean {
  return result === "approved" || result === "offers";
}

function earlier({ result, at, terms }: EarlierCheck): EarlierCheck {
  return { result, at, ...(terms ? { terms } : {}) };
}

/**
 * A record's last check: its `offer`, or the check of its own run (`prequal`) where that is the
 * later one or the only one, as a record has it that was written before the board, or by an older
 * version of the app on another of the account's computers.
 */
export function checkOf(record: SiteRecord | undefined): OfferCheck | undefined {
  if (!record) return undefined;
  const { offer, prequal } = record;
  if (!prequal || (offer && offer.at >= record.at)) return offer;
  const { terms, result, said } = prequal;
  return { result, said, at: record.at, ...(terms ? { terms } : {}), ...(offer ? { previous: earlier(offer) } : {}) };
}

/**
 * `next`, a site's record about to be saved over `before`, with its last check (SiteRecord.offer):
 * its own run's where it submitted one (the check before it kept as `previous`), else the one
 * `before` had. The terms are kept once, with the check.
 */
export function withOffer(next: SiteRecord, before: SiteRecord | undefined): SiteRecord {
  const last = checkOf(before);
  if (!next.prequal) return last && !next.offer ? { ...next, offer: last } : next;
  const { terms, ...prequal } = next.prequal;
  const offer: OfferCheck = { ...prequal, at: next.at, ...(terms ? { terms } : {}), ...(last ? { previous: earlier(last) } : {}) };
  return { ...next, prequal, offer };
}

/**
 * Two records' last checks as one, as a backup's sync merges a site run on two computers: the
 * later check, with the other as the check before it where it has none.
 */
export function mergeOffers(a: OfferCheck | undefined, b: OfferCheck | undefined): OfferCheck | undefined {
  if (!a || !b) return a ?? b;
  const [later, other] = b.at > a.at ? [b, a] : [a, b];
  return later.previous || later.at === other.at ? later : { ...later, previous: earlier(other) };
}

/** What changed since the site's previous check: an offer where there was none, better terms, other terms, or no offer where there was one. */
export type OfferChange = "new" | "better" | "changed" | "gone";

const values = (stated: ReadonlyArray<Stated<Figure>> | undefined): Figure[] => (stated ?? []).flatMap((s) => (s.value ? [s.value] : []));

/** The best of a term's stated figures: the highest amount, the lowest APR or fee. Undefined where none is stated. */
export function bestOf(terms: OfferTerms | undefined, term: "amount" | "apr" | "fee"): number | undefined {
  const figures = values(terms?.[term]);
  if (!figures.length) return undefined;
  return term === "amount" ? Math.max(...figures.map((f) => f.high ?? f.low)) : Math.min(...figures.map((f) => f.low));
}

/**
 * What changed between a check and the one before it, or undefined for nothing to mark (a first
 * check, the same answer, terms that can't be compared). Terms are compared by what both checks
 * state: a higher limit or amount, a lower APR and a lower annual fee are better; anything worse,
 * or better and worse at once, is "changed", with no word on which to take.
 */
export function changeOf(check: OfferCheck | undefined): OfferChange | undefined {
  const before = check?.previous;
  if (!check || !before) return undefined;
  const [now, was] = [offered(check.result), offered(before.result)];
  if (now !== was) return now ? "new" : "gone";
  if (!now) return undefined;
  let better = false;
  let worse = false;
  for (const term of ["amount", "apr", "fee"] as const) {
    const [a, b] = [bestOf(check.terms, term), bestOf(before.terms, term)];
    if (a === undefined || b === undefined || a === b) continue;
    if (term === "amount" ? a > b : a < b) better = true;
    else worse = true;
  }
  return worse ? "changed" : better ? "better" : undefined;
}

/**
 * Whether every end the page stated for the offer has passed at `now` (ms): its date before
 * today's (the computer's), or its days since the check over. False where it stated none.
 */
export function expired(check: OfferCheck, now: number): boolean {
  const ends = (check.terms?.expires ?? []).flatMap((s) => (s.value ? [s.value] : []));
  if (!ends.length) return false;
  const day = new Date(now);
  const today = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  return ends.every((end) => ("date" in end ? end.date < today : Date.parse(check.at) + end.days * 86_400_000 < now));
}

/** The board's groups, in its order: offers first, then no offer, needs you, and not checked yet. */
export const OFFER_GROUPS = ["offers", "none", "needs", "not-checked"] as const;
export type OfferGroup = (typeof OFFER_GROUPS)[number];

/** A site's row on the board. */
export interface OfferRow {
  id: string;
  name: string;
  domain: string;
  group: OfferGroup;
  /** Its last check: always for "offers" and "none". */
  check?: OfferCheck;
  change?: OfferChange;
  /** Its offer's stated end has passed. */
  expired?: boolean;
  /** Its record, where it has one: what its last run left, for a row with no offer to show. */
  record?: SiteRecord;
}

/**
 * Where a site goes on the board: with an offer its last check showed, wherever its later runs
 * left it; else under Needs you while it needs the user; else with no offer where its last check
 * showed none; else not checked yet (never run, failed, stopped, left out, or submitted by the
 * user, whose result the app didn't read).
 */
export function groupOf(record: SiteRecord | undefined): OfferGroup {
  const check = checkOf(record);
  if (check && offered(check.result)) return "offers";
  if (needsYou(record)) return "needs";
  return check ? "none" : "not-checked";
}

/** Each prequalification of `sites` once, as the board lists it for the profile whose `records` these are. */
export function offerRows(sites: ReadonlyArray<{ id: string; name: string; domain: string }>, records: (id: string) => SiteRecord | undefined, now: number): OfferRow[] {
  return sites.map(({ id, name, domain }): OfferRow => {
    const record = records(id);
    const group = groupOf(record);
    const check = group === "offers" || group === "none" ? checkOf(record) : undefined;
    const change = changeOf(check);
    return {
      id, name, domain, group,
      ...(check ? { check } : {}), ...(change ? { change } : {}), ...(check && group === "offers" && expired(check, now) ? { expired: true } : {}),
      ...(record ? { record } : {}),
    };
  });
}

/** How the board's rows are ordered within their groups. */
export const OFFER_SORTS = ["name", "checked", "amount", "apr", "fee"] as const;
export type OfferSort = (typeof OFFER_SORTS)[number];

/** When a row was last checked, or last run where it never was: "" for a site never run. */
export function checkedAt(row: OfferRow): string {
  return row.check?.at ?? row.record?.at ?? "";
}

/**
 * `rows` in the board's order: by group (OFFER_GROUPS), then by `sort` (the newest check, the
 * highest amount, the lowest APR or fee first; a row that states none after those that do), then
 * by name, as `compare` orders names in the app's language.
 */
export function sortRows(rows: readonly OfferRow[], sort: OfferSort, compare: (a: string, b: string) => number): OfferRow[] {
  const key = (row: OfferRow): number | string | undefined =>
    sort === "name" ? undefined : sort === "checked" ? checkedAt(row) || undefined : bestOf(row.check?.terms, sort);
  const descending = sort === "checked" || sort === "amount";
  return [...rows].sort((a, b) => {
    const groups = OFFER_GROUPS.indexOf(a.group) - OFFER_GROUPS.indexOf(b.group);
    if (groups) return groups;
    const [x, y] = [key(a), key(b)];
    if (x !== y) {
      if (x === undefined) return 1;
      if (y === undefined) return -1;
      return (x < y ? -1 : 1) * (descending ? -1 : 1);
    }
    return compare(a.name, b.name);
  });
}

/** What the board's chips show: every row, a group's, or those changed since their previous check. */
export type OfferFilter = "all" | OfferGroup | "changed";

/** The rows `filter` lets through whose name or domain has `search` (lower case, trimmed; "" for any). */
export function filterRows(rows: readonly OfferRow[], filter: OfferFilter, search: string): OfferRow[] {
  return rows.filter((row) =>
    (filter === "all" || (filter === "changed" ? !!row.change : row.group === filter))
    && (!search || row.name.toLowerCase().includes(search) || row.domain.toLowerCase().includes(search)));
}

/**
 * The page the board's action opens for the site `siteId`: its own prequalification page, from its
 * file (`sites`), over https. Null for anything else: a site that isn't a prequalification, an id
 * no site has, a page that isn't https. Never a link a page or the board names.
 */
export function offerSiteUrl(sites: ReadonlyArray<{ id: string; kind?: string; startUrl: string }>, siteId: unknown): string | null {
  const site = typeof siteId === "string" ? sites.find((s) => s.id === siteId && (s.kind ?? "prequal") === "prequal") : undefined;
  if (!site) return null;
  try {
    const url = new URL(site.startUrl);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}
