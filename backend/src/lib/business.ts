import type { BusinessInvite, BusinessItem, SubscriptionItem } from "./accounts.ts";
import type { LimitsView } from "./limits.ts";
import { stillOn } from "./payments.ts";
import { BUSINESS_PLAN } from "./plans.ts";

/**
 * OneProfile Business (docs/aws-architecture.md, "OneProfile Business, as built"): no limit on
 * computers, people or swaps, several computers in use at once, at a monthly price the owner agrees
 * with each account. Only the owner may invite an account to it (the /admin/business routes), which
 * makes the account a Stripe price of its own; only an account invited may check it out
 * (POST /billing/checkout), and its Business subscription gives access only while the invitation
 * runs, until the owner ends it. Pure: the same items and time always give the same answer.
 */

/** The least a Business month may cost: $1. */
export const BUSINESS_MIN_CENTS = 100;
/** The most: Stripe's most for one price in US dollars, $999,999.99. */
export const BUSINESS_MAX_CENTS = 99_999_999;
/** The longest note the owner may keep on an account. */
export const NOTE_LENGTH = 200;

/**
 * How a Business account stands, as the owner's list says it: invited (no Business subscription
 * on: not paid yet, or ended in Stripe and not renewed), active, past due, or cancelled (the owner
 * ended its access, or the customer cancelled it, its paid period running on).
 */
export type BusinessState = "INVITED" | "ACTIVE" | "PAST_DUE" | "CANCELLED";

/** Whether the invitation still runs at `now`: never ended, or its end still ahead. An end that isn't a time ends it, as an invitation runs only while it is sure to. */
export function businessRuns(invite: Pick<BusinessItem, "endsAt"> | null | undefined, now: Date): boolean {
  if (!invite) return false;
  if (invite.endsAt === undefined || invite.endsAt === null) return true;
  return now.getTime() < Date.parse(invite.endsAt);
}

/**
 * Whether the invitation is open at `now`: running, and not ended by the owner (at once, or at the
 * paid period's end). Only then may the account check Business out, and its price change.
 */
export function businessOpen(invite: Pick<BusinessItem, "endedAt" | "endsAt"> | null | undefined, now: Date): boolean {
  return !!invite && !invite.endedAt && businessRuns(invite, now);
}

/** The account's subscription, where it is a Business one (whatever its status); null otherwise. */
export function businessSubscription(subscription: SubscriptionItem | null): SubscriptionItem | null {
  return subscription?.plan === BUSINESS_PLAN ? subscription : null;
}

/** How the account invited (`invite`) stands at `now`, with its SUBSCRIPTION item (BusinessState). */
export function businessState(invite: Pick<BusinessItem, "endedAt" | "endsAt">, subscription: SubscriptionItem | null, now: Date): BusinessState {
  if (!businessOpen(invite, now)) return "CANCELLED";
  const on = businessSubscription(subscription);
  if (!on || !stillOn(on, now)) return "INVITED";
  if (on.status === "PAST_DUE") return "PAST_DUE";
  return on.status === "ACTIVE" ? "ACTIVE" : "CANCELLED";
}

/** A monthly price as the routes take one, in US cents: a whole number from BUSINESS_MIN_CENTS to BUSINESS_MAX_CENTS; null otherwise. */
export function priceCentsOf(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= BUSINESS_MIN_CENTS && value <= BUSINESS_MAX_CENTS ? value : null;
}

/**
 * The owner's note as the routes take one: none (null, for none given or one of spaces alone), or
 * its text without control characters, up to NOTE_LENGTH; undefined for one that can't be a note.
 */
export function noteOf(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return undefined;
  const note = value.replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ").trim();
  return note.length <= NOTE_LENGTH ? note || null : undefined;
}

/** A Business account as the API answers it (docs/api-contract.md, GET /admin/business). */
export interface BusinessView {
  userId: string;
  /** From the user pool; null for an account no longer in it. */
  email: string | null;
  /** Whether the account has signed in (chosen a password of its own), or its temporary password is still unused. */
  signedIn: boolean;
  state: BusinessState;
  /** The monthly price agreed, in US cents: from the next billing period, where it was just changed. */
  priceCents: number;
  note: string | null;
  invitedAt: string;
  /** The Business subscription's paid period's end, while one is on: when it renews, or (cancelled) ends. */
  periodEnd: string | null;
  /** When the owner ended the account's access, and when that access ends (then, or at the period's end); null while they haven't. */
  endedAt: string | null;
  endsAt: string | null;
  /** Its limits on people and computers (docs/profile-limits.md), and what it has of them. */
  limits: LimitsView;
}

export function businessView(invite: BusinessInvite, subscription: SubscriptionItem | null, user: { email: string | null; signedIn: boolean } | null, now: Date, limits: LimitsView): BusinessView {
  const on = businessSubscription(subscription);
  return {
    userId: invite.userId,
    email: user?.email ?? null,
    signedIn: user?.signedIn ?? false,
    state: businessState(invite, subscription, now),
    priceCents: invite.priceCents,
    note: invite.note ?? null,
    invitedAt: invite.invitedAt,
    periodEnd: on && stillOn(on, now) ? (on.currentPeriodEnd ?? null) : null,
    endedAt: invite.endedAt ?? null,
    endsAt: invite.endsAt ?? null,
    limits,
  };
}
