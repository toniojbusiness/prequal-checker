import type { SubscriptionItem } from "./accounts.ts";
import { timestamp } from "./http.ts";
import { isPlan, type PlanId, RUN_PLAN } from "./plans.ts";
import type { PromotionRequest, ProviderPromotion } from "./promotions.ts";

/**
 * Payments (Phase 8, docs/aws-architecture.md): what the backend asks of its payment provider,
 * Stripe (stripe.ts), as an interface the routes and tests share. The provider holds the cards and
 * takes the money; the backend only opens its pages (Checkout to subscribe to Pro or Business or
 * save a card for Run, the customer portal to change the card, move Pro between monthly and
 * yearly, or cancel), makes each Business
 * account's own price as the owner invites it, changes it or ends it (business.ts), charges a OneProfile Run account's
 * saved card as each run starts and refunds a charged run that never started (runs.ts), makes and
 * ends the owner's promo codes and puts referral credits on a customer's balance (promotions.ts,
 * referrals.ts), and learns
 * what happened to a subscription from the provider's signed webhook, which alone writes an
 * account's SUBSCRIPTION item. Nothing the app says about a payment is ever believed.
 */

/** The plans with a price in the provider: Pro's, monthly and yearly. Run's runs are charged by amount, one payment a run. */
export const PRICED_PLANS = ["pro"] as const;
export type PricedPlan = (typeof PRICED_PLANS)[number];

/** How often a priced plan bills: each month, or each year, the same plan either way. */
export const INTERVALS = ["month", "year"] as const;
export type Interval = (typeof INTERVALS)[number];

export function isInterval(value: unknown): value is Interval {
  return typeof value === "string" && (INTERVALS as readonly string[]).includes(value);
}

/** Each priced plan's prices, by interval, found in the provider by these lookup keys (backend/scripts/stripe.ts makes them), never by an id written in code. */
export const PRICE_LOOKUP_KEYS: Readonly<Record<PricedPlan, Readonly<Record<Interval, string>>>> = { pro: { month: "oneprofile-pro-monthly-199", year: "oneprofile-pro-yearly-699" } };

/**
 * The lookup keys of each priced plan's prices before: archived by the setup script, so no checkout
 * is made of them, while the subscriptions on them stay as they are, still the plan's ($59.95 Pro's).
 */
export const RETIRED_PRICE_LOOKUP_KEYS: Readonly<Record<PricedPlan, readonly string[]>> = { pro: ["oneprofile-pro-monthly"] };

/**
 * What each plan with one price for all costs, in US cents: Pro a month, Run a run of one profile.
 * The terms of service's prices (legal/terms-of-service.md, section 4), which the setup script makes
 * the provider's. Business's is agreed per account, a price of its own (businessLookupKey).
 */
export const PLAN_PRICES_CENTS: Readonly<Record<"pro" | "run", number>> = { pro: 19900, run: 5000 };

/** What each priced plan costs a year, in US cents, billed yearly: the terms' (legal/terms-of-service.md, section 4). */
export const YEARLY_PRICES_CENTS: Readonly<Record<PricedPlan, number>> = { pro: 69900 };

/** What the priced plan `plan` costs each `interval`, in US cents. */
export function priceCents(plan: PricedPlan, interval: Interval): number {
  return interval === "year" ? YEARLY_PRICES_CENTS[plan] : PLAN_PRICES_CENTS[plan];
}

/** Run's product in the provider, which an on-session payment of a run names (backend/scripts/stripeSetup.ts makes it). */
export const RUN_PRODUCT = "oneprofile-run";

/** Business's product in the provider, which each invited account's own monthly price is of (backend/scripts/stripeSetup.ts makes it). */
export const BUSINESS_PRODUCT = "oneprofile-business";

/** The lookup key of the account's own Business price: moved to the new one each time its price changes. */
export function businessLookupKey(userId: string): string {
  return `oneprofile-business-${userId}`;
}

/** The subscription metadata that moves the account to Run once the subscription ends: the time it ends, as it was when the move was asked for (ISO 8601). */
export const RUN_FROM_METADATA = "oneprofile_run_from";

/** The plan a price's lookup key is for (its price now, or one before), or null for a price that isn't a priced plan's. */
export function planOfLookupKey(key: string | null | undefined): PricedPlan | null {
  return PRICED_PLANS.find((plan) => INTERVALS.some((interval) => PRICE_LOOKUP_KEYS[plan][interval] === key) || RETIRED_PRICE_LOOKUP_KEYS[plan].includes(key ?? "")) ?? null;
}

/** A subscription as the provider says it is now: what the webhook writes from, read again from its API for every event. */
export interface ProviderSubscription {
  id: string;
  customerId: string;
  /** The provider's own status (Stripe's: active, trialing, past_due, unpaid, canceled, incomplete, incomplete_expired, paused). */
  status: string;
  /** The plan its price is for, by the price's lookup key; null for a price that isn't a plan's. */
  plan: PlanId | null;
  /** How often its price bills (a month, a year); null for any other. */
  interval: Interval | null;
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
  /** Where a move to Run was asked for while it was on (RUN_FROM_METADATA): the time it was to end, when Run takes its place. */
  runFrom: string | null;
  /** The account its price was made for: a Business price's (its metadata's userId), each made for one invited account; null for any other. */
  priceAccount: string | null;
  /** What its renewals from the next one take off (ProviderDiscount); null with no discount, or none left for them. */
  discount: ProviderDiscount | null;
}

/**
 * A subscription's discount, a coupon on it (a promo code taken at checkout, or one the owner put
 * on it in Stripe's Dashboard), as it comes to on its renewals from the next one: a percent off (1
 * to 100), or an amount off in US cents; and `until`, the first renewal charged in full again, null
 * for a discount that never ends.
 */
export interface ProviderDiscount {
  percentOff: number | null;
  amountOffCents: number | null;
  until: string | null;
}

/** A webhook's event, its signature checked: which subscription, Checkout session and account it is about, for the handler to read them again. */
export interface WebhookEvent {
  id: string;
  type: string;
  /** When the provider made it, ISO 8601. */
  created: string;
  subscriptionId: string | null;
  customerId: string | null;
  /** Our user id, where the event carries it (a checkout's client_reference_id). */
  userId: string | null;
  /** For a Checkout session's event, the session and its mode (subscription, setup or payment). */
  sessionId?: string | null;
  mode?: string | null;
  /** For an invoice's event, the invoice. */
  invoiceId?: string | null;
}

/** An invoice as the provider has it now: whose, of which subscription, how it stands (draft, open, paid, ...), and its total and what was paid of it, in US cents. */
export interface ProviderInvoice {
  id: string;
  customerId: string | null;
  subscriptionId: string | null;
  status: string;
  totalCents: number;
  amountPaidCents: number;
}

/** The events the webhook acts on: each one reads the subscription or the Checkout session it is about again, from the provider. */
export const WEBHOOK_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  // A discount put on a subscription, changed, taken off or ended: what its renewals charge.
  "customer.discount.created",
  "customer.discount.updated",
  "customer.discount.deleted",
  // A renewal's invoice, a draft for an hour: the account's referral credits are put on it then.
  "invoice.created",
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

/** A Checkout session that saved a card for OneProfile Run (setup mode), as the provider has it now. */
export interface RunCardSession {
  id: string;
  customerId: string | null;
  /** The account it was made for (its client_reference_id). */
  userId: string | null;
  /** Whether it is complete and its card saved (its SetupIntent succeeded). */
  saved: boolean;
  /** The card it saved, once saved. */
  paymentMethodId: string | null;
}

/**
 * How a run's payment stands (one PaymentIntent a run): paid; refused by the card's bank (`code`,
 * Stripe's decline code, and `message`, the reason in words the customer may be told); held for
 * the customer to confirm with their bank (3-D Secure), which an off-session payment can't do;
 * still going (processing, or not yet confirmed); or cancelled.
 */
export type RunPayment =
  | { status: "succeeded" }
  | { status: "declined"; code: string; message: string }
  | { status: "needs_authentication" }
  | { status: "pending" }
  | { status: "canceled" };

/** A run's on-session payment (a Checkout session for the run alone), where its bank asked for the customer to confirm it. */
export interface RunConfirmation {
  sessionId: string;
  url: string;
  /** "open" until paid or expired; "complete" once paid. */
  status: "open" | "complete" | "expired";
  /** Its PaymentIntent, once it made one, and the card that paid it (saved for the runs after). */
  paymentIntentId: string | null;
  paymentMethodId: string | null;
}

/**
 * What a move of a Pro subscription to its price for `interval` comes to, made now as the portal's
 * settings make it (stripeSetup.ts): at once, a new billing period from now, invoiced then, the
 * unused part of the period paid for credited. In US cents, each as Stripe's preview of the move's
 * invoice says it, so the app shows what the portal's confirmation of it charges.
 */
export interface IntervalSwitchQuote {
  /** The interval it moves to. */
  interval: Interval;
  /** The new price's charge for its first period, from now (less any discount the subscription has). */
  priceCents: number;
  /** The credit for the unused part of the period paid for. */
  unusedCents: number;
  /** What is charged to the card at once: the charge less the credit, and less any credit on the balance; 0 where the credit covers it. */
  dueCents: number;
  /** What is left on the balance as credit for the charges after, where the credit is more than the charge. */
  creditCents: number;
  /** When the new period ends, and the subscription next renews (ISO 8601). */
  renewsAt: string;
  /** When the quote is for: the move made later credits a little less of the period paid for. */
  at: string;
}

export interface PaymentProvider {
  /** The provider's customer for an account, made for it (once: a retry within a day gets the same one) with its email, for receipts, and its user id. */
  createCustomer(account: { userId: string; email: string | null }): Promise<string>;
  /** Sets the customer's email, for receipts, to the account's as it changed (POST /account/email): one deleted already is no error. */
  updateCustomerEmail(customerId: string, email: string): Promise<void>;
  /** The customer's subscriptions that still bill or give access (active, trialing, past_due, unpaid), newest first. */
  liveSubscriptions(customerId: string): Promise<ProviderSubscription[]>;
  /**
   * Deletes the customer, as its account is deleted (DELETE /account): its cards and email go, and
   * any subscription it still has is cancelled; its payments, invoices and refunds stay, as the
   * provider keeps them. One deleted already is no error.
   */
  deleteCustomer(customerId: string): Promise<void>;
  /**
   * A Checkout page for the account `userId` (its client_reference_id) and the customer, coming
   * back to `successUrl` or `cancelUrl`: for Pro, subscribing to its price for `interval` (found by
   * its lookup key: monthly where none is given); for Business, to the account's own price (`priceId`, its invitation's); for Run, saving a
   * card for the runs to be charged on as they start (setup mode, no subscription). Any of the
   * customer's checkouts still open are closed first, so only one can be completed.
   */
  createCheckout(request: { userId: string; customerId: string; plan: PlanId; interval?: Interval; priceId?: string; successUrl: string; cancelUrl: string }): Promise<{ url: string }>;
  /**
   * A monthly price of `amountCents` on Business's product, made for the account `userId` alone (its
   * metadata says whose), its lookup key moved to it (businessLookupKey): the price id.
   */
  createBusinessPrice(request: { userId: string; amountCents: number }): Promise<string>;
  /** Archives the price `priceId`, so no checkout can be made of it: the subscriptions on it stay as they are. */
  archivePrice(priceId: string): Promise<void>;
  /** Moves the subscription `id` to the price `priceId` from its next billing period: nothing prorated, the period paid for as it was. */
  changeSubscriptionPrice(id: string, priceId: string): Promise<void>;
  /**
   * Ends the subscription `id`: at once (cancelled now, nothing prorated or refunded), or at its
   * paid period's end. Resolves to when it ends.
   */
  endSubscription(id: string, when: "now" | "period_end"): Promise<{ endsAt: string }>;
  /**
   * A customer portal session, returning to `returnUrl`: the card, the invoices, Pro between monthly
   * and yearly, cancelling Pro at the period's end and renewing it. With `switchTo`, it opens on
   * confirming the move of that Pro subscription's item to Pro's price for the interval.
   */
  createPortal(request: { customerId: string; returnUrl: string; switchTo?: { subscriptionId: string; itemId: string; interval: Interval } }): Promise<{ url: string }>;
  /** What moving the Pro subscription `subscriptionId`'s item `itemId` to Pro's price for `interval` comes to now, as the portal makes the move (IntervalSwitchQuote): nothing changed. */
  quoteIntervalSwitch(request: { customerId: string; subscriptionId: string; itemId: string; interval: Interval }): Promise<IntervalSwitchQuote>;
  /** The event `body` (the request's exact bytes) is, if `signature` is the provider's for it; SignatureInvalid otherwise. */
  verifyWebhook(body: Buffer, signature: string | undefined): Promise<WebhookEvent>;
  /** The subscription `id` as the provider has it now; null where it has none. */
  subscription(id: string): Promise<ProviderSubscription | null>;
  /** What the customer's subscription `subscriptionId` charges at its next renewal, in US cents, as the provider's preview of that invoice says: after its discount, and any credit on the balance. */
  nextChargeCents(request: { customerId: string; subscriptionId: string }): Promise<number>;
  /** The Checkout session `id` as the provider has it now, where it saved a card for Run (setup mode); null for none, or another kind. */
  runCardSession(id: string): Promise<RunCardSession | null>;
  /** Makes the card `paymentMethodId` the customer's default, which each run is charged on. */
  useCardForRuns(customerId: string, paymentMethodId: string): Promise<void>;
  /**
   * Sets the subscription `id` (Pro) to end at its period's end, nothing prorated or refunded, and
   * marks it to be followed by Run then (RUN_FROM_METADATA), as a move to Run asks.
   */
  moveToRunAtPeriodEnd(id: string): Promise<void>;
  /** Takes the move to Run off the subscription `id`, renewed since it was asked for. */
  dropRunMove(id: string): Promise<void>;
  /**
   * The payment of the run `runId` of the account's, for `amountCents` on the customer's default
   * card (or else its newest card), made but not confirmed: the same one however many times it is
   * asked within a day. "no_card" where the customer has no card.
   */
  prepareRunPayment(request: { userId: string; customerId: string; runId: string; amountCents: number }): Promise<{ paymentIntentId: string } | "no_card">;
  /** Confirms the run's payment off-session, as the customer isn't there to confirm it, where it isn't yet; and how it stands then. */
  confirmRunPayment(paymentIntentId: string): Promise<RunPayment>;
  /** How the run's payment stands, read alone. */
  runPayment(paymentIntentId: string): Promise<RunPayment>;
  /** Cancels a run's payment that didn't succeed, so nothing can charge it later; one cancelled, or paid, already is left as it is. */
  cancelRunPayment(paymentIntentId: string): Promise<void>;
  /**
   * A Checkout page paying for the run `runId` alone, on-session, where its bank asked the customer
   * to confirm it, open until `expiresAt` (ISO 8601), the card it is paid with saved for the runs
   * after: one a run, the same however many times it is asked within a day.
   */
  createRunConfirmation(request: { userId: string; customerId: string; runId: string; amountCents: number; expiresAt: string; successUrl: string; cancelUrl: string }): Promise<RunConfirmation>;
  /** The run's on-session payment as the provider has it now; null where it has none. */
  runConfirmation(sessionId: string): Promise<RunConfirmation | null>;
  /** Closes an on-session payment page that wasn't paid, so it can't be. */
  expireRunConfirmation(sessionId: string): Promise<void>;
  /** Refunds the run's payment in full, for `reason` (runs.ts's REFUND_REASONS): the same refund however many times it is asked. */
  refundRunPayment(request: { paymentIntentId: string; runId: string; reason: string }): Promise<{ refundId: string }>;
  /** The owner's promo codes (promotions.ts, PROMOTION_METADATA_KEY), newest first. */
  promotions(): Promise<ProviderPromotion[]>;
  /** The owner's promo code `code`, whatever its case: the active one, or else the newest; null for none. */
  promotionByCode(code: string): Promise<ProviderPromotion | null>;
  /** Makes a coupon of `request` and its promotion code; "code_taken" where an active promotion code is `code` already. */
  createPromotion(request: PromotionRequest): Promise<ProviderPromotion | "code_taken">;
  /** Ends the owner's promo code `id`, so no checkout or run takes it from now; null where it is no code of the owner's. */
  endPromotion(id: string): Promise<ProviderPromotion | null>;
  /** The fingerprints of the cards the customer has saved, which are the same for the same card on any customer. */
  cardFingerprints(customerId: string): Promise<string[]>;
  /** The invoice `id` as the provider has it now; null where it has none. */
  invoice(id: string): Promise<ProviderInvoice | null>;
  /** Puts `cents` of referral credit on the customer's balance for the invoice `invoiceId`, which takes it once it is finalized: once, however many times it is asked. Resolves to the balance transaction's id. */
  creditCustomer(request: { customerId: string; cents: number; invoiceId: string }): Promise<string>;
}

/** Whether a SUBSCRIPTION item gives access at `now`: paid, past due (in or out of its grace: it can still be paid), or cancelled with its period running. */
export function stillOn(item: Pick<SubscriptionItem, "status" | "currentPeriodEnd"> | null, now: Date): boolean {
  if (!item) return false;
  if (item.status === "ACTIVE" || item.status === "PAST_DUE") return true;
  return item.status === "CANCELLED" && now.getTime() < Date.parse(item.currentPeriodEnd ?? "");
}

/** A SUBSCRIPTION item for OneProfile Run, as of the event made at `eventAt`: a card saved for its runs, nothing recurring, so on until the account moves to Pro. */
export function runItem(eventAt: string): SubscriptionItem {
  return { provider: "stripe", plan: RUN_PLAN, status: "ACTIVE", cancelAtPeriodEnd: false, lastEventAt: eventAt };
}

/** How much earlier than its move's time a subscription may end and still be followed by Run: Stripe ends one at its period's end, give or take its own processing. */
const RUN_FROM_SLACK_MS = 60_000;

/**
 * The account's SUBSCRIPTION item for `subscription` as the provider has it now, from the item
 * there was (`previous`), for an event made at `eventAt`; or null to leave it as it is.
 *
 * - active (or trialing): ACTIVE, renewing at `currentPeriodEnd`, with its discount on its renewals
 *   (`discount`, null for none) and what the next charges (`nextChargeCents`, the caller's,
 *   read from the provider for a discounted one); or CANCELLED, on until it ends, when it is set
 *   to end there rather than renew; and where a move to Run set it so (`runFrom` its end),
 *   followed by Run then (`followedBy`);
 * - past_due: PAST_DUE, its grace counted from the first failed payment (`pastDueSince`, kept from
 *   the item while it stays past due, else this event's time);
 * - canceled: CANCELLED, on until it ended (the period's end, for one cancelled at it); or, where it
 *   ended at the time a move to Run set, OneProfile Run (runItem);
 * - unpaid, paused: EXPIRED (no access);
 * - incomplete (its first payment not made yet): nothing changes, so a trial keeps running;
 *   incomplete_expired: EXPIRED if it is the item's subscription, otherwise nothing changes.
 *
 * Another subscription than the item's doesn't replace one still on, unless it is on itself (a
 * new one bought after the other ended): a late event about an old one changes nothing.
 */
export function subscriptionItemFor(subscription: ProviderSubscription, previous: SubscriptionItem | null, eventAt: string, now: Date, nextChargeCents: number | null = null): SubscriptionItem | null {
  if (!isPlan(subscription.plan)) throw new Error(`Subscription ${subscription.id}'s price isn't a plan's (no known lookup key)`);
  const base = {
    provider: "stripe",
    providerSubscriptionId: subscription.id,
    plan: subscription.plan,
    ...(subscription.interval ? { interval: subscription.interval } : {}),
    ...(subscription.currentPeriodEnd ? { currentPeriodEnd: subscription.currentPeriodEnd } : {}),
    cancelAtPeriodEnd: false,
    lastEventAt: eventAt,
  };
  const same = previous?.providerSubscriptionId === subscription.id;
  const runFrom = subscription.runFrom ? Date.parse(subscription.runFrom) : Number.NaN;
  let next: SubscriptionItem | null;
  switch (subscription.status) {
    case "active":
    case "trialing":
      next = subscription.cancelsAt
        ? { ...base, status: "CANCELLED", currentPeriodEnd: subscription.cancelsAt, cancelAtPeriodEnd: true, ...(Date.parse(subscription.cancelsAt) === runFrom ? { followedBy: RUN_PLAN } : {}) }
        : { ...base, status: "ACTIVE", discount: subscription.discount, ...(nextChargeCents !== null ? { nextChargeCents } : {}) };
      break;
    case "past_due":
      next = { ...base, status: "PAST_DUE", cancelAtPeriodEnd: subscription.cancelsAt !== null, pastDueSince: same && previous?.status === "PAST_DUE" && previous.pastDueSince ? previous.pastDueSince : eventAt };
      break;
    case "canceled": {
      const ended = subscription.endedAt ?? subscription.currentPeriodEnd;
      // Ended when the move to Run said: Run from then on, its card saved when the move was asked for.
      if (ended && Date.parse(ended) >= runFrom - RUN_FROM_SLACK_MS) {
        next = runItem(eventAt);
        break;
      }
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

/** Whether the subscription's next renewal is discounted and comes: on (active or trialing), not set to end, with a discount on it. Its charge is worth reading then. */
export function discountedRenewal(subscription: ProviderSubscription): boolean {
  return !!subscription.discount && (subscription.status === "active" || subscription.status === "trialing") && !subscription.cancelsAt;
}

/** A provider's time (seconds since 1970) as the API writes times; null for none. */
export function providerTime(seconds: number | null | undefined): string | null {
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0 ? timestamp(new Date(seconds * 1000)) : null;
}
