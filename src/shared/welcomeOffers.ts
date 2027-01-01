// Welcome offers: the discounts stores email after the sign-ups the app made (docs/welcome-offers.md),
// as they are kept with each site's record (the sealed site ledger, on the computer) and listed.
// Nothing here is ever sent to the backend, in any form, nor how many there are: a site's outcome
// (siteOutcomes.ts) carries a kind, a category and a scrubbed reason, never a record, and the
// account's backup is made without them (withoutWelcome).

import type { SiteRecord } from "./types";

/** A welcome offer a store emailed, each part only where the email states it. */
export interface WelcomeOffer {
  /** Its email's id in Gmail, hashed. */
  id: string;
  /** The store's name, as the site list had it: kept for a site the app no longer has. */
  store: string;
  /** The discount in the email's own words: "15% off your first order". */
  discount: string;
  /** The email's sentence that states it. */
  said: string;
  /** The code to type at checkout. Absent where the email states none, or more than one it could be. */
  code?: string;
  /** The last day it works, "2027-01-14", in the computer's time. Absent where the email states none. */
  ends?: string;
  /** The email's sentence that states when it ends. */
  endsSaid?: string;
  /** ISO time the email arrived. */
  at: string;
  /** The user marked it used. */
  used?: boolean;
  /** The user hid it. */
  hidden?: boolean;
}

/** What the user says of an offer: used or not, hidden or not. */
export type WelcomeMark = { used: boolean } | { hidden: boolean };

/** The most offers kept of a site: a welcome series states one or two. */
export const OFFERS_PER_SITE = 10;

const sameText = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();

/** Whether two emails' offers are one: the same code, or the same discount where either states no code ("Don't forget your 15% off"). */
function sameOffer(a: WelcomeOffer, b: WelcomeOffer): boolean {
  if (a.id === b.id) return true;
  if (a.code && b.code) return a.code.toLowerCase() === b.code.toLowerCase();
  return sameText(a.discount, b.discount);
}

/** Two emails' statements of one offer: the first to arrive, with a code or an end day only the other states, and what the user marked. */
function joined(a: WelcomeOffer, b: WelcomeOffer): WelcomeOffer {
  const [first, other] = b.at < a.at ? [b, a] : [a, b];
  const code = first.code ?? other.code;
  const end = first.ends ? first : other;
  return {
    ...first,
    ...(code ? { code } : {}),
    ...(end.ends ? { ends: end.ends, ...(end.endsSaid ? { endsSaid: end.endsSaid } : {}) } : {}),
    ...(a.used || b.used ? { used: true } : {}),
    ...(a.hidden || b.hidden ? { hidden: true } : {}),
  };
}

/** A site's offers with `found` added, an offer repeated by a later email kept once (sameOffer). Undefined for none. */
export function mergeWelcome(kept: readonly WelcomeOffer[] | undefined, found: readonly WelcomeOffer[] | undefined): WelcomeOffer[] | undefined {
  const offers = [...(kept ?? [])];
  for (const offer of found ?? []) {
    const at = offers.findIndex((o) => sameOffer(o, offer));
    if (at === -1) offers.push(offer);
    else offers[at] = joined(offers[at]!, offer);
  }
  return offers.length ? offers.slice(0, OFFERS_PER_SITE) : undefined;
}

/** `offers` with `mark` on the one of id `id`. */
export function markWelcome(offers: readonly WelcomeOffer[] | undefined, id: string, mark: WelcomeMark): WelcomeOffer[] | undefined {
  return offers?.map((offer) => {
    if (offer.id !== id) return offer;
    const { used, hidden, ...rest } = { ...offer, ...mark };
    return { ...rest, ...(used ? { used } : {}), ...(hidden ? { hidden } : {}) };
  });
}

/** A site ledger as saved (ledger.ts LedgerFile), as far as it is read here. */
type Ledger = Record<string, unknown> & { profiles: Record<string, Record<string, SiteRecord>> };
const isLedger = (data: Record<string, unknown> | null): data is Ledger => !!data?.profiles && typeof data.profiles === "object";

/** `ledger` with each site's record as `change` makes it. */
function eachRecord(ledger: Ledger, change: (record: SiteRecord, key: string, site: string) => SiteRecord): Ledger {
  const profiles = Object.entries(ledger.profiles).map(([key, sites]) => [key, Object.fromEntries(Object.entries(sites).map(([site, record]) => [site, change(record, key, site)]))]);
  return { ...ledger, profiles: Object.fromEntries(profiles) as Ledger["profiles"] };
}

/** A site ledger without its welcome offers: all a backup or its sync ever sees of one, as nothing from the user's email reaches the backend, sealed or not. */
export function withoutWelcome(ledger: Record<string, unknown> | null): Record<string, unknown> | null {
  return isLedger(ledger) ? eachRecord(ledger, ({ welcome: _, ...record }) => record) : ledger;
}

/** `ledger`, as a sync made it from a backup, with the welcome offers of the same sites in `from`, this computer's before it. */
export function withWelcomeOf(ledger: Record<string, unknown> | null, from: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!isLedger(ledger) || !isLedger(from)) return ledger;
  return eachRecord(ledger, (record, key, site) => {
    const welcome = from.profiles[key]?.[site]?.welcome;
    return welcome ? { ...record, welcome } : record;
  });
}

/** A day as an offer's `ends` has it, in the computer's time. */
export function dayIn(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** The list's parts: the offers to use, then, folded away, those used, ended and hidden. */
export const WELCOME_GROUPS = ["open", "used", "ended", "hidden"] as const;
export type WelcomeGroup = (typeof WELCOME_GROUPS)[number];

/** Where an offer is listed at `now`: hidden whatever else it is, then used, then ended once its last day is past. */
export function welcomeGroup(offer: WelcomeOffer, now: Date): WelcomeGroup {
  if (offer.hidden) return "hidden";
  if (offer.used) return "used";
  return offer.ends && offer.ends < dayIn(now) ? "ended" : "open";
}

/** The list's order: the soonest to end first, then those that state no end, the newest first. */
export function byEnd(a: WelcomeOffer, b: WelcomeOffer): number {
  if (a.ends !== b.ends) return !a.ends ? 1 : !b.ends ? -1 : a.ends.localeCompare(b.ends);
  return b.at.localeCompare(a.at) || a.store.localeCompare(b.store);
}
