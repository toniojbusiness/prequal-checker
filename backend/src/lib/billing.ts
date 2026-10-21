import type { AccountRecord, Accounts, SubscriptionItem } from "./accounts.ts";
import { accountStatus, neverBilled } from "./accountState.ts";
import { removed, standingOf } from "./devices.ts";
import { type Caller, signedOutRefusal } from "./caller.ts";
import { json, type Response } from "./http.ts";
import { log as defaultLog, type Log } from "./log.ts";
import { discountedRenewal, type Interval, type PaymentProvider, type ProviderSubscription } from "./payments.ts";
import { entitlementsOf, type PlanId } from "./plans.ts";
import { type Rewards, rewardsFromEnvironment } from "./rewards.ts";
import { stripeFromEnvironment } from "./stripe.ts";
import { type Subscriptions, subscriptionsFromEnvironment } from "./subscriptions.ts";
import { CURRENT_TERMS } from "./terms.ts";
import { type Users, usersFromEnvironment } from "./users.ts";

/**
 * What the billing routes (POST /billing/checkout, POST /billing/portal and GET /billing/switch, docs/api-contract.md) share:
 * who may use them, the pages the provider's come back to, and whether an account fits a plan.
 */

/**
 * Why the caller may not open the provider's pages, or null when it may: a sign-in whose computer
 * was removed (403 device_removed); and for a checkout, the owner's account or a running tester's
 * (403 billing_exempt: `neverBilled`, accountState.ts, the owner known by the caller's token), the
 * current terms not accepted (403 terms_required) or an account turned off (403 account_disabled).
 * An expired account may subscribe, from any of its computers: that is what the checkout is for.
 * The portal takes the terms, a disabled account and a tester as they are, as the terms let anyone
 * cancel: a customer made a tester can still end the subscription it had.
 */
export function billingRefusal(record: AccountRecord, caller: Pick<Caller, "installationId" | "deviceKey" | "owner" | "issuedAt">, route: "checkout" | "portal", now: Date): Response | null {
  const signedOut = signedOutRefusal(record.account, caller);
  if (signedOut) return signedOut;
  if (standingOf(record, caller) === "REMOVED") return removed();
  if (route === "portal") return null;
  if (neverBilled(accountStatus({ ...record, owner: caller.owner }, now))) return json(403, { error: "billing_exempt", message: "This account is never billed" });
  if (record.account?.termsVersion !== CURRENT_TERMS) return json(403, { error: "terms_required", current: CURRENT_TERMS });
  if (record.account.disabledAt) return json(403, { error: "account_disabled" });
  return null;
}

/** The pages the provider's come back to: small static ones on the environment's downloads distribution (DOWNLOADS_URL), published by scripts/billing-pages.mjs. */
export function billingPages(env: NodeJS.ProcessEnv = process.env): { success: string; cancel: string; done: string } {
  const base = env.DOWNLOADS_URL?.replace(/\/+$/, "");
  if (!base) throw new Error("DOWNLOADS_URL isn't set: the infrastructure gives it to the billing functions, whose pages are on it");
  return { success: `${base}/billing/success.html`, cancel: `${base}/billing/cancel.html`, done: `${base}/billing/done.html` };
}

/**
 * Whether the account's computers and people fit what `plan` allows (its entitlements, the
 * account's own overrides over them; each null for any number), as a move to a plan that allows
 * fewer needs, with the account's counts: the terms say computers over the limit must be removed
 * first, and a move to Pro needs no more people than it allows.
 */
export async function fitsPlan(accounts: Accounts, record: AccountRecord, plan: PlanId): Promise<{ fits: boolean; maxDevices: number | null; maxProfiles: number | null; devices: number; profiles: number }> {
  const { maxDevices, maxProfiles } = entitlementsOf(plan, await accounts.plan(plan), record.entitlements);
  const devices = Number(record.account?.activeDevices ?? 0);
  const profiles = Number(record.account?.activeProfiles ?? 0);
  return { fits: (maxDevices === null || devices <= maxDevices) && (maxProfiles === null || profiles <= maxProfiles), maxDevices, maxProfiles, devices, profiles };
}

/**
 * The move between monthly and yearly that `live` (the customer's newest live subscription) can
 * make: to Pro's other interval, for a Pro subscription on and renewing, its interval and item
 * known; null for any other. One ending (cancelled, or moving to Run) is renewed in the portal
 * first, and one with a payment to fix is paid first.
 */
export function intervalSwitchOf(live: ProviderSubscription | undefined): { subscriptionId: string; itemId: string; interval: Interval } | null {
  if (live?.plan !== "pro" || !live.interval || !live.itemId || live.cancelsAt || (live.status !== "active" && live.status !== "trialing")) return null;
  return { subscriptionId: live.id, itemId: live.itemId, interval: live.interval === "month" ? "year" : "month" };
}

/** What the billing routes are given: the provider, the table's subscriptions and rewards, the user pool, the clock. Tests give their own. */
export interface BillingOptions {
  provider?: PaymentProvider;
  subscriptions?: Subscriptions;
  rewards?: Rewards;
  users?: Pick<Users, "verifiedEmail">;
  now?: () => Date;
  log?: Log;
}

/** `options` with the infrastructure's for what it doesn't give, each made only when first used. */
export function billingDeps(options: BillingOptions) {
  return {
    provider: () => options.provider ?? stripeFromEnvironment(),
    subscriptions: () => options.subscriptions ?? subscriptionsFromEnvironment(),
    rewards: () => options.rewards ?? rewardsFromEnvironment(),
    users: () => options.users ?? usersFromEnvironment(),
    now: options.now ?? (() => new Date()),
    log: options.log ?? defaultLog,
  };
}

/** What the discounted subscription's next renewal charges (Stripe's preview of it); null where the preview failed, logged, so the subscription is written without it. */
export async function nextCharge(provider: PaymentProvider, subscription: ProviderSubscription, log: Log, about: Record<string, string> = {}): Promise<number | null> {
  try {
    return await provider.nextChargeCents({ customerId: subscription.customerId, subscriptionId: subscription.id });
  } catch (err) {
    log.warn("next charge not read", { ...about, error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
    return null;
  }
}

/**
 * The account's SUBSCRIPTION item `item`, with its discount where it is an ACTIVE Stripe one written
 * before discounts were (no `discount` at all, not even null): read once from Stripe, as the
 * webhook reads it (its discount on the renewals from the next, and the next one's charge, Stripe's
 * preview of it), and filled in on the item, on condition that it is still the one read, so the
 * card says it from the first GET /me after the release. Nothing is changed in Stripe. Where Stripe
 * can't be read, the item as it was, logged, to be read again at the next request.
 */
export async function withDiscount(userId: string, item: SubscriptionItem | null, deps: { provider: () => PaymentProvider; subscriptions: () => Subscriptions; log: Log }): Promise<SubscriptionItem | null> {
  if (!item || item.status !== "ACTIVE" || item.provider !== "stripe" || !item.providerSubscriptionId || item.discount !== undefined) return item;
  let subscription: ProviderSubscription | null;
  try {
    subscription = await deps.provider().subscription(item.providerSubscriptionId);
  } catch (err) {
    deps.log.warn("discount not read", { error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
    return item;
  }
  // One Stripe has no more, or ended: the webhook's events say what it is now.
  if (!subscription || (subscription.status !== "active" && subscription.status !== "trialing")) return item;
  // Set to end, its discount is none of the card's: the webhook writes it CANCELLED.
  const discount = discountedRenewal(subscription) ? subscription.discount : null;
  const nextChargeCents = discount ? await nextCharge(deps.provider(), subscription, deps.log) : null;
  const filled = await deps.subscriptions().fillDiscount(userId, item, discount, nextChargeCents);
  deps.log.info("discount read", { written: filled, discounted: !!discount });
  return { ...item, discount, ...(nextChargeCents === null ? {} : { nextChargeCents }) };
}
