import Stripe from "stripe";
import { timestamp } from "./http.ts";
import { BUSINESS_PRODUCT, businessLookupKey, type Interval, type IntervalSwitchQuote, isInterval, LIVE_STATUSES, type PaymentProvider, PLAN_PRICES_CENTS, planOfLookupKey, PRICE_LOOKUP_KEYS, type PricedPlan, type ProviderDiscount, type ProviderSubscription, providerTime, RUN_FROM_METADATA, RUN_PRODUCT, type RunConfirmation, type RunPayment, SignatureInvalid, type WebhookEvent } from "./payments.ts";
import { BUSINESS_PLAN, isPlan, RUN_PLAN } from "./plans.ts";
import { PROMOTION_METADATA_KEY, type ProviderPromotion } from "./promotions.ts";
import { cachedSecret } from "./secrets.ts";

/**
 * The payment provider, Stripe (docs/aws-architecture.md, "Phase 8"), through its own SDK at the
 * API version it is pinned to, which the webhook endpoint is made with too (backend/scripts/stripe.ts),
 * so every object it sends has the shapes this reads. Its secret key and the endpoint's signing
 * secret are read from Secrets Manager as the functions run (STRIPE_SECRET_KEY_NAME,
 * PAYMENT_WEBHOOK_SECRET_ARN), each by the functions granted it alone.
 */

/** The Stripe API version every call and event is in: the SDK's own. */
export const STRIPE_API_VERSION = Stripe.API_VERSION;

/** How long Stripe-Signature's time may be from now: Stripe's own default, against a replay of a captured request. */
export const SIGNATURE_TOLERANCE_SECONDS = 300;

/** The metadata key the customer portal's settings are found by, and their value: the setup script makes them. */
export const PORTAL_METADATA_KEY = "oneprofile_portal";
export const PORTAL_SETTINGS = "manage";

/** Tags this integration's Checkout sessions in Stripe's Dashboard. */
const INTEGRATION_IDENTIFIER = "oneprofile_app_subscribe_kqzvmtrw";

/** A Stripe client for `key`: a few retries for a call that failed on something passing, and a time limit inside the function's own. */
export function stripeClient(key: string): Stripe {
  return new Stripe(key, { maxNetworkRetries: 2, timeout: 6000, appInfo: { name: "OneProfile backend" } });
}

/** What a subscription is read with, expanded: its discounts' coupons (under `data.` for a list's). */
const DISCOUNTS_EXPANDED = "discounts.source.coupon";

/** `subscription` (its discounts' coupons expanded) as the backend reads it. */
export function providerSubscriptionOf(subscription: Stripe.Subscription): ProviderSubscription {
  const item = subscription.items.data[0];
  const price = item?.price;
  const plan = planOfLookupKey(price?.lookup_key) ?? (isPlan(price?.metadata?.plan) ? price.metadata.plan : null);
  const periodEnd = providerTime(item?.current_period_end);
  const recurring = price?.recurring;
  const interval = recurring?.interval_count === 1 && isInterval(recurring.interval) ? recurring.interval : null;
  return {
    id: subscription.id,
    customerId: typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id,
    status: subscription.status,
    plan,
    interval,
    currentPeriodEnd: periodEnd,
    cancelsAt: providerTime(subscription.cancel_at) ?? (subscription.cancel_at_period_end ? periodEnd : null),
    endedAt: providerTime(subscription.ended_at),
    userId: subscription.metadata?.userId || null,
    itemId: item?.id ?? null,
    runFrom: subscription.metadata?.[RUN_FROM_METADATA] || null,
    priceAccount: plan === BUSINESS_PLAN ? price?.metadata?.userId || null : null,
    discount: interval && item ? discountOf(subscription, item, interval) : null,
  };
}

/**
 * What the subscription's renewals take off from the next one (ProviderDiscount), as its first
 * discount's coupon says, as Stripe applies one (a test clock's renewals showed it): a coupon used
 * once, still on it (Stripe takes one off as an invoice uses it), until the renewal after the next;
 * a repeating one, on each renewal before its end, so until the first from its end on (one at its
 * end, as a checkout's coupon's last month ends, is charged in full); and a forever one, for good.
 * Null with none, a discount of another currency's, or none left for the next renewal.
 */
function discountOf(subscription: Stripe.Subscription, item: Stripe.SubscriptionItem, interval: Interval): ProviderDiscount | null {
  const discount = (subscription.discounts ?? []).find((each): each is Stripe.Discount => typeof each === "object" && typeof each.source?.coupon === "object" && each.source.coupon !== null);
  const coupon = discount?.source.coupon as Stripe.Coupon | undefined;
  if (!discount || !coupon || !item.current_period_end) return null;
  const amountOffCents = coupon.amount_off !== null && coupon.currency === "usd" ? coupon.amount_off : null;
  if (coupon.percent_off === null && amountOffCents === null) return null;
  const anchor = new Date((subscription.billing_cycle_anchor || item.current_period_end) * 1000);
  const next = new Date(item.current_period_end * 1000);
  let until: Date | null = null;
  if (coupon.duration === "once") until = renewalAfter(next, interval, anchor);
  else if (coupon.duration === "repeating") {
    const end = (discount.end ?? 0) * 1000;
    until = next;
    // A hundred years of renewals at most: no coupon repeats longer.
    for (let renewals = 0; until.getTime() < end && renewals < 1200; renewals++) until = renewalAfter(until, interval, anchor);
  }
  if (until && until.getTime() <= next.getTime()) return null;
  return { percentOff: coupon.percent_off, amountOffCents, until: until ? timestamp(until) : null };
}

/**
 * The renewal an `interval` after the renewal `at`, as Stripe bills: on the billing cycle anchor's
 * day of the month (or the month's last, where it has fewer days) and time of day, in UTC.
 */
export function renewalAfter(at: Date, interval: Interval, anchor: Date): Date {
  const year = at.getUTCFullYear() + (interval === "year" ? 1 : 0);
  const month = at.getUTCMonth() + (interval === "month" ? 1 : 0);
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(anchor.getUTCDate(), last), anchor.getUTCHours(), anchor.getUTCMinutes(), anchor.getUTCSeconds()));
}

const idOf = (value: string | { id: string } | null | undefined): string | null => (typeof value === "string" ? value : (value?.id ?? null));

/** What `event` is about: its subscription and customer, and our user id where it says (a checkout's client_reference_id). */
export function webhookEventOf(event: Stripe.Event): WebhookEvent {
  const base = { id: event.id, type: event.type, created: providerTime(event.created) ?? new Date(0).toISOString() };
  const object = event.data.object as unknown as Record<string, unknown>;
  if (event.type.startsWith("checkout.session.")) {
    const session = object as unknown as Stripe.Checkout.Session;
    return { ...base, subscriptionId: session.mode === "subscription" ? idOf(session.subscription) : null, customerId: idOf(session.customer), userId: session.client_reference_id || null, sessionId: session.id, mode: session.mode };
  }
  if (event.type.startsWith("customer.subscription.")) {
    const subscription = object as unknown as Stripe.Subscription;
    return { ...base, subscriptionId: subscription.id, customerId: idOf(subscription.customer), userId: subscription.metadata?.userId || null };
  }
  if (event.type.startsWith("customer.discount.")) {
    // A subscription's discount (a customer's own has none): its subscription is what changed.
    const discount = object as unknown as Stripe.Discount;
    return { ...base, subscriptionId: discount.subscription ?? null, customerId: idOf(discount.customer), userId: null };
  }
  if (event.type.startsWith("invoice.")) {
    const invoice = object as unknown as Stripe.Invoice;
    return { ...base, subscriptionId: idOf(invoice.parent?.subscription_details?.subscription), customerId: idOf(invoice.customer), userId: null, invoiceId: invoice.id ?? null };
  }
  return { ...base, subscriptionId: null, customerId: null, userId: null };
}

/** The metadata of a balance transaction that put referral credits on a customer's balance: the invoice they were for. */
export const CREDIT_METADATA_KEY = "oneprofile_credit_invoice";

/** `code` (its coupon expanded) as the backend reads a promo code; null for one that isn't the owner's, or gives nothing it knows. */
export function promotionOf(code: Stripe.PromotionCode): ProviderPromotion | null {
  const coupon = code.promotion?.coupon;
  if (code.metadata?.[PROMOTION_METADATA_KEY] !== "true" || !coupon || typeof coupon === "string") return null;
  if (coupon.percent_off === null && (coupon.amount_off === null || coupon.currency !== "usd")) return null;
  return {
    id: code.id,
    code: code.code.toUpperCase(),
    couponId: coupon.id,
    percentOff: coupon.percent_off ?? null,
    amountOffCents: coupon.percent_off === null ? coupon.amount_off : null,
    duration: coupon.duration === "once" ? "once" : coupon.duration === "repeating" ? "repeating" : "forever",
    months: coupon.duration === "repeating" ? (coupon.duration_in_months ?? null) : null,
    expiresAt: providerTime(code.expires_at),
    maxRedemptions: code.max_redemptions ?? null,
    timesRedeemed: code.times_redeemed,
    active: code.active,
    createdAt: providerTime(code.created) ?? timestamp(new Date(0)),
  };
}

export interface StripeOptions {
  /** The secret key (sk_ or rk_), read when a call needs it. */
  apiKey: () => Promise<string>;
  /** The webhook endpoint's signing secret (whsec_), for the webhook alone. */
  webhookSecret?: () => Promise<string>;
  /** Makes the client for a key: Stripe's, or a test's stand-in. */
  client?: (key: string) => Stripe;
}

/** The PaymentProvider that is Stripe. */
export function stripeProvider(options: StripeOptions): PaymentProvider {
  const make = options.client ?? stripeClient;
  // One client a key, made again only when the key is rolled.
  let made: { key: string; client: Stripe } | undefined;
  const stripe = async () => {
    const key = await options.apiKey();
    if (made?.key !== key) made = { key, client: make(key) };
    return made.client;
  };
  // The portal's settings, by their metadata, found once a container.
  let portal: Promise<string> | undefined;
  const portalSettings = () => {
    portal ??= (async () => {
      for await (const configuration of (await stripe()).billingPortal.configurations.list({ active: true, limit: 100 })) {
        if (configuration.metadata?.[PORTAL_METADATA_KEY] === PORTAL_SETTINGS) return configuration.id;
      }
      throw new Error(`Stripe has no customer portal settings "${PORTAL_SETTINGS}": run backend/scripts/stripe.ts setup (docs/deployment.md)`);
    })().catch((err: unknown) => {
      portal = undefined;
      throw err;
    });
    return portal;
  };
  const priceOf = async (plan: PricedPlan, interval: Interval) => {
    const key = PRICE_LOOKUP_KEYS[plan][interval];
    const { data } = await (await stripe()).prices.list({ lookup_keys: [key], active: true, limit: 1 });
    if (!data[0]) throw new Error(`Stripe has no active price with the lookup key ${key}: run backend/scripts/stripe.ts setup (docs/deployment.md)`);
    return data[0];
  };
  /** Closes the customer's open checkouts (another click, a tab left open): only the one made next can be completed. */
  const closeOpen = async (client: Stripe, customerId: string) => {
    for (const open of (await client.checkout.sessions.list({ customer: customerId, status: "open", limit: 20 })).data) {
      try {
        await client.checkout.sessions.expire(open.id);
      } catch (err) {
        // Completed or expired meanwhile: closed anyway.
        if (!(err instanceof Stripe.errors.StripeInvalidRequestError)) throw err;
      }
    }
  };
  /** The card a run is charged on: the customer's default, or else its newest card; null for none. */
  const cardOf = async (client: Stripe, customer: Stripe.Customer) => {
    const chosen = customer.invoice_settings?.default_payment_method;
    if (chosen && typeof chosen !== "string" && chosen.type === "card") return chosen.id;
    const [newest] = (await client.customers.listPaymentMethods(customer.id, { type: "card", limit: 1 })).data;
    return newest?.id ?? null;
  };

  return {
    async createCustomer({ userId, email }) {
      // The same account asking twice at once, or again after a write that failed, gets the same customer.
      const customer = await (await stripe()).customers.create(
        { ...(email ? { email } : {}), description: "OneProfile account", metadata: { userId } },
        { idempotencyKey: `oneprofile-customer-${userId}` },
      );
      return customer.id;
    },
    async updateCustomerEmail(customerId, email) {
      try {
        await (await stripe()).customers.update(customerId, { email });
      } catch (err) {
        // Deleted already: its account is being deleted.
        if (!(err instanceof Stripe.errors.StripeInvalidRequestError) || err.code !== "resource_missing") throw err;
      }
    },
    async liveSubscriptions(customerId) {
      const { data } = await (await stripe()).subscriptions.list({ customer: customerId, status: "all", limit: 20, expand: [`data.${DISCOUNTS_EXPANDED}`] });
      return data.filter((subscription) => LIVE_STATUSES.has(subscription.status)).map(providerSubscriptionOf);
    },
    async deleteCustomer(customerId) {
      try {
        await (await stripe()).customers.del(customerId);
      } catch (err) {
        // Deleted already, by a deletion that stopped part way.
        if (!(err instanceof Stripe.errors.StripeInvalidRequestError) || err.code !== "resource_missing") throw err;
      }
    },
    async createCheckout({ userId, customerId, plan, interval = "month", priceId, successUrl, cancelUrl }) {
      const client = await stripe();
      const metadata = { userId, plan };
      await closeOpen(client, customerId);
      // Stripe the payment processor, as the terms say, not the merchant of record (Managed
      // Payments, which a new Stripe account turns on by default, and which refuses setup mode):
      // that is the captain's later choice.
      const common = { customer: customerId, client_reference_id: userId, metadata, success_url: successUrl, cancel_url: cancelUrl, managed_payments: { enabled: false }, integration_identifier: INTEGRATION_IDENTIFIER };
      const session =
        plan === RUN_PLAN
          ? // Run: a card saved for its runs, each charged on it as it starts; nothing charged now, and nothing recurring.
            await client.checkout.sessions.create({
              ...common,
              mode: "setup",
              // A card, charged off-session as each run starts: not Link, whose bank payments settle in days.
              allowed_payment_method_types: ["card"],
              wallet_options: { link: { display: "never" } },
              setup_intent_data: { metadata, description: "OneProfile Run: the card each run is charged on as it starts" },
              custom_text: { submit: { message: `Nothing is charged now. OneProfile Run charges this card ${dollars(PLAN_PRICES_CENTS.run)} per profile each time you start a run, before the run starts.` } },
            })
          : await client.checkout.sessions.create({
              ...common,
              mode: "subscription",
              // Business: the account's own price, as its invitation says; Pro: its monthly or yearly price, by its lookup key.
              line_items: [{ price: plan === BUSINESS_PLAN ? businessPrice(priceId) : (await priceOf(plan as PricedPlan, interval)).id, quantity: 1 }],
              subscription_data: { metadata },
              // The owner's promo codes (promotions.ts), which Stripe takes off the subscription as its coupon says.
              allow_promotion_codes: true,
            });
      if (!session.url) throw new Error("Stripe made a Checkout session with no URL");
      return { url: session.url };
    },
    async createBusinessPrice({ userId, amountCents }) {
      const price = await (await stripe()).prices.create({
        product: BUSINESS_PRODUCT,
        currency: "usd",
        unit_amount: amountCents,
        recurring: { interval: "month", interval_count: 1 },
        lookup_key: businessLookupKey(userId),
        transfer_lookup_key: true,
        // Whose it is: the webhook writes a Business subscription only for the account its price was made for.
        metadata: { plan: BUSINESS_PLAN, userId },
        nickname: "OneProfile Business, monthly",
      });
      return price.id;
    },
    async archivePrice(priceId) {
      await (await stripe()).prices.update(priceId, { active: false });
    },
    async changeSubscriptionPrice(id, priceId) {
      const client = await stripe();
      const item = (await client.subscriptions.retrieve(id)).items.data[0];
      if (!item) throw new Error(`Subscription ${id} has no item to change the price of`);
      await client.subscriptions.update(id, { items: [{ id: item.id, price: priceId }], proration_behavior: "none" });
    },
    async endSubscription(id, when) {
      const client = await stripe();
      const ended = (subscription: Stripe.Subscription) => ({ endsAt: providerTime(subscription.ended_at ?? subscription.canceled_at) ?? timestamp(new Date()) });
      const current = await client.subscriptions.retrieve(id);
      // Over already (its webhook's event on its way): when it ended.
      if (current.status === "canceled" || current.status === "incomplete_expired") return ended(current);
      if (when === "now") return ended(await client.subscriptions.cancel(id, { prorate: false, invoice_now: false }));
      const updated = await client.subscriptions.update(id, { cancel_at_period_end: true, proration_behavior: "none" });
      const end = providerTime(updated.cancel_at) ?? providerTime(updated.items.data[0]?.current_period_end);
      if (!end) throw new Error(`Subscription ${id} has no period end to end at`);
      return { endsAt: end };
    },
    async createPortal({ customerId, returnUrl, switchTo }) {
      const client = await stripe();
      // A move between monthly and yearly: the portal's confirmation of it, with what it charges or credits now (the settings' proration).
      const flow = switchTo
        ? {
            flow_data: {
              type: "subscription_update_confirm" as const,
              subscription_update_confirm: { subscription: switchTo.subscriptionId, items: [{ id: switchTo.itemId, price: (await priceOf("pro", switchTo.interval)).id, quantity: 1 }] },
              after_completion: { type: "redirect" as const, redirect: { return_url: returnUrl } },
            },
          }
        : {};
      const session = await client.billingPortal.sessions.create({ customer: customerId, return_url: returnUrl, configuration: await portalSettings(), ...flow });
      return { url: session.url };
    },
    async quoteIntervalSwitch({ customerId, subscriptionId, itemId, interval }) {
      const client = await stripe();
      // The move as the portal's settings make it (stripeSetup.ts), previewed: at once, a new period from now, the unused part credited.
      const preview = await client.invoices.createPreview({
        customer: customerId,
        subscription: subscriptionId,
        subscription_details: { items: [{ id: itemId, price: (await priceOf("pro", interval)).id, quantity: 1 }], proration_behavior: "always_invoice", billing_cycle_anchor: { type: "now" } },
      });
      return switchQuoteOf(preview, interval);
    },
    async verifyWebhook(body, signature) {
      if (!options.webhookSecret) throw new Error("This function isn't given the webhook's signing secret");
      if (!signature) throw new SignatureInvalid("No Stripe-Signature");
      const secret = await options.webhookSecret();
      // The stack's placeholder, until Stripe's secret is put in it: no signature can match it.
      if (!secret.startsWith("whsec_")) throw new SignatureInvalid("The webhook's signing secret isn't Stripe's yet (docs/deployment.md, section 9)");
      let event: Stripe.Event;
      try {
        // Checked before anything else is read: a forged request costs no call of the secret key's.
        event = Stripe.webhooks.constructEvent(body, signature, secret, SIGNATURE_TOLERANCE_SECONDS);
      } catch (err) {
        // Its first sentence: the rest is the SDK's advice for a developer.
        if (err instanceof Stripe.errors.StripeSignatureVerificationError) throw new SignatureInvalid(err.message.replace(/\.\s[\s\S]*$/, ""));
        throw err;
      }
      return webhookEventOf(event);
    },
    async subscription(id) {
      try {
        return providerSubscriptionOf(await (await stripe()).subscriptions.retrieve(id, { expand: [DISCOUNTS_EXPANDED] }));
      } catch (err) {
        if (missing(err)) return null;
        throw err;
      }
    },
    async nextChargeCents({ customerId, subscriptionId }) {
      // The next renewal's invoice, previewed: its discount taken off, and the balance's credit.
      return (await (await stripe()).invoices.createPreview({ customer: customerId, subscription: subscriptionId })).amount_due;
    },
    async runCardSession(id) {
      let session: Stripe.Checkout.Session;
      try {
        session = await (await stripe()).checkout.sessions.retrieve(id, { expand: ["setup_intent"] });
      } catch (err) {
        if (missing(err)) return null;
        throw err;
      }
      if (session.mode !== "setup") return null;
      const intent = typeof session.setup_intent === "string" ? null : session.setup_intent;
      const saved = session.status === "complete" && intent?.status === "succeeded";
      return { id: session.id, customerId: idOf(session.customer), userId: session.client_reference_id || null, saved, paymentMethodId: saved ? idOf(intent?.payment_method) : null };
    },
    async useCardForRuns(customerId, paymentMethodId) {
      await (await stripe()).customers.update(customerId, { invoice_settings: { default_payment_method: paymentMethodId } });
    },
    async moveToRunAtPeriodEnd(id) {
      const client = await stripe();
      const subscription = await client.subscriptions.retrieve(id);
      // Ending already (cancelled in the portal, which sets cancel_at), then; otherwise at its period's end. Nothing prorated or refunded.
      const end = providerTime(subscription.cancel_at) ?? providerTime(subscription.items.data[0]?.current_period_end);
      if (!end) throw new Error(`Subscription ${id} has no period end to move to Run at`);
      await client.subscriptions.update(id, { ...(subscription.cancel_at ? {} : { cancel_at_period_end: true }), proration_behavior: "none", metadata: { [RUN_FROM_METADATA]: end } });
    },
    async dropRunMove(id) {
      await (await stripe()).subscriptions.update(id, { metadata: { [RUN_FROM_METADATA]: "" } });
    },
    async prepareRunPayment({ userId, customerId, runId, amountCents }) {
      const client = await stripe();
      const customer = await client.customers.retrieve(customerId, { expand: ["invoice_settings.default_payment_method"] });
      if (customer.deleted) throw new Error(`Stripe customer ${customerId} was deleted`);
      const card = await cardOf(client, customer);
      if (!card) return "no_card";
      // Made, not confirmed, so the run's record has its id before any money moves; the same one however many times it is asked within a day.
      const intent = await client.paymentIntents.create(
        {
          amount: amountCents,
          currency: "usd",
          customer: customerId,
          payment_method: card,
          allowed_payment_method_types: ["card"],
          description: "OneProfile Run: one run",
          metadata: { userId, runId },
          ...(customer.email ? { receipt_email: customer.email } : {}),
        },
        { idempotencyKey: `oneprofile-run-${userId}-${runId}` },
      );
      return { paymentIntentId: intent.id };
    },
    async confirmRunPayment(paymentIntentId) {
      const client = await stripe();
      let intent: Stripe.PaymentIntent = await client.paymentIntents.retrieve(paymentIntentId);
      if (intent.status === "requires_confirmation") {
        try {
          // Off-session: the customer isn't there to confirm it, so a bank that asks them to fails it (authentication_required).
          intent = await client.paymentIntents.confirm(paymentIntentId, { off_session: true }, { idempotencyKey: `${paymentIntentId}-confirm` });
        } catch (err) {
          if (!(err instanceof Stripe.errors.StripeCardError)) throw err;
          intent = err.payment_intent ?? (await client.paymentIntents.retrieve(paymentIntentId));
        }
      }
      return paymentOf(intent);
    },
    async runPayment(paymentIntentId) {
      return paymentOf(await (await stripe()).paymentIntents.retrieve(paymentIntentId));
    },
    async cancelRunPayment(paymentIntentId) {
      const client = await stripe();
      const intent = await client.paymentIntents.retrieve(paymentIntentId);
      if (intent.status === "succeeded" || intent.status === "canceled") return;
      try {
        await client.paymentIntents.cancel(paymentIntentId, { cancellation_reason: "abandoned" });
      } catch (err) {
        // Paid or cancelled meanwhile: the caller reads it again.
        if (!(err instanceof Stripe.errors.StripeInvalidRequestError)) throw err;
      }
    },
    async createRunConfirmation({ userId, customerId, runId, amountCents, expiresAt, successUrl, cancelUrl }) {
      const client = await stripe();
      const metadata = { userId, runId, purpose: "run" };
      const session = await client.checkout.sessions.create(
        {
          mode: "payment",
          customer: customerId,
          client_reference_id: userId,
          line_items: [{ price_data: { currency: "usd", product: RUN_PRODUCT, unit_amount: amountCents }, quantity: 1 }],
          allowed_payment_method_types: ["card"],
          wallet_options: { link: { display: "never" } },
          // Saved for the runs after: confirmed with its bank now, it can be charged off-session then.
          payment_intent_data: { setup_future_usage: "off_session", description: "OneProfile Run: one run", metadata },
          metadata,
          expires_at: Math.floor(Date.parse(expiresAt) / 1000),
          custom_text: { submit: { message: "Your bank asked you to confirm this run's payment. Once it's paid, go back to OneProfile and start the run again: it starts on this payment." } },
          success_url: successUrl,
          cancel_url: cancelUrl,
          managed_payments: { enabled: false },
          integration_identifier: INTEGRATION_IDENTIFIER,
        },
        // One page a run: a retry of the request (after a timeout) gets the same one.
        { idempotencyKey: `oneprofile-run-confirm-${userId}-${runId}` },
      );
      return confirmationOf(session);
    },
    async runConfirmation(sessionId) {
      try {
        return confirmationOf(await (await stripe()).checkout.sessions.retrieve(sessionId, { expand: ["payment_intent"] }));
      } catch (err) {
        if (missing(err)) return null;
        throw err;
      }
    },
    async expireRunConfirmation(sessionId) {
      try {
        await (await stripe()).checkout.sessions.expire(sessionId);
      } catch (err) {
        // Paid or expired meanwhile: the caller reads it again.
        if (!(err instanceof Stripe.errors.StripeInvalidRequestError)) throw err;
      }
    },
    async refundRunPayment({ paymentIntentId, runId, reason }) {
      const client = await stripe();
      try {
        const refund = await client.refunds.create({ payment_intent: paymentIntentId, reason: "requested_by_customer", metadata: { runId, why: reason } }, { idempotencyKey: `oneprofile-run-refund-${paymentIntentId}` });
        return { refundId: refund.id };
      } catch (err) {
        // Refunded already, by a request whose answer was lost more than a day ago: that refund.
        if (!(err instanceof Stripe.errors.StripeInvalidRequestError) || err.code !== "charge_already_refunded") throw err;
        const [refund] = (await client.refunds.list({ payment_intent: paymentIntentId, limit: 1 })).data;
        if (!refund) throw err;
        return { refundId: refund.id };
      }
    },
    async promotions() {
      const found: ProviderPromotion[] = [];
      // The newest thousand: more than the owner makes.
      for await (const code of (await stripe()).promotionCodes.list({ limit: 100, expand: ["data.promotion.coupon"] })) {
        const promotion = promotionOf(code);
        if (promotion) found.push(promotion);
        if (found.length >= 1000) break;
      }
      return found;
    },
    async promotionByCode(code) {
      // Stripe's `code` is matched whatever its case.
      const { data } = await (await stripe()).promotionCodes.list({ code, limit: 20, expand: ["data.promotion.coupon"] });
      const ours = data.flatMap((found) => promotionOf(found) ?? []).filter((promotion) => promotion.code === code.toUpperCase());
      return ours.find((promotion) => promotion.active) ?? ours[0] ?? null;
    },
    async createPromotion({ code, percentOff, amountOffCents, duration, months, expiresAt, maxRedemptions }) {
      const client = await stripe();
      const metadata = { [PROMOTION_METADATA_KEY]: "true" };
      // Stripe's codes are unique among the active ones, whoever's: none made of a code that is.
      if ((await client.promotionCodes.list({ code, active: true, limit: 1 })).data.length) return "code_taken";
      const coupon = await client.coupons.create({
        ...(percentOff !== null ? { percent_off: percentOff } : { amount_off: amountOffCents ?? 0, currency: "usd" }),
        duration,
        ...(duration === "repeating" ? { duration_in_months: months ?? 1 } : {}),
        // What Checkout and the invoices show it as.
        name: code,
        metadata,
      });
      let made: Stripe.PromotionCode;
      try {
        made = await client.promotionCodes.create({
          promotion: { type: "coupon", coupon: coupon.id },
          code,
          ...(expiresAt ? { expires_at: Math.floor(Date.parse(expiresAt) / 1000) } : {}),
          ...(maxRedemptions !== null ? { max_redemptions: maxRedemptions } : {}),
          metadata,
          expand: ["promotion.coupon"],
        });
      } catch (err) {
        // Its code taken a moment ago: the coupon made for it goes.
        await client.coupons.del(coupon.id).catch(() => undefined);
        if (err instanceof Stripe.errors.StripeInvalidRequestError && /already exists/i.test(err.message)) return "code_taken";
        throw err;
      }
      const promotion = promotionOf(made);
      if (!promotion) throw new Error(`Stripe made promotion code ${made.id} without its coupon`);
      return promotion;
    },
    async endPromotion(id) {
      const client = await stripe();
      let found: Stripe.PromotionCode;
      try {
        found = await client.promotionCodes.retrieve(id, { expand: ["promotion.coupon"] });
      } catch (err) {
        if (missing(err)) return null;
        throw err;
      }
      if (!promotionOf(found)) return null;
      return found.active ? promotionOf(await client.promotionCodes.update(id, { active: false, expand: ["promotion.coupon"] })) : promotionOf(found);
    },
    async cardFingerprints(customerId) {
      const fingerprints: string[] = [];
      for await (const method of (await stripe()).customers.listPaymentMethods(customerId, { type: "card", limit: 100 })) {
        if (method.card?.fingerprint) fingerprints.push(method.card.fingerprint);
      }
      return fingerprints;
    },
    async invoice(id) {
      let invoice: Stripe.Invoice;
      try {
        invoice = await (await stripe()).invoices.retrieve(id);
      } catch (err) {
        if (missing(err)) return null;
        throw err;
      }
      return { id, customerId: idOf(invoice.customer), subscriptionId: idOf(invoice.parent?.subscription_details?.subscription), status: invoice.status ?? "draft", totalCents: invoice.total, amountPaidCents: invoice.amount_paid };
    },
    async creditCustomer({ customerId, cents, invoiceId }) {
      const client = await stripe();
      // Put there already, by a delivery whose answer was lost (more than a day ago, when its idempotency key is gone): that one.
      for (const transaction of (await client.customers.listBalanceTransactions(customerId, { limit: 100 })).data) {
        if (transaction.metadata?.[CREDIT_METADATA_KEY] === invoiceId) return transaction.id;
      }
      const transaction = await client.customers.createBalanceTransaction(
        customerId,
        // Negative: a credit, which the invoice takes once it is finalized.
        { amount: -cents, currency: "usd", description: "OneProfile referral credit", metadata: { [CREDIT_METADATA_KEY]: invoiceId } },
        { idempotencyKey: `oneprofile-credit-${invoiceId}` },
      );
      return transaction.id;
    },
  };
}

/**
 * What the preview `invoice` of a move to Pro's price for `interval` comes to (IntervalSwitchQuote):
 * its proration lines are the credit for the period paid for, its other lines the new price's first
 * period, from the move (whose start and end the quote's time and renewal are).
 */
export function switchQuoteOf(invoice: Pick<Stripe.Invoice, "total" | "amount_due"> & { lines: { data: Array<Pick<Stripe.InvoiceLineItem, "amount" | "period" | "parent">> } }, interval: Interval): IntervalSwitchQuote {
  const prorated = (line: (typeof invoice.lines.data)[number]) => line.parent?.subscription_item_details?.proration === true;
  const charged = invoice.lines.data.filter((line) => !prorated(line));
  if (!charged.length) throw new Error("Stripe's preview of the move has no line for the new price");
  const unusedCents = Math.max(0, -invoice.lines.data.filter(prorated).reduce((sum, line) => sum + line.amount, 0));
  return {
    interval,
    priceCents: invoice.total + unusedCents,
    unusedCents,
    dueCents: invoice.amount_due,
    creditCents: Math.max(0, -invoice.total),
    renewsAt: providerTime(Math.max(...charged.map((line) => line.period.end))) ?? timestamp(new Date()),
    at: providerTime(Math.min(...charged.map((line) => line.period.start))) ?? timestamp(new Date()),
  };
}

const missing = (err: unknown) => err instanceof Stripe.errors.StripeInvalidRequestError && err.code === "resource_missing";

/** A Business checkout's price: the invitation's, which it can't be made without. */
function businessPrice(priceId: string | undefined): string {
  if (!priceId) throw new Error("A Business checkout needs the account's own price");
  return priceId;
}

/** `cents` in dollars, whole dollars without cents: "$50", "$19.95". */
const dollars = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;

/** A run's on-session payment page, as the backend reads it: paid, still open, or closed unpaid. */
function confirmationOf(session: Stripe.Checkout.Session): RunConfirmation {
  if (!session.url && session.status === "open") throw new Error("Stripe made a Checkout session with no URL");
  return {
    sessionId: session.id,
    url: session.url ?? "",
    status: session.status === "complete" && session.payment_status === "paid" ? "complete" : session.status === "open" ? "open" : "expired",
    paymentIntentId: idOf(session.payment_intent),
    paymentMethodId: typeof session.payment_intent === "object" && session.payment_intent ? idOf(session.payment_intent.payment_method) : null,
  };
}

/**
 * Why a card's bank refused a payment, in words a customer may be told: its own reason for those
 * that help them (no funds, expired), and otherwise only that it was declined, as Stripe advises
 * for a card reported lost or stolen, or one a bank suspects.
 */
const DECLINE_MESSAGES: Readonly<Record<string, string>> = {
  insufficient_funds: "Your card has insufficient funds.",
  expired_card: "Your card has expired.",
  card_velocity_exceeded: "Your card has reached its limit.",
  withdrawal_count_limit_exceeded: "Your card has reached its limit.",
  card_not_supported: "Your card doesn't support this payment.",
  currency_not_supported: "Your card doesn't support payments in US dollars.",
  processing_error: "Your card's bank couldn't process the payment.",
};

/** How the run's payment `intent` stands (RunPayment). */
export function paymentOf(intent: Pick<Stripe.PaymentIntent, "status" | "last_payment_error">): RunPayment {
  const error = intent.last_payment_error;
  switch (intent.status) {
    case "succeeded":
      return { status: "succeeded" };
    case "canceled":
      return { status: "canceled" };
    case "requires_action":
      return { status: "needs_authentication" };
    case "requires_payment_method": {
      if (error?.code === "authentication_required") return { status: "needs_authentication" };
      const code = error?.decline_code ?? error?.code ?? "card_declined";
      return { status: "declined", code, message: DECLINE_MESSAGES[code] ?? "Your card was declined." };
    }
    default:
      // requires_confirmation, processing, requires_capture: on its way.
      return { status: "pending" };
  }
}

let fromEnvironment: PaymentProvider | undefined;

/** Stripe, with the secrets the infrastructure names (STRIPE_SECRET_KEY_NAME, and for the webhook PAYMENT_WEBHOOK_SECRET_ARN), made at the first call. */
export function stripeFromEnvironment(env: NodeJS.ProcessEnv = process.env): PaymentProvider {
  fromEnvironment ??= stripeProvider({
    apiKey: cachedSecret(() => env.STRIPE_SECRET_KEY_NAME, "Stripe's secret key"),
    ...(env.PAYMENT_WEBHOOK_SECRET_ARN ? { webhookSecret: cachedSecret(() => env.PAYMENT_WEBHOOK_SECRET_ARN, "The webhook's signing secret") } : {}),
  });
  return fromEnvironment;
}

/** What a subscription item of `price` bills a month, in US cents: a yearly price's twelfth, a weekly one's 52 twelfths. Null for a price that isn't recurring in dollars. */
export function monthlyCentsOf(price: Pick<Stripe.Price, "unit_amount" | "currency" | "recurring"> | null | undefined, quantity = 1): number | null {
  if (!price?.recurring || price.currency !== "usd" || typeof price.unit_amount !== "number") return null;
  const { interval, interval_count: count } = price.recurring;
  const times: Record<string, number> = { day: 365, week: 52, month: 12, year: 1 };
  const perYear = (times[interval] ?? Number.NaN) / Math.max(1, count);
  if (!Number.isFinite(perYear)) return null;
  return Math.round((price.unit_amount * quantity * perYear) / 12);
}

/** The paid subscriptions as Stripe bills them, for the owner's revenue (dashboard.ts). */
export interface Billed {
  /** What each subscription billing now (active) bills a month, in US cents, by its id. */
  monthlyAmounts(): Promise<Map<string, number>>;
}

/** Stripe's subscriptions, read with the key `apiKey` gives. */
export function stripeBilled(options: Pick<StripeOptions, "apiKey" | "client">): Billed {
  const make = options.client ?? stripeClient;
  return {
    async monthlyAmounts() {
      const client = make(await options.apiKey());
      const amounts = new Map<string, number>();
      for await (const subscription of client.subscriptions.list({ status: "active", limit: 100 })) {
        const cents = subscription.items.data.reduce<number | null>((sum, item) => {
          const each = monthlyCentsOf(item.price, item.quantity ?? 1);
          return each === null ? sum : (sum ?? 0) + each;
        }, null);
        if (cents !== null) amounts.set(subscription.id, cents);
      }
      return amounts;
    },
  };
}

let billed: Billed | undefined;

/** Stripe's subscriptions, with the secret key the infrastructure names (STRIPE_SECRET_KEY_NAME), made at the first call. */
export function billedFromEnvironment(env: NodeJS.ProcessEnv = process.env): Billed {
  billed ??= stripeBilled({ apiKey: cachedSecret(() => env.STRIPE_SECRET_KEY_NAME, "Stripe's secret key") });
  return billed;
}
