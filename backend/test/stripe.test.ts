import assert from "node:assert/strict";
import { test } from "node:test";
import Stripe from "stripe";
import { SignatureInvalid } from "../src/lib/payments.ts";
import { PORTAL_METADATA_KEY, PORTAL_SETTINGS, providerSubscriptionOf, SIGNATURE_TOLERANCE_SECONDS, STRIPE_API_VERSION, stripeProvider, webhookEventOf } from "../src/lib/stripe.ts";

const SECRET = "whsec_test_secret_of_the_tests_0123456789";
const period = { current_period_start: 1_791_979_200, current_period_end: 1_794_657_600 };

/** A subscription as Stripe's API (the SDK's pinned version) answers it: the period is on its item. */
const stripeSubscription = (more: Partial<Stripe.Subscription> = {}) =>
  ({
    id: "sub_1",
    object: "subscription",
    customer: "cus_1",
    status: "active",
    cancel_at: null,
    cancel_at_period_end: false,
    canceled_at: null,
    ended_at: null,
    metadata: { userId: "user-123", plan: "run" },
    items: { object: "list", data: [{ id: "si_1", object: "subscription_item", ...period, price: { id: "price_1", object: "price", lookup_key: "oneprofile-pro-monthly", metadata: {} } }] },
    ...more,
  }) as unknown as Stripe.Subscription;

/** A Stripe event's JSON, as the webhook receives it. */
const eventJson = (type: string, object: Record<string, unknown>, created = Math.floor(Date.now() / 1000)) => JSON.stringify({ id: "evt_1", object: "event", api_version: STRIPE_API_VERSION, created, type, data: { object } });
const sign = (payload: string, secret = SECRET, timestamp?: number) => Stripe.webhooks.generateTestHeaderString({ payload, secret, ...(timestamp ? { timestamp } : {}) });
const provider = (secret = SECRET) => stripeProvider({ apiKey: async () => "sk_test_unused", webhookSecret: async () => secret, client: () => assert.fail("no API call") });

test("the SDK is pinned to the API version the webhook endpoint is made with", () => {
  assert.match(STRIPE_API_VERSION, /^\d{4}-\d{2}-\d{2}\.[a-z]+$/);
  assert.equal(SIGNATURE_TOLERANCE_SECONDS, 300);
});

test("a subscription is read with its period from its item, its plan from its price's lookup key, not its metadata", () => {
  assert.deepEqual(providerSubscriptionOf(stripeSubscription()), {
    id: "sub_1",
    customerId: "cus_1",
    status: "active",
    plan: "pro",
    currentPeriodEnd: "2026-11-14T12:00:00Z",
    cancelsAt: null,
    endedAt: null,
    userId: "user-123",
    itemId: "si_1",
    replaces: null,
  });
  assert.equal(providerSubscriptionOf(stripeSubscription({ metadata: { userId: "user-123", plan: "run", replaces: "sub_0" } })).replaces, "sub_0", "the one a move between the plans replaces");
  assert.equal(providerSubscriptionOf(stripeSubscription({ cancel_at_period_end: true })).cancelsAt, "2026-11-14T12:00:00Z");
  assert.equal(providerSubscriptionOf(stripeSubscription({ cancel_at: 1_792_497_600 })).cancelsAt, "2026-10-20T12:00:00Z");
  assert.equal(providerSubscriptionOf(stripeSubscription({ customer: { id: "cus_2" } as Stripe.Customer })).customerId, "cus_2");
  const unknownPrice = stripeSubscription({ items: { object: "list", data: [{ id: "si_1", ...period, price: { id: "price_x", lookup_key: null, metadata: {} } }] } as unknown as Stripe.Subscription["items"] });
  assert.equal(providerSubscriptionOf(unknownPrice).plan, null);
});

test("each event says which subscription, customer and account it is about", () => {
  const event = (type: string, object: Record<string, unknown>) => webhookEventOf(JSON.parse(eventJson(type, object, 1_792_000_000)) as Stripe.Event);
  assert.deepEqual(event("checkout.session.completed", { mode: "subscription", subscription: "sub_1", customer: "cus_1", client_reference_id: "user-123" }), {
    id: "evt_1",
    type: "checkout.session.completed",
    created: "2026-10-14T17:46:40Z",
    subscriptionId: "sub_1",
    customerId: "cus_1",
    userId: "user-123",
  });
  assert.equal(event("checkout.session.completed", { mode: "payment", customer: "cus_1" }).subscriptionId, null);
  assert.deepEqual([event("customer.subscription.deleted", { id: "sub_2", customer: "cus_1", metadata: {} }).subscriptionId, event("customer.subscription.deleted", { id: "sub_2", customer: "cus_1", metadata: {} }).userId], ["sub_2", null]);
  // An invoice names its subscription under parent.subscription_details (since 2025-03-31.basil).
  assert.equal(event("invoice.payment_failed", { customer: "cus_1", parent: { type: "subscription_details", subscription_details: { subscription: "sub_3" } } }).subscriptionId, "sub_3");
  assert.equal(event("invoice.paid", { customer: "cus_1", parent: null }).subscriptionId, null);
});

test("the webhook's signature is checked over the exact bytes with the endpoint's secret: forged, tampered, replayed and unsigned ones are refused", async () => {
  const payload = eventJson("customer.subscription.updated", { id: "sub_1", customer: "cus_1", metadata: {} });
  const received = await provider().verifyWebhook(Buffer.from(payload), sign(payload));
  assert.deepEqual([received.type, received.subscriptionId], ["customer.subscription.updated", "sub_1"]);
  const refused = async (body: string, signature: string | undefined, secret = SECRET) => assert.rejects(provider(secret).verifyWebhook(Buffer.from(body), signature), SignatureInvalid);
  await refused(payload, sign(payload, "whsec_someone_elses"));
  await refused(payload.replace("sub_1", "sub_2"), sign(payload));
  await refused(`${payload} `, sign(payload), undefined);
  await refused(payload, sign(payload, SECRET, Math.floor(Date.now() / 1000) - SIGNATURE_TOLERANCE_SECONDS - 10));
  await refused(payload, undefined);
  await refused(payload, "garbage");
  // The stack's random placeholder, before Stripe's secret is put in: nothing can match it.
  await assert.rejects(provider("Zx81kq3placeholderoftherandomkind").verifyWebhook(Buffer.from(payload), sign(payload, "Zx81kq3placeholderoftherandomkind")), /isn't Stripe's yet/);
  // Its body as UTF-8 bytes: a name with an accent signs as Stripe sent it.
  const accented = eventJson("customer.subscription.updated", { id: "sub_1", customer: "cus_1", metadata: { name: "Zoë" } });
  assert.equal((await provider().verifyWebhook(Buffer.from(accented, "utf8"), sign(accented))).subscriptionId, "sub_1");
});

/** A stand-in for the SDK's client: what each call was asked, and Stripe-like answers. */
function fakeStripe() {
  const asked: Array<[string, unknown]> = [];
  const list = <T>(data: T[]) => Object.assign(Promise.resolve({ object: "list", data, has_more: false }), { async *[Symbol.asyncIterator]() { yield* data; } });
  const client = {
    prices: {
      list: (params: { lookup_keys: string[] }) => (
        asked.push(["prices.list", params]),
        list(params.lookup_keys[0] === "oneprofile-run-per-run" ? [{ id: "price_run_1", lookup_key: "oneprofile-run-per-run", recurring: { usage_type: "metered" } }] : [{ id: "price_pro_1", lookup_key: "oneprofile-pro-monthly", recurring: { usage_type: "licensed" } }])
      ),
    },
    checkout: {
      sessions: {
        list: (params: unknown) => (asked.push(["checkout.sessions.list", params]), list([{ id: "cs_open_1" }, { id: "cs_open_2" }])),
        expire: async (id: string) => {
          asked.push(["checkout.sessions.expire", id]);
          if (id === "cs_open_2") throw new Stripe.errors.StripeInvalidRequestError({ message: "This Checkout Session is not open", type: "invalid_request_error" });
          return {};
        },
        create: async (params: unknown) => (asked.push(["checkout.sessions.create", params]), { url: "https://checkout.stripe.com/c/pay/cs_test_new" }),
      },
    },
    billingPortal: {
      configurations: { list: (params: unknown) => (asked.push(["billingPortal.configurations.list", params]), list([{ id: "bpc_other", metadata: {} }, { id: "bpc_manage", metadata: { [PORTAL_METADATA_KEY]: PORTAL_SETTINGS } }])) },
      sessions: { create: async (params: unknown) => (asked.push(["billingPortal.sessions.create", params]), { url: "https://billing.stripe.com/p/session/test_1" }) },
    },
    customers: { create: async (params: unknown, options: unknown) => (asked.push(["customers.create", [params, options]]), { id: "cus_new" }) },
    subscriptions: {
      list: (params: unknown) => (asked.push(["subscriptions.list", params]), list([stripeSubscription({ id: "sub_a", status: "canceled" }), stripeSubscription({ id: "sub_b", status: "past_due" })])),
      retrieve: async (id: string) => {
        asked.push(["subscriptions.retrieve", id]);
        if (id === "sub_gone") throw new Stripe.errors.StripeInvalidRequestError({ message: "No such subscription", type: "invalid_request_error", code: "resource_missing" });
        return stripeSubscription({ id, status: id === "sub_ended" ? "canceled" : "active" });
      },
      cancel: async (id: string, params: unknown) => {
        asked.push(["subscriptions.cancel", [id, params]]);
        if (id === "sub_ended" || id === "sub_on") throw new Stripe.errors.StripeInvalidRequestError({ message: "A canceled subscription can only update its cancellation_details", type: "invalid_request_error" });
        return stripeSubscription({ id, status: "canceled" });
      },
    },
    billing: { meterEvents: { create: async (params: unknown, options: unknown) => (asked.push(["billing.meterEvents.create", [params, options]]), { object: "billing.meter_event" }) } },
  };
  return { asked, stripe: stripeProvider({ apiKey: async () => "sk_test_fake", client: () => client as unknown as Stripe }) };
}

test("a checkout closes the customer's open ones first, then subscribes it to the plan's price by lookup key, for its account", async () => {
  const { asked, stripe } = fakeStripe();
  assert.deepEqual(await stripe.createCheckout({ userId: "user-123", customerId: "cus_1", plan: "pro", successUrl: "https://d/billing/success.html", cancelUrl: "https://d/billing/cancel.html" }), { url: "https://checkout.stripe.com/c/pay/cs_test_new" });
  assert.deepEqual(asked.map(([call]) => call), ["prices.list", "checkout.sessions.list", "checkout.sessions.expire", "checkout.sessions.expire", "checkout.sessions.create"]);
  assert.deepEqual(asked[0]?.[1], { lookup_keys: ["oneprofile-pro-monthly"], active: true, limit: 1 });
  assert.deepEqual(asked[1]?.[1], { customer: "cus_1", status: "open", limit: 20 });
  const created = asked.at(-1)?.[1] as Record<string, unknown>;
  assert.deepEqual(
    { ...created, integration_identifier: undefined },
    {
      mode: "subscription",
      customer: "cus_1",
      client_reference_id: "user-123",
      line_items: [{ price: "price_pro_1", quantity: 1 }],
      subscription_data: { metadata: { userId: "user-123", plan: "pro" } },
      metadata: { userId: "user-123", plan: "pro" },
      success_url: "https://d/billing/success.html",
      cancel_url: "https://d/billing/cancel.html",
      managed_payments: { enabled: false },
      integration_identifier: undefined,
    },
  );
  assert.ok(!("payment_method_types" in created) && !("automatic_tax" in created), "Stripe's dynamic payment methods, and no tax (not set up)");
});

test("a customer is made once an account (an idempotency key), and the portal opens with its one settings, found once a container", async () => {
  const { asked, stripe } = fakeStripe();
  assert.equal(await stripe.createCustomer({ userId: "user-123", email: "sam@example.com" }), "cus_new");
  assert.deepEqual(asked.at(-1)?.[1], [{ email: "sam@example.com", description: "OneProfile account", metadata: { userId: "user-123" } }, { idempotencyKey: "oneprofile-customer-user-123" }]);
  await stripe.createPortal({ customerId: "cus_1", returnUrl: "https://d/billing/done.html" });
  assert.deepEqual(asked.at(-1)?.[1], { customer: "cus_1", return_url: "https://d/billing/done.html", configuration: "bpc_manage" });
  await stripe.createPortal({ customerId: "cus_1", returnUrl: "https://d/billing/done.html" });
  assert.equal(asked.filter(([call]) => call === "billingPortal.configurations.list").length, 1, "the settings are looked up once a container");
  const live = (await stripe.liveSubscriptions("cus_1")).map((s) => s.id);
  assert.deepEqual(live, ["sub_b"], "an ended one isn't live");
  assert.equal((await stripe.subscription("sub_c"))?.id, "sub_c");
  assert.equal(await stripe.subscription("sub_gone"), null);
});

test("Run's checkout takes its price billed by use with no quantity, and a move between the plans names the subscription it replaces", async () => {
  const { asked, stripe } = fakeStripe();
  await stripe.createCheckout({ userId: "user-123", customerId: "cus_1", plan: "run", replaces: "sub_pro", successUrl: "https://d/s", cancelUrl: "https://d/c" });
  assert.deepEqual(asked[0]?.[1], { lookup_keys: ["oneprofile-run-per-run"], active: true, limit: 1 });
  const created = asked.at(-1)?.[1] as Record<string, unknown>;
  assert.deepEqual([created.line_items, created.subscription_data, created.metadata], [[{ price: "price_run_1" }], { metadata: { userId: "user-123", plan: "run", replaces: "sub_pro" } }, { userId: "user-123", plan: "run", replaces: "sub_pro" }]);
});

test("a replaced subscription is ended at once, prorated and invoiced now; one ended already is left as it is", async () => {
  const { asked, stripe } = fakeStripe();
  await stripe.endSubscription("sub_pro");
  assert.deepEqual(asked.at(-1), ["subscriptions.cancel", ["sub_pro", { prorate: true, invoice_now: true }]]);
  await stripe.endSubscription("sub_ended");
  assert.deepEqual(asked.at(-1), ["subscriptions.retrieve", "sub_ended"]);
  await assert.rejects(stripe.endSubscription("sub_on"), Stripe.errors.StripeInvalidRequestError, "refused, though still on: not swallowed");
});

test("a run is one meter event of 1 for the customer, at its start, by its identifier and an idempotency key of it", async () => {
  const { asked, stripe } = fakeStripe();
  await stripe.recordRun({ customerId: "cus_1", identifier: "user-123.0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b", at: "2026-10-14T12:00:00Z" });
  assert.deepEqual(asked.at(-1), [
    "billing.meterEvents.create",
    [
      { event_name: "oneprofile_run", payload: { stripe_customer_id: "cus_1", value: "1" }, identifier: "user-123.0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b", timestamp: 1_791_979_200 },
      { idempotencyKey: "user-123.0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b" },
    ],
  ]);
});
