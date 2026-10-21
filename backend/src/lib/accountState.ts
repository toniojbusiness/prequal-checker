import type { AccountRecord, SubscriptionItem, TrialItem } from "./accounts.ts";
import { businessRuns, businessState, type BusinessState, businessSubscription } from "./business.ts";
import { timestamp } from "./http.ts";
import { type Interval, isInterval, runItem, stillOn } from "./payments.ts";
import { BUSINESS_PLAN, isPlan, type PlanId, RUN_PLAN, TESTER_PLAN, TRIAL_FINISH_MINUTES, TRIAL_SIGNUPS } from "./plans.ts";
import { grantState, type GrantState } from "./roles.ts";

/**
 * An account's state (docs/aws-architecture.md, "Account states"), worked out at each request from
 * its items and the server's clock alone: nothing trusts the app's clock or its view of itself,
 * and no scheduled job expires anything. Pure: the same items and time always give the same state.
 */

export const ACCOUNT_STATES = ["TRIAL", "ACTIVE", "PAST_DUE", "CANCELLED", "EXPIRED", "DISABLED", "OWNER", "TESTER"] as const;
export type AccountState = (typeof ACCOUNT_STATES)[number];

/**
 * A SUBSCRIPTION item's `status`, as the payment provider's webhook writes it (Phase 8; until then
 * the administrator's script, for tests): paid; a renewal's payment failed and is being retried;
 * cancelled, its paid period running on to `currentPeriodEnd`; over.
 */
export const SUBSCRIPTION_STATUSES = ["ACTIVE", "PAST_DUE", "CANCELLED", "EXPIRED"] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

/** How long a past-due account keeps its access, from the first failed payment. */
export const PAST_DUE_GRACE_HOURS = 72;

/** Why an account may use the app: the owner's (roles.ts); a tester's; a trial with sign-ups left (or its last one's TRIAL_FINISH_MINUTES); paid; within a failed payment's grace; cancelled, its period running. */
export const ALLOWED = ["owner", "tester", "trial", "subscription_active", "past_due_grace", "cancelled_until_period_end"] as const;
/**
 * Why it may not: turned off; its trial's sign-ups used, or none to be had on this computer, or the
 * app didn't say which computer it is; its tester grant over; neither a trial nor a subscription;
 * unpaid past the grace; its subscription over; invited to OneProfile Business, which it hasn't
 * subscribed to (or whose subscription ended); its Business access ended by the owner.
 */
export const REFUSED = [
  "account_disabled",
  "trial_ended",
  "trial_used_on_this_computer",
  "computer_unidentified",
  "tester_ended",
  "no_trial_or_subscription",
  "payment_past_due",
  "subscription_ended",
  "business_invited",
  "business_ended",
] as const;
export type AccessReason = (typeof ALLOWED)[number] | (typeof REFUSED)[number];

/** Why GET /me could start no trial for an account that has none: this computer had one, or the app didn't send which computer it is. */
export type TrialRefused = "trial_used_on_this_computer" | "computer_unidentified";

/** What the account is beyond a customer (roles.ts): the owner's, a tester's while its grant runs, or neither. Disabled, it still is, though it may do nothing. */
export type Role = "owner" | "tester" | null;

export interface AccountStatus {
  state: AccountState;
  /** A running tester grant's plan (Pro), or the subscription's, or else the trial's; null with none of them, and for the owner's. */
  plan: PlanId | null;
  role: Role;
  access: { allowed: boolean; reason: AccessReason };
  /** The trial's sign-ups: how many it has, has taken and has left (none, once over). */
  trial: { plan: PlanId | null; startedAt: string; signups: number; signupsUsed: number; signupsLeft: number } | null;
  /**
   * `interval`: how often it bills (a month or a year; null for Run's, which charges by the run);
   * `followedBy`: the plan that follows a cancelled one at its end (Run, where the account moved to it);
   * `discount`: what an active one's renewals take off from the next, until when (payments.ts,
   * ProviderDiscount); `nextChargeCents`: what its next renewal, at `currentPeriodEnd`, charges, where
   * it has a discount and Stripe's preview said.
   */
  subscription: {
    status: string;
    plan: PlanId | null;
    interval: Interval | null;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
    graceEndsAt: string | null;
    followedBy: PlanId | null;
    discount: { percentOff: number | null; amountOffCents: number | null; until: string | null } | null;
    nextChargeCents: number | null;
  } | null;
  /** The owner's grant of tester access, running or not, and how it stands; null for an account never made a tester. */
  tester: { state: GrantState; grantedAt: string; endsAt: string | null; cancelledAt: string | null } | null;
  /** The owner's invitation to OneProfile Business, running or not, and how it stands (business.ts); null for an account never invited. Its note is the owner's alone. */
  business: { state: BusinessState; priceCents: number; invitedAt: string; endsAt: string | null } | null;
}

/** What the state is worked out from: the account's items, and whether it is the owner's (its token's group, never the app's word). */
export type StatusInput = Pick<AccountRecord, "account" | "trial" | "subscription"> & Partial<Pick<AccountRecord, "tester" | "business">> & { owner?: boolean; trialRefused?: TrialRefused };

/**
 * The state of the account whose items are `record`, at `now`. DISABLED wins over everything; then
 * the owner's account is OWNER, whatever else it has; then a running tester grant is TESTER (Pro);
 * then OneProfile Business (business.ts): a Business subscription gives nothing once its invitation
 * no longer runs (EXPIRED, `business_ended`), and a running invitation without one on is EXPIRED,
 * `business_invited`, whatever trial or other plan the account had, as it is Business's to check
 * out; then a subscription decides (ACTIVE; PAST_DUE, with access for PAST_DUE_GRACE_HOURS from its
 * `pastDueSince`, then without; CANCELLED, with access until `currentPeriodEnd`, then EXPIRED, or
 * where the account moved to Run (`followedBy`), Run's ACTIVE from then on, though the webhook may
 * not have written it yet); then the trial (TRIAL while it has sign-ups left, and for
 * TRIAL_FINISH_MINUTES after its last was taken, so the sign-ups running then finish; then
 * EXPIRED); an account with none of them is
 * EXPIRED, `tester_ended` where it had a grant. A time that isn't one, or a status no rule knows,
 * gives no access.
 */
export function accountStatus(record: StatusInput, now: Date): AccountStatus {
  const at = now.getTime();
  const ahead = (time: number) => at < time;
  const { account, trial } = record;
  const subscription = followed(record.subscription, now);
  const tester = record.tester ?? null;
  const grant = tester ? grantState(tester, now) : null;
  const invite = record.business ?? null;
  const invited = businessRuns(invite, now);
  const business = businessSubscription(subscription);
  const graceEnds = subscription?.status === "PAST_DUE" ? Date.parse(subscription.pastDueSince ?? "") + PAST_DUE_GRACE_HOURS * 3_600_000 : Number.NaN;

  let state: AccountState;
  let reason: AccessReason;
  if (account?.disabledAt) [state, reason] = ["DISABLED", "account_disabled"];
  else if (record.owner === true) [state, reason] = ["OWNER", "owner"];
  else if (grant === "ACTIVE") [state, reason] = ["TESTER", "tester"];
  else if (business && !invited) [state, reason] = ["EXPIRED", "business_ended"];
  else if (invited && !(business && stillOn(business, now))) [state, reason] = ["EXPIRED", "business_invited"];
  else if (subscription) {
    if (subscription.status === "ACTIVE") [state, reason] = ["ACTIVE", "subscription_active"];
    else if (subscription.status === "PAST_DUE") [state, reason] = ["PAST_DUE", ahead(graceEnds) ? "past_due_grace" : "payment_past_due"];
    else if (subscription.status === "CANCELLED" && ahead(Date.parse(subscription.currentPeriodEnd ?? ""))) [state, reason] = ["CANCELLED", "cancelled_until_period_end"];
    else [state, reason] = ["EXPIRED", "subscription_ended"];
  } else if (trial && trialRuns(trial, at)) [state, reason] = ["TRIAL", "trial"];
  else if (tester) [state, reason] = ["EXPIRED", "tester_ended"];
  else if (trial) [state, reason] = ["EXPIRED", "trial_ended"];
  else [state, reason] = ["EXPIRED", record.trialRefused ?? "no_trial_or_subscription"];

  const planOf = (value: unknown) => (isPlan(value) ? value : null);
  const role: Role = record.owner === true ? "owner" : grant === "ACTIVE" ? "tester" : null;
  return {
    state,
    plan: role === "owner" ? null : role === "tester" ? TESTER_PLAN : business || invited ? BUSINESS_PLAN : subscription ? planOf(subscription.plan) : trial ? planOf(trial.plan) : null,
    role,
    access: { allowed: (ALLOWED as readonly string[]).includes(reason), reason },
    trial: trial ? { plan: planOf(trial.plan), startedAt: trial.startedAt, ...trialSignups(trial) } : null,
    subscription: subscription
      ? {
          status: subscription.status,
          plan: planOf(subscription.plan),
          // An item written before yearly Pro has none: every subscription was monthly then.
          interval: subscription.plan === RUN_PLAN ? null : isInterval(subscription.interval) ? subscription.interval : "month",
          currentPeriodEnd: subscription.currentPeriodEnd ?? null,
          cancelAtPeriodEnd: subscription.cancelAtPeriodEnd === true,
          graceEndsAt: Number.isFinite(graceEnds) ? timestamp(new Date(graceEnds)) : null,
          followedBy: planOf(subscription.followedBy),
          discount: subscription.status === "ACTIVE" && subscription.discount ? { percentOff: subscription.discount.percentOff ?? null, amountOffCents: subscription.discount.amountOffCents ?? null, until: subscription.discount.until ?? null } : null,
          nextChargeCents: subscription.status === "ACTIVE" && subscription.discount && typeof subscription.nextChargeCents === "number" ? subscription.nextChargeCents : null,
        }
      : null,
    tester: tester && grant ? { state: grant, grantedAt: tester.grantedAt, endsAt: tester.endsAt ?? null, cancelledAt: tester.cancelledAt ?? null } : null,
    business: invite ? { state: businessState(invite, subscription, now), priceCents: invite.priceCents, invitedAt: invite.invitedAt, endsAt: invite.endsAt ?? null } : null,
  };
}

/** A trial's sign-ups: how many it has (TRIAL_SIGNUPS, on a TRIAL from the 24-hour trial), has taken, and has left. */
export function trialSignups(trial: Pick<TrialItem, "signups" | "signupsUsed">): { signups: number; signupsUsed: number; signupsLeft: number } {
  const whole = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null);
  const signups = whole(trial.signups) ?? TRIAL_SIGNUPS;
  // A count that isn't one is a trial used up: it gives nothing more.
  const signupsUsed = trial.signupsUsed === undefined ? 0 : (whole(trial.signupsUsed) ?? signups);
  return { signups, signupsUsed, signupsLeft: Math.max(0, signups - signupsUsed) };
}

/** Whether the trial still lets the account in at `at` (ms): sign-ups left, or its last taken less than TRIAL_FINISH_MINUTES ago. */
function trialRuns(trial: TrialItem, at: number): boolean {
  if (trialSignups(trial).signupsLeft > 0) return true;
  return at < Date.parse(trial.usedUpAt ?? "") + TRIAL_FINISH_MINUTES * 60_000;
}

/** The subscription item as it stands at `now`: a cancelled one the account moved to Run from (`followedBy`), past its end, is Run's. */
function followed(item: SubscriptionItem | null, now: Date): SubscriptionItem | null {
  if (item?.status !== "CANCELLED" || item.followedBy !== RUN_PLAN || now.getTime() < Date.parse(item.currentPeriodEnd ?? "")) return item;
  return runItem(item.lastEventAt ?? item.currentPeriodEnd ?? "");
}

/**
 * Whether the account is never billed: the owner's, or a tester's while its grant runs, disabled or
 * not. Phase 8's checkout and payment webhook ask this, and neither starts a checkout for such an
 * account nor counts a payment against it. A tester whose grant is over may subscribe like anyone.
 */
export function neverBilled(status: Pick<AccountStatus, "role">): boolean {
  return status.role !== null;
}
