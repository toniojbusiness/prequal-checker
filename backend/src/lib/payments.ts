import type { SubscriptionItem } from "./accounts.ts";
import { timestamp } from "./http.ts";
import { isPlan, PLANS, type PlanId } from "./plans.ts";

/**
 * Payments (Phase 8, docs/aws-architecture.md): what the backend asks of its payment provider,
 * Stripe (stripe.ts), as an interface the routes and tests share. The provider holds the cards and
 * takes the money; the backend only opens its pages (Checkout to subscribe or switch plans, the
 * customer portal to change the card or cancel), tells it of each run a OneProfile Run account
 * starts (runs.ts), and learns what happened from its signed webhook, which alone writes an
 * account's SUBSCRIPTION item. Nothing the app says about a payment is ever believed.
 */

/**
 * Each plan's price, found in the provider by this lookup key (backend/scripts/stripe.ts makes
 * them), never by an id written in code: Pro's monthly, and Run's per run, metered and invoiced at
 * the month's end.
 */
export const PRICE_LOOKUP_KEYS: Readonly<Record<PlanId, string>> = { pro: "oneprofile-pro-monthly", run: "oneprofile-run-per-run" };

/** What each plan costs, in US cents: Pro a month, Run a run. The terms of service's prices (legal/terms-of-service.md, section 4), which the setup script makes the provider's. */
export const PLAN_PRICES_CENTS: Readonly<Record<PlanId, number>> = { pro: 5995, run: 999 };

/** The name of the provider's meter Run's price counts, and of each run's event sent to it. */
export const RUN_METER_EVENT = "oneprofile_run";

/** The plan a price's lookup key is for, or null for a price that isn't one of the plans'. */
export function planOfLookupKey(key: string | null | undefined): PlanId | null {
  return PLANS.find((plan) => PRICE_LOOKUP_KEYS[plan] === key) ?? null;
}

/** A subscription as the provider says it is now: what the webhook writes from, read again from its API for every event. */
export interface ProviderSubscription {
  id: string;
  customerId: string;
  /** The provider's own status (Stripe's: active, trialing, past_due, unpaid, canceled, incomplete, incomplete_expired, paused). */
  status: string;
  /** The plan its price is for, by the price's lookup key; null for a price that isn't a plan's. */
  plan: PlanId | null;
  /** The end of the period paid for, ISO 8601. */
  currentPeriodEnd: string | null;
  /** When it ends rather than renews, where it is set to (cancelled at the period's end, or at a time); null while it renews. */
  cancelsAt: string | null;
  /** When it ended, for an ended one. */
  endedAt: string | null;
  /** The account it was bought for, as the checkout set it (the subscription's metadata). */
  userId: string | null;
  /** Its one item (the plan's price). */
  itemId: string | null;
  /** The subscription it was bought in place of (a move between the plans, the checkout's metadata): ended once this one is paid for. */
  replaces: string | null;
}

/** A webhook's event, its signature checked: which subscription and account it is about, for the handler to read the subscription again. */
export interface WebhookEvent {
  id: string;
  type: string;
  /** When the provider made it, ISO 8601. */
  created: string;
  subscriptionId: string | null;
  customerId: string | null;
  /** Our user id, where the event carries it (a checkout's client_reference_id). */
  userId: string | null;
}

/** The events the webhook acts on: each one reads the subscription it is about again, from the provider. */
export const WEBHOOK_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "invoice.payment_failed",
] as const;

/** The provider's statuses a rule of subscriptionItemFor knows: any other is logged, as nothing is written for it. */
export const KNOWN_STATUSES: ReadonlySet<string> = new Set(["active", "trialing", "past_due", "canceled", "unpaid", "paused", "incomplete", "incomplete_expired"]);

/** The provider's statuses of a subscription that bills, or gives access, or can be paid to give it again. */
export const LIVE_STATUSES: ReadonlySet<string> = new Set(["active", "trialing", "past_due", "unpaid"]);

/** A request whose Stripe-Signature isn't the provider's for its body, made with the endpoint's secret, within the time allowed. */
export class SignatureInvalid extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SignatureInvalid";
  }
}

export interface PaymentProvider {
  /** The provider's customer for an account, made for it (once: a retry within a day gets the same one) with its email, for receipts, and its user id. */
  createCustomer(account: { userId: string; email: string | null }): Promise<string>;
  /** The customer's subscriptions that still bill or give access (active, trialing, past_due, unpaid), newest first. */
  liveSubscriptions(customerId: string): Promise<ProviderSubscription[]>;
  /**
   * A Checkout page subscribing the customer to `plan`'s price (found by its lookup key), for the
   * account `userId` (its client_reference_id and the subscription's metadata), coming back to
   * `successUrl` or `cancelUrl`; in place of the subscription `replaces`, for a move between the
   * plans, which the webhook ends once the new one is paid for. Any of the customer's checkouts
   * still open are closed first, so only one can be paid.
   */
  createCheckout(request: { userId: string; customerId: string; plan: PlanId; replaces?: string; successUrl: string; cancelUrl: string }): Promise<{ url: string }>;
  /**
   * A customer portal session, returning to `returnUrl`: the card, the invoices, cancelling at the
   * period's end and renewing. Not a move between the plans: the provider's portal can't move a
   * subscription to or from a price billed by use, so that is a checkout (createCheckout's `replaces`).
   */
  createPortal(request: { customerId: string; returnUrl: string }): Promise<{ url: string }>;
  /**
   * Ends the subscription `id` now, the plan moved from (a checkout's `replaces`): the unused time
   * of a monthly price credited to the customer, the use of one billed by use invoiced. One ended
   * already is left as it is.
   */
  endSubscription(id: string): Promise<void>;
  /**
   * Tells the provider of one run the customer started, at `at` (ISO 8601), for Run's price to
   * count: once, by `identifier`, however many times it is sent within a day.
   */
  recordRun(request: { customerId: string; identifier: string; at: string }): Promise<void>;
  /** The event `body` (the request's exact bytes) is, if `signature` is the provider's for it; SignatureInvalid otherwise. */
  verifyWebhook(body: Buffer, signature: string | undefined): Promise<WebhookEvent>;
  /** The subscription `id` as the provider has it now; null where it has none. */
  subscription(id: string): Promise<ProviderSubscription | null>;
}

/** Whether a SUBSCRIPTION item gives access at `now`: paid, past due (in or out of its grace: it can still be paid), or cancelled with its period running. */
export function stillOn(item: Pick<SubscriptionItem, "status" | "currentPeriodEnd"> | null, now: Date): boolean {
  if (!item) return false;
  if (item.status === "ACTIVE" || item.status === "PAST_DUE") return true;
  return item.status === "CANCELLED" && now.getTime() < Date.parse(item.currentPeriodEnd ?? "");
}

/**
 * The account's SUBSCRIPTION item for `subscription` as the provider has it now, from the item
 * there was (`previous`), for an event made at `eventAt`; or null to leave it as it is.
 *
 * - active (or trialing): ACTIVE, renewing at `currentPeriodEnd`; or CANCELLED, on until it ends,
 *   when it is set to end there rather than renew;
 * - past_due: PAST_DUE, its grace counted from the first failed payment (`pastDueSince`, kept from
 *   the item while it stays past due, else this event's time);
 * - canceled: CANCELLED, on until it ended (the period's end, for one cancelled at it);
 * - unpaid, paused: EXPIRED (no access);
 * - incomplete (its first payment not made yet): nothing changes, so a trial keeps running;
 *   incomplete_expired: EXPIRED if it is the item's subscription, otherwise nothing changes.
 *
 * Another subscription than the item's doesn't replace one still on, unless it is on itself (a
 * new one bought after the other ended): a late event about an old one changes nothing.
 */
export function subscriptionItemFor(subscription: ProviderSubscription, previous: SubscriptionItem | null, eventAt: string, now: Date): SubscriptionItem | null {
  if (!isPlan(subscription.plan)) throw new Error(`Subscription ${subscription.id}'s price isn't a plan's (no known lookup key)`);
  const base = {
    provider: "stripe",
    providerSubscriptionId: subscription.id,
    plan: subscription.plan,
    ...(subscription.currentPeriodEnd ? { currentPeriodEnd: subscription.currentPeriodEnd } : {}),
    cancelAtPeriodEnd: false,
    lastEventAt: eventAt,
  };
  const same = previous?.providerSubscriptionId === subscription.id;
  let next: SubscriptionItem | null;
  switch (subscription.status) {
    case "active":
    case "trialing":
      next = subscription.cancelsAt ? { ...base, status: "CANCELLED", currentPeriodEnd: subscription.cancelsAt, cancelAtPeriodEnd: true } : { ...base, status: "ACTIVE" };
      break;
    case "past_due":
      next = { ...base, status: "PAST_DUE", cancelAtPeriodEnd: subscription.cancelsAt !== null, pastDueSince: same && previous?.status === "PAST_DUE" && previous.pastDueSince ? previous.pastDueSince : eventAt };
      break;
    case "canceled": {
      const ended = subscription.endedAt ?? subscription.currentPeriodEnd;
      next = { ...base, status: "CANCELLED", ...(ended ? { currentPeriodEnd: ended } : {}) };
      break;
    }
    case "unpaid":
    case "paused":
      next = { ...base, status: "EXPIRED" };
      break;
    case "incomplete_expired":
      next = same ? { ...base, status: "EXPIRED" } : null;
      break;
    default:
      // incomplete: its first payment is on its way (or the customer is confirming it); and a status
      // no rule knows yet, which the caller logs.
      next = null;
  }
  if (!next) return null;
  if (previous && !same && previous.provider === "stripe" && stillOn(previous, now) && !stillOn(next, now)) return null;
  return next;
}

/** A provider's time (seconds since 1970) as the API writes times; null for none. */
export function providerTime(seconds: number | null | undefined): string | null {
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0 ? timestamp(new Date(seconds * 1000)) : null;
}
