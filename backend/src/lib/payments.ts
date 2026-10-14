import type { SubscriptionItem } from "./accounts.ts";
import { timestamp } from "./http.ts";
import { isPlan, PLANS, type PlanId } from "./plans.ts";

/**
 * Payments (Phase 8, docs/aws-architecture.md): what the backend asks of its payment provider,
 * Stripe (stripe.ts), as an interface the routes and tests share. The provider holds the cards and
 * takes the money; the backend only opens its pages (Checkout to subscribe, the customer portal to
 * change the card or plan or cancel) and learns what happened from its signed webhook, which alone
 * writes an account's SUBSCRIPTION item. Nothing the app says about a payment is ever believed.
 */

/** Each plan's monthly price, found in the provider by this lookup key (backend/scripts/stripe.ts makes them), never by an id written in code. */
export const PRICE_LOOKUP_KEYS: Readonly<Record<PlanId, string>> = { starter: "oneprofile-starter-monthly", pro: "oneprofile-pro-monthly" };

/** The plan a price's lookup key is for, or null for a price that isn't one of the plans'. */
export function planOfLookupKey(key: string | null | undefined): PlanId | null {
  return PLANS.find((plan) => PRICE_LOOKUP_KEYS[plan] === key) ?? null;
}

/**
 * The provider's portal settings an account's session uses: every plan, or (when the account has
 * more computers or people than Starter allows, which the terms say must be removed first) no move
 * down to Starter. Both let the card be changed and the subscription be cancelled at the period's end.
 */
export type PortalSettings = "all-plans" | "no-downgrade";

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
  /** Its one item (the plan's price), for a plan change. */
  itemId: string | null;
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
   * A Checkout page subscribing the customer to `plan`'s monthly price (found by its lookup key),
   * for the account `userId` (its client_reference_id and the subscription's metadata), coming
   * back to `successUrl` or `cancelUrl`. Any of the customer's checkouts still open are closed
   * first, so only one can be paid.
   */
  createCheckout(request: { userId: string; customerId: string; plan: PlanId; successUrl: string; cancelUrl: string }): Promise<{ url: string }>;
  /**
   * A customer portal session with `settings`, returning to `returnUrl`: its home page (the card,
   * the invoices, the plan, cancelling or renewing), or straight to confirming a move of
   * `switchTo.subscription` to `switchTo.plan`, with what it costs now.
   */
  createPortal(request: { customerId: string; returnUrl: string; settings: PortalSettings; switchTo?: { subscription: ProviderSubscription; plan: PlanId } }): Promise<{ url: string }>;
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
