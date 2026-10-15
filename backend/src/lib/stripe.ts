import Stripe from "stripe";
import { LIVE_STATUSES, type PaymentProvider, planOfLookupKey, PRICE_LOOKUP_KEYS, type ProviderSubscription, providerTime, RUN_METER_EVENT, SignatureInvalid, type WebhookEvent } from "./payments.ts";
import { isPlan } from "./plans.ts";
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

/** `subscription` as the backend reads it. */
export function providerSubscriptionOf(subscription: Stripe.Subscription): ProviderSubscription {
  const item = subscription.items.data[0];
  const price = item?.price;
  const plan = planOfLookupKey(price?.lookup_key) ?? (isPlan(price?.metadata?.plan) ? price.metadata.plan : null);
  const periodEnd = providerTime(item?.current_period_end);
  return {
    id: subscription.id,
    customerId: typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id,
    status: subscription.status,
    plan,
    currentPeriodEnd: periodEnd,
    cancelsAt: providerTime(subscription.cancel_at) ?? (subscription.cancel_at_period_end ? periodEnd : null),
    endedAt: providerTime(subscription.ended_at),
    userId: subscription.metadata?.userId || null,
    itemId: item?.id ?? null,
    replaces: subscription.metadata?.replaces || null,
  };
}

const idOf = (value: string | { id: string } | null | undefined): string | null => (typeof value === "string" ? value : (value?.id ?? null));

/** What `event` is about: its subscription and customer, and our user id where it says (a checkout's client_reference_id). */
export function webhookEventOf(event: Stripe.Event): WebhookEvent {
  const base = { id: event.id, type: event.type, created: providerTime(event.created) ?? new Date(0).toISOString() };
  const object = event.data.object as unknown as Record<string, unknown>;
  if (event.type.startsWith("checkout.session.")) {
    const session = object as unknown as Stripe.Checkout.Session;
    return { ...base, subscriptionId: session.mode === "subscription" ? idOf(session.subscription) : null, customerId: idOf(session.customer), userId: session.client_reference_id || null };
  }
  if (event.type.startsWith("customer.subscription.")) {
    const subscription = object as unknown as Stripe.Subscription;
    return { ...base, subscriptionId: subscription.id, customerId: idOf(subscription.customer), userId: subscription.metadata?.userId || null };
  }
  if (event.type.startsWith("invoice.")) {
    const invoice = object as unknown as Stripe.Invoice;
    return { ...base, subscriptionId: idOf(invoice.parent?.subscription_details?.subscription), customerId: idOf(invoice.customer), userId: null };
  }
  return { ...base, subscriptionId: null, customerId: null, userId: null };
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
  const priceOf = async (plan: keyof typeof PRICE_LOOKUP_KEYS) => {
    const { data } = await (await stripe()).prices.list({ lookup_keys: [PRICE_LOOKUP_KEYS[plan]], active: true, limit: 1 });
    if (!data[0]) throw new Error(`Stripe has no active price with the lookup key ${PRICE_LOOKUP_KEYS[plan]}: run backend/scripts/stripe.ts setup (docs/deployment.md)`);
    return data[0];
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
    async liveSubscriptions(customerId) {
      const { data } = await (await stripe()).subscriptions.list({ customer: customerId, status: "all", limit: 20 });
      return data.filter((subscription) => LIVE_STATUSES.has(subscription.status)).map(providerSubscriptionOf);
    },
    async createCheckout({ userId, customerId, plan, replaces, successUrl, cancelUrl }) {
      const client = await stripe();
      const price = await priceOf(plan);
      const metadata = { userId, plan, ...(replaces ? { replaces } : {}) };
      // Only one checkout of the customer's can be paid: any still open (another click, a tab left open) closes.
      for (const open of (await client.checkout.sessions.list({ customer: customerId, status: "open", limit: 20 })).data) {
        try {
          await client.checkout.sessions.expire(open.id);
        } catch (err) {
          // Completed or expired meanwhile: closed anyway.
          if (!(err instanceof Stripe.errors.StripeInvalidRequestError)) throw err;
        }
      }
      const session = await client.checkout.sessions.create({
        mode: "subscription",
        customer: customerId,
        client_reference_id: userId,
        // A price billed by use takes no quantity: its runs are counted as they start.
        line_items: [price.recurring?.usage_type === "metered" ? { price: price.id } : { price: price.id, quantity: 1 }],
        subscription_data: { metadata },
        metadata,
        success_url: successUrl,
        cancel_url: cancelUrl,
        // Stripe the payment processor, as the terms say, not the merchant of record (Managed
        // Payments, which a new Stripe account turns on by default): that is the captain's later choice.
        managed_payments: { enabled: false },
        integration_identifier: INTEGRATION_IDENTIFIER,
      });
      if (!session.url) throw new Error("Stripe made a Checkout session with no URL");
      return { url: session.url };
    },
    async createPortal({ customerId, returnUrl }) {
      const client = await stripe();
      const session = await client.billingPortal.sessions.create({ customer: customerId, return_url: returnUrl, configuration: await portalSettings() });
      return { url: session.url };
    },
    async endSubscription(id) {
      const client = await stripe();
      try {
        // The unused time of a month paid for back as credit, which the next invoice takes; the runs so far invoiced now.
        await client.subscriptions.cancel(id, { prorate: true, invoice_now: true });
      } catch (err) {
        // Ended already (by another delivery of the same event, or the customer): nothing to do.
        if (!(err instanceof Stripe.errors.StripeInvalidRequestError)) throw err;
        const now = await client.subscriptions.retrieve(id).catch(() => null);
        if (now && now.status !== "canceled" && now.status !== "incomplete_expired") throw err;
      }
    },
    async recordRun({ customerId, identifier, at }) {
      // The identifier makes it one event however often it is sent; the idempotency key makes a retry within a day answer as the first did.
      await (await stripe()).billing.meterEvents.create(
        { event_name: RUN_METER_EVENT, payload: { stripe_customer_id: customerId, value: "1" }, identifier, timestamp: Math.floor(Date.parse(at) / 1000) },
        { idempotencyKey: identifier },
      );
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
        return providerSubscriptionOf(await (await stripe()).subscriptions.retrieve(id));
      } catch (err) {
        if (err instanceof Stripe.errors.StripeInvalidRequestError && err.code === "resource_missing") return null;
        throw err;
      }
    },
  };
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
