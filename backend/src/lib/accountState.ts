import type { AccountRecord } from "./accounts.ts";
import { timestamp } from "./http.ts";
import { isPlan, type PlanId } from "./plans.ts";

/**
 * An account's state (docs/aws-architecture.md, "Account states"), worked out at each request from
 * its items and the server's clock alone: nothing trusts the app's clock or its view of itself,
 * and no scheduled job expires anything. Pure: the same items and time always give the same state.
 */

export const ACCOUNT_STATES = ["TRIAL", "ACTIVE", "PAST_DUE", "CANCELLED", "EXPIRED", "DISABLED"] as const;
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

/** Why an account may use the app. */
export const ALLOWED = ["trial", "subscription_active", "past_due_grace", "cancelled_until_period_end"] as const;
/** Why it may not: turned off; its trial over, or none to be had on this computer, or the app didn't say which computer it is; neither a trial nor a subscription; unpaid past the grace; its subscription over. */
export const REFUSED = ["account_disabled", "trial_ended", "trial_used_on_this_computer", "computer_unidentified", "no_trial_or_subscription", "payment_past_due", "subscription_ended"] as const;
export type AccessReason = (typeof ALLOWED)[number] | (typeof REFUSED)[number];

/** Why GET /me could start no trial for an account that has none: this computer had one, or the app didn't send which computer it is. */
export type TrialRefused = "trial_used_on_this_computer" | "computer_unidentified";

export interface AccountStatus {
  state: AccountState;
  /** The plan the subscription is for, or else the trial's; null with neither. */
  plan: PlanId | null;
  access: { allowed: boolean; reason: AccessReason };
  trial: { plan: PlanId | null; startedAt: string; endsAt: string; remainingSeconds: number } | null;
  subscription: { status: string; plan: PlanId | null; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean; graceEndsAt: string | null } | null;
}

/**
 * The state of the account whose items are `record`, at `now`. DISABLED wins over everything;
 * then a subscription decides (ACTIVE; PAST_DUE, with access for PAST_DUE_GRACE_HOURS from its
 * `pastDueSince`, then without; CANCELLED, with access until `currentPeriodEnd`, then EXPIRED);
 * then the trial (TRIAL while `endsAt` is ahead, then EXPIRED); an account with neither is
 * EXPIRED. A time that isn't one, or a status no rule knows, gives no access.
 */
export function accountStatus(record: Pick<AccountRecord, "account" | "trial" | "subscription"> & { trialRefused?: TrialRefused }, now: Date): AccountStatus {
  const at = now.getTime();
  const ahead = (time: number) => at < time;
  const { account, trial, subscription } = record;
  const graceEnds = subscription?.status === "PAST_DUE" ? Date.parse(subscription.pastDueSince ?? "") + PAST_DUE_GRACE_HOURS * 3_600_000 : Number.NaN;

  let state: AccountState;
  let reason: AccessReason;
  if (account?.disabledAt) [state, reason] = ["DISABLED", "account_disabled"];
  else if (subscription) {
    if (subscription.status === "ACTIVE") [state, reason] = ["ACTIVE", "subscription_active"];
    else if (subscription.status === "PAST_DUE") [state, reason] = ["PAST_DUE", ahead(graceEnds) ? "past_due_grace" : "payment_past_due"];
    else if (subscription.status === "CANCELLED" && ahead(Date.parse(subscription.currentPeriodEnd ?? ""))) [state, reason] = ["CANCELLED", "cancelled_until_period_end"];
    else [state, reason] = ["EXPIRED", "subscription_ended"];
  } else if (trial) [state, reason] = ahead(Date.parse(trial.endsAt)) ? ["TRIAL", "trial"] : ["EXPIRED", "trial_ended"];
  else [state, reason] = ["EXPIRED", record.trialRefused ?? "no_trial_or_subscription"];

  const planOf = (value: unknown) => (isPlan(value) ? value : null);
  return {
    state,
    plan: subscription ? planOf(subscription.plan) : trial ? planOf(trial.plan) : null,
    access: { allowed: (ALLOWED as readonly string[]).includes(reason), reason },
    trial: trial
      ? { plan: planOf(trial.plan), startedAt: trial.startedAt, endsAt: trial.endsAt, remainingSeconds: Math.max(0, Math.floor((Date.parse(trial.endsAt) - at) / 1000) || 0) }
      : null,
    subscription: subscription
      ? {
          status: subscription.status,
          plan: planOf(subscription.plan),
          currentPeriodEnd: subscription.currentPeriodEnd ?? null,
          cancelAtPeriodEnd: subscription.cancelAtPeriodEnd === true,
          graceEndsAt: Number.isFinite(graceEnds) ? timestamp(new Date(graceEnds)) : null,
        }
      : null,
  };
}
