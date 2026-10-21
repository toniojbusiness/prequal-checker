import assert from "node:assert/strict";
import { test } from "node:test";
import Stripe from "stripe";
import { SignatureInvalid } from "../src/lib/payments.ts";
import { paymentOf, PORTAL_METADATA_KEY, PORTAL_SETTINGS, providerSubscriptionOf, renewalAfter, SIGNATURE_TOLERANCE_SECONDS, STRIPE_API_VERSION, stripeProvider, switchQuoteOf, webhookEventOf } from "../src/lib/stripe.ts";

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
    metadata: { userId: "user-123", plan: "pro" },
    items: { object: "list", data: [{ id: "si_1", object: "subscription_item", ...period, price: { id: "price_1", object: "price", lookup_key: "oneprofile-pro-monthly", metadata: {}, recurring: { interval: "month", interval_count: 1 } } }] },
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
    interval: "month",
    currentPeriodEnd: "2026-11-14T12:00:00Z",
    cancelsAt: null,
    endedAt: null,
    userId: "user-123",
    itemId: "si_1",
    runFrom: null,
    priceAccount: null,
    discount: null,
  });
  assert.equal(providerSubscriptionOf(stripeSubscription({ metadata: { userId: "user-123", plan: "pro", oneprofile_run_from: "2026-11-14T12:00:00Z" } })).runFrom, "2026-11-14T12:00:00Z", "where a move to Run was asked for");
  assert.equal(providerSubscriptionOf(stripeSubscription({ cancel_at_period_end: true })).cancelsAt, "2026-11-14T12:00:00Z");
  assert.equal(providerSubscriptionOf(stripeSubscription({ cancel_at: 1_792_497_600 })).cancelsAt, "2026-10-20T12:00:00Z");
  assert.equal(providerSubscriptionOf(stripeSubscription({ customer: { id: "cus_2" } as Stripe.Customer })).customerId, "cus_2");
  const unknownPrice = stripeSubscription({ items: { object: "list", data: [{ id: "si_1", ...period, price: { id: "price_x", lookup_key: null, metadata: {} } }] } as unknown as Stripe.Subscription["items"] });
  assert.equal(providerSubscriptionOf(unknownPrice).plan, null);
  assert.equal(providerSubscriptionOf(unknownPrice).interval, null, "a price that doesn't recur");
  const yearly = stripeSubscription({ items: { object: "list", data: [{ id: "si_1", ...period, price: { id: "price_y", lookup_key: "oneprofile-pro-yearly-699", metadata: {}, recurring: { interval: "year", interval_count: 1 } } }] } as unknown as Stripe.Subscription["items"] });
  assert.deepEqual([providerSubscriptionOf(yearly).plan, providerSubscriptionOf(yearly).interval], ["pro", "year"], "Pro yearly is Pro");
  const twoYears = stripeSubscription({ items: { object: "list", data: [{ id: "si_1", ...period, price: { id: "price_2y", lookup_key: null, metadata: { plan: "pro" }, recurring: { interval: "year", interval_count: 2 } } }] } as unknown as Stripe.Subscription["items"] });
  assert.equal(providerSubscriptionOf(twoYears).interval, null, "no interval of ours");
});

/** A discount on the subscription, expanded as it is read: its coupon's `coupon`, put on at `start` (seconds), ending at `end`. */
const discounted = (coupon: Partial<Stripe.Coupon>, start: number, end: number | null = null, more: Partial<Stripe.Subscription> = {}) =>
  stripeSubscription({
    discounts: [{ id: "di_1", object: "discount", start, end, subscription: "sub_1", source: { type: "coupon", coupon: { id: "co_1", object: "coupon", amount_off: null, currency: null, percent_off: null, duration: "forever", duration_in_months: null, ...coupon } } } as unknown as Stripe.Discount],
    ...more,
  });
/** 2026-10-20T12:00:00Z, mid-period: the period runs from 2026-10-14T12:00:00Z to 2026-11-14T12:00:00Z. */
const OCT_20 = 1_792_497_600;

test("a subscription's discount is what its renewals from the next take off, and until the first renewal charged in full", () => {
  // A free year put on mid-period (the captain's): each renewal before its end is free, the one after it in full.
  assert.deepEqual(providerSubscriptionOf(discounted({ percent_off: 100, duration: "repeating", duration_in_months: 12 }, OCT_20, 1_824_120_000)).discount, { percentOff: 100, amountOffCents: null, until: "2027-11-14T12:00:00Z" });
  assert.deepEqual(providerSubscriptionOf(discounted({ percent_off: 20 }, OCT_20)).discount, { percentOff: 20, amountOffCents: null, until: null }, "forever: no end");
  assert.deepEqual(providerSubscriptionOf(discounted({ amount_off: 500, currency: "usd" }, OCT_20)).discount, { percentOff: null, amountOffCents: 500, until: null });
  assert.equal(providerSubscriptionOf(discounted({ amount_off: 500, currency: "eur" }, OCT_20)).discount, null, "another currency's amount");
  // Once: still on it, it is the next renewal's (Stripe takes it off as an invoice uses it).
  assert.deepEqual(providerSubscriptionOf(discounted({ percent_off: 50, duration: "once" }, OCT_20)).discount, { percentOff: 50, amountOffCents: null, until: "2026-12-14T12:00:00Z" });
  // Repeating from checkout (dev's test clock): its months' invoices, the first included; the renewal at its end is charged in full.
  assert.deepEqual(providerSubscriptionOf(discounted({ percent_off: 20, duration: "repeating", duration_in_months: 3 }, 1_791_979_200, 1_799_928_000)).discount?.until, "2027-01-14T12:00:00Z");
  // Put on a moment after a renewal (dev's free year, 44 s after): the renewal its months on, a moment before its end, is still free.
  assert.deepEqual(providerSubscriptionOf(discounted({ percent_off: 100, duration: "repeating", duration_in_months: 12 }, 1_791_979_244, 1_823_515_244)).discount?.until, "2027-11-14T12:00:00Z");
  assert.equal(providerSubscriptionOf(discounted({ percent_off: 20, duration: "repeating", duration_in_months: 1 }, OCT_20, 1_793_534_400)).discount, null, "ending before the next renewal: none left");
  // Renewals follow the billing cycle's anchor: the 31st, on a month without one its last day.
  const endOfMonth = { items: { object: "list", data: [{ id: "si_1", current_period_start: 1_793_448_000, current_period_end: 1_796_040_000, price: { id: "price_1", lookup_key: "oneprofile-pro-monthly-199", metadata: {}, recurring: { interval: "month", interval_count: 1 } } }] }, billing_cycle_anchor: 1_788_177_600 } as unknown as Partial<Stripe.Subscription>;
  assert.equal(providerSubscriptionOf(discounted({ percent_off: 100, duration: "repeating", duration_in_months: 3 }, 1_793_880_000, 1_801_828_800, endOfMonth)).discount?.until, "2027-02-28T12:00:00Z", "renewing Nov 30, Dec 31 and Jan 31 free; Feb 28 in full");
  assert.equal(providerSubscriptionOf(stripeSubscription({ discounts: ["di_1"] })).discount, null, "a discount read without its coupon says nothing");
  assert.equal(providerSubscriptionOf(discounted({ percent_off: 20 }, OCT_20, null, { items: { object: "list", data: [{ id: "si_1", ...period, price: { id: "price_x", lookup_key: null, metadata: {} } }] } as unknown as Stripe.Subscription["items"] })).discount, null, "no renewals of ours to count");
});

test("a renewal comes on the billing cycle anchor's day, or the month's last, a month or a year on", () => {
  const at = (iso: string) => new Date(iso);
  const jan31 = at("2027-01-31T09:30:15Z");
  assert.equal(renewalAfter(jan31, "month", jan31).toISOString(), "2027-02-28T09:30:15.000Z");
  assert.equal(renewalAfter(at("2027-02-28T09:30:15Z"), "month", jan31).toISOString(), "2027-03-31T09:30:15.000Z");
  assert.equal(renewalAfter(at("2027-12-31T09:30:15Z"), "month", jan31).toISOString(), "2028-01-31T09:30:15.000Z");
  assert.equal(renewalAfter(at("2028-02-29T00:00:00Z"), "year", at("2028-02-29T00:00:00Z")).toISOString(), "2029-02-28T00:00:00.000Z");
});

test("each event says which subscription, customer and account it is about", () => {
  const event = (type: string, object: Record<string, unknown>) => webhookEventOf(JSON.parse(eventJson(type, object, 1_792_000_000)) as Stripe.Event);
  assert.deepEqual(event("checkout.session.completed", { id: "cs_1", mode: "subscription", subscription: "sub_1", customer: "cus_1", client_reference_id: "user-123" }), {
    id: "evt_1",
    type: "checkout.session.completed",
    created: "2026-10-14T17:46:40Z",
    subscriptionId: "sub_1",
    customerId: "cus_1",
    userId: "user-123",
    sessionId: "cs_1",
    mode: "subscription",
  });
  assert.deepEqual(event("checkout.session.completed", { id: "cs_2", mode: "setup", customer: "cus_1", client_reference_id: "user-123" }), { id: "evt_1", type: "checkout.session.completed", created: "2026-10-14T17:46:40Z", subscriptionId: null, customerId: "cus_1", userId: "user-123", sessionId: "cs_2", mode: "setup" });
  assert.equal(event("checkout.session.completed", { mode: "payment", customer: "cus_1" }).subscriptionId, null);
  assert.deepEqual([event("customer.subscription.deleted", { id: "sub_2", customer: "cus_1", metadata: {} }).subscriptionId, event("customer.subscription.deleted", { id: "sub_2", customer: "cus_1", metadata: {} }).userId], ["sub_2", null]);
  // An invoice names its subscription under parent.subscription_details (since 2025-03-31.basil).
  assert.equal(event("invoice.payment_failed", { customer: "cus_1", parent: { type: "subscription_details", subscription_details: { subscription: "sub_3" } } }).subscriptionId, "sub_3");
  assert.equal(event("invoice.paid", { customer: "cus_1", parent: null }).subscriptionId, null);
  // A discount names its subscription; a customer's own discount has none.
  assert.deepEqual([event("customer.discount.deleted", { id: "di_1", customer: "cus_1", subscription: "sub_4" })].map((e) => [e.subscriptionId, e.customerId, e.userId]), [["sub_4", "cus_1", null]]);
  assert.equal(event("customer.discount.created", { id: "di_2", customer: "cus_1", subscription: null }).subscriptionId, null);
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
  const invalid = (message: string, code?: string) => new Stripe.errors.StripeInvalidRequestError({ message, type: "invalid_request_error", ...(code ? { code } : {}) });
  /** The payments by id, as Stripe has them. */
  const intents = new Map<string, Record<string, unknown>>([
    ["pi_new", { id: "pi_new", status: "requires_confirmation", last_payment_error: null }],
    ["pi_declines", { id: "pi_declines", status: "requires_confirmation", last_payment_error: null }],
    ["pi_authenticates", { id: "pi_authenticates", status: "requires_confirmation", last_payment_error: null }],
    ["pi_paid", { id: "pi_paid", status: "succeeded", last_payment_error: null }],
  ]);
  const cardError = (intent: Record<string, unknown>, code: string, declineCode?: string) => {
    const error = { code, ...(declineCode ? { decline_code: declineCode } : {}), message: "Your card was declined." };
    Object.assign(intent, { status: "requires_payment_method", last_payment_error: error });
    return new Stripe.errors.StripeCardError({ type: "card_error", ...error, payment_intent: { ...intent } as unknown as Stripe.PaymentIntent });
  };
  const client = {
    prices: {
      list: (params: { lookup_keys?: string[] }) => (
        asked.push(["prices.list", params]),
        list(params.lookup_keys?.includes("oneprofile-pro-yearly-699") ? [{ id: "price_pro_y", lookup_key: "oneprofile-pro-yearly-699", recurring: { usage_type: "licensed", interval: "year" } }] : [{ id: "price_pro_1", lookup_key: "oneprofile-pro-monthly-199", recurring: { usage_type: "licensed" } }])
      ),
    },
    checkout: {
      sessions: {
        list: (params: unknown) => (asked.push(["checkout.sessions.list", params]), list([{ id: "cs_open_1" }, { id: "cs_open_2" }])),
        expire: async (id: string) => {
          asked.push(["checkout.sessions.expire", id]);
          if (id === "cs_open_2") throw invalid("This Checkout Session is not open");
          return {};
        },
        create: async (params: unknown, options?: unknown) => (asked.push(["checkout.sessions.create", options ? [params, options] : params]), { id: "cs_new", status: "open", url: "https://checkout.stripe.com/c/pay/cs_test_new", payment_intent: null }),
        retrieve: async (id: string, params: unknown) => {
          asked.push(["checkout.sessions.retrieve", [id, params]]);
          if (id === "cs_gone") throw invalid("No such checkout session", "resource_missing");
          if (id === "cs_setup") return { id, mode: "setup", status: "complete", customer: "cus_1", client_reference_id: "user-123", setup_intent: { id: "seti_1", status: "succeeded", payment_method: "pm_saved" } };
          if (id === "cs_paid") return { id, mode: "payment", status: "complete", payment_status: "paid", url: null, payment_intent: { id: "pi_page", payment_method: "pm_confirmed" } };
          return { id, mode: "payment", status: "expired", payment_status: "unpaid", url: null, payment_intent: null };
        },
      },
    },
    billingPortal: {
      configurations: { list: (params: unknown) => (asked.push(["billingPortal.configurations.list", params]), list([{ id: "bpc_other", metadata: {} }, { id: "bpc_manage", metadata: { [PORTAL_METADATA_KEY]: PORTAL_SETTINGS } }])) },
      sessions: { create: async (params: unknown) => (asked.push(["billingPortal.sessions.create", params]), { url: "https://billing.stripe.com/p/session/test_1" }) },
    },
    invoices: {
      // A monthly Pro's move to yearly, as Stripe previewed one on dev: its month's unused part credited, a year from now charged.
      createPreview: async (params: unknown) => (
        asked.push(["invoices.createPreview", params]),
        {
          total: 56419,
          amount_due: 56419,
          lines: {
            data: [
              { amount: -13481, period: { start: 1_793_153_255, end: 1_795_831_655 }, parent: { type: "subscription_item_details", subscription_item_details: { proration: true } } },
              { amount: 69900, period: { start: 1_793_153_255, end: 1_824_689_255 }, parent: { type: "subscription_item_details", subscription_item_details: { proration: false } } },
            ],
          },
        }
      ),
    },
    customers: {
      create: async (params: unknown, options: unknown) => (asked.push(["customers.create", [params, options]]), { id: "cus_new" }),
      retrieve: async (id: string, params: unknown) => {
        asked.push(["customers.retrieve", [id, params]]);
        // cus_1's default is a card; cus_link's is Link, which runs aren't charged on; cus_none has neither.
        const chosen = id === "cus_1" ? { id: "pm_default", type: "card" } : id === "cus_link" ? { id: "pm_link", type: "link" } : null;
        return { id, email: id === "cus_none" ? null : "sam@example.com", invoice_settings: { default_payment_method: chosen } };
      },
      update: async (id: string, params: unknown) => (asked.push(["customers.update", [id, params]]), { id }),
      listPaymentMethods: (id: string, params: unknown) => (asked.push(["customers.listPaymentMethods", [id, params]]), list(id === "cus_link" ? [{ id: "pm_newest_card", type: "card" }] : [])),
    },
    paymentIntents: {
      create: async (params: unknown, options: unknown) => (asked.push(["paymentIntents.create", [params, options]]), { id: "pi_new" }),
      retrieve: async (id: string) => (asked.push(["paymentIntents.retrieve", id]), { ...intents.get(id) }),
      confirm: async (id: string, params: unknown, options: unknown) => {
        asked.push(["paymentIntents.confirm", [id, params, options]]);
        const intent = intents.get(id)!;
        if (id === "pi_declines") throw cardError(intent, "card_declined", "insufficient_funds");
        if (id === "pi_authenticates") throw cardError(intent, "authentication_required");
        intent.status = "succeeded";
        return { ...intent };
      },
      cancel: async (id: string, params: unknown) => (asked.push(["paymentIntents.cancel", [id, params]]), Object.assign(intents.get(id)!, { status: "canceled" })),
    },
    refunds: {
      create: async (params: { payment_intent: string }, options: unknown) => {
        asked.push(["refunds.create", [params, options]]);
        if (params.payment_intent === "pi_refunded") throw invalid("Charge has already been refunded.", "charge_already_refunded");
        return { id: "re_1" };
      },
      list: (params: unknown) => (asked.push(["refunds.list", params]), list([{ id: "re_earlier" }])),
    },
    subscriptions: {
      list: (params: unknown) => (asked.push(["subscriptions.list", params]), list([stripeSubscription({ id: "sub_a", status: "canceled" }), stripeSubscription({ id: "sub_b", status: "past_due" })])),
      retrieve: async (id: string, params?: unknown) => {
        asked.push(["subscriptions.retrieve", id]);
        if (id === "sub_expanded") asked.push(["subscriptions.retrieve params", params]);
        if (id === "sub_gone") throw invalid("No such subscription", "resource_missing");
        return stripeSubscription({ id, ...(id === "sub_cancelling" ? { cancel_at: 1_794_657_600 } : {}) });
      },
      update: async (id: string, params: unknown) => (asked.push(["subscriptions.update", [id, params]]), stripeSubscription({ id })),
    },
  };
  return { asked, intents, stripe: stripeProvider({ apiKey: async () => "sk_test_fake", client: () => client as unknown as Stripe }) };
}

test("Pro's checkout closes the customer's open ones first, then subscribes it to Pro's price by lookup key, for its account", async () => {
  const { asked, stripe } = fakeStripe();
  assert.deepEqual(await stripe.createCheckout({ userId: "user-123", customerId: "cus_1", plan: "pro", successUrl: "https://d/billing/success.html", cancelUrl: "https://d/billing/cancel.html" }), { url: "https://checkout.stripe.com/c/pay/cs_test_new" });
  assert.deepEqual(asked.map(([call]) => call), ["checkout.sessions.list", "checkout.sessions.expire", "checkout.sessions.expire", "prices.list", "checkout.sessions.create"]);
  assert.deepEqual(asked[0]?.[1], { customer: "cus_1", status: "open", limit: 20 });
  assert.deepEqual(asked[3]?.[1], { lookup_keys: ["oneprofile-pro-monthly-199"], active: true, limit: 1 });
  const created = asked.at(-1)?.[1] as Record<string, unknown>;
  assert.deepEqual(
    { ...created, integration_identifier: undefined },
    {
      mode: "subscription",
      customer: "cus_1",
      client_reference_id: "user-123",
      line_items: [{ price: "price_pro_1", quantity: 1 }],
      subscription_data: { metadata: { userId: "user-123", plan: "pro" } },
      allow_promotion_codes: true,
      metadata: { userId: "user-123", plan: "pro" },
      success_url: "https://d/billing/success.html",
      cancel_url: "https://d/billing/cancel.html",
      managed_payments: { enabled: false },
      integration_identifier: undefined,
    },
  );
  assert.ok(!("allowed_payment_method_types" in created) && !("automatic_tax" in created), "Stripe's dynamic payment methods, and no tax (not set up)");
});

test("Pro yearly's checkout subscribes to Pro's yearly price, by its own lookup key", async () => {
  const { asked, stripe } = fakeStripe();
  await stripe.createCheckout({ userId: "user-123", customerId: "cus_1", plan: "pro", interval: "year", successUrl: "https://d/billing/success.html", cancelUrl: "https://d/billing/cancel.html" });
  assert.deepEqual(asked.find(([call]) => call === "prices.list")?.[1], { lookup_keys: ["oneprofile-pro-yearly-699"], active: true, limit: 1 });
  const created = asked.at(-1)?.[1] as Record<string, unknown>;
  assert.deepEqual([created.mode, created.line_items, created.allow_promotion_codes], ["subscription", [{ price: "price_pro_y", quantity: 1 }], true]);
});

test("Run's checkout saves a card for its runs (setup mode): no price, nothing charged now, and what each run is charged said on the page", async () => {
  const { asked, stripe } = fakeStripe();
  await stripe.createCheckout({ userId: "user-123", customerId: "cus_1", plan: "run", successUrl: "https://d/s", cancelUrl: "https://d/c" });
  assert.ok(!asked.some(([call]) => call === "prices.list"));
  const created = asked.at(-1)?.[1] as Record<string, unknown>;
  assert.deepEqual(
    { ...created, integration_identifier: undefined },
    {
      customer: "cus_1",
      client_reference_id: "user-123",
      metadata: { userId: "user-123", plan: "run" },
      success_url: "https://d/s",
      cancel_url: "https://d/c",
      managed_payments: { enabled: false },
      integration_identifier: undefined,
      mode: "setup",
      allowed_payment_method_types: ["card"],
      wallet_options: { link: { display: "never" } },
      setup_intent_data: { metadata: { userId: "user-123", plan: "run" }, description: "OneProfile Run: the card each run is charged on as it starts" },
      custom_text: { submit: { message: "Nothing is charged now. OneProfile Run charges this card $50 per profile each time you start a run, before the run starts." } },
    },
  );
});

test("a customer is made once an account (an idempotency key), and the portal opens with its one settings, found once a container", async () => {
  const { asked, stripe } = fakeStripe();
  assert.equal(await stripe.createCustomer({ userId: "user-123", email: "sam@example.com" }), "cus_new");
  assert.deepEqual(asked.at(-1)?.[1], [{ email: "sam@example.com", description: "OneProfile account", metadata: { userId: "user-123" } }, { idempotencyKey: "oneprofile-customer-user-123" }]);
  await stripe.createPortal({ customerId: "cus_1", returnUrl: "https://d/billing/done.html" });
  assert.deepEqual(asked.at(-1)?.[1], { customer: "cus_1", return_url: "https://d/billing/done.html", configuration: "bpc_manage" });
  await stripe.createPortal({ customerId: "cus_1", returnUrl: "https://d/billing/done.html" });
  assert.equal(asked.filter(([call]) => call === "billingPortal.configurations.list").length, 1, "the settings are looked up once a container");
  // A move to yearly: the portal opens on confirming it, the item moved to the yearly price, and comes back to the page after.
  await stripe.createPortal({ customerId: "cus_1", returnUrl: "https://d/billing/done.html", switchTo: { subscriptionId: "sub_b", itemId: "si_b", interval: "year" } });
  assert.deepEqual(asked.at(-1)?.[1], {
    customer: "cus_1",
    return_url: "https://d/billing/done.html",
    configuration: "bpc_manage",
    flow_data: {
      type: "subscription_update_confirm",
      subscription_update_confirm: { subscription: "sub_b", items: [{ id: "si_b", price: "price_pro_y", quantity: 1 }] },
      after_completion: { type: "redirect", redirect: { return_url: "https://d/billing/done.html" } },
    },
  });
  const live = (await stripe.liveSubscriptions("cus_1")).map((s) => s.id);
  assert.deepEqual(live, ["sub_b"], "an ended one isn't live");
  assert.equal((await stripe.subscription("sub_c"))?.id, "sub_c");
  assert.equal(await stripe.subscription("sub_gone"), null);
  await stripe.subscription("sub_expanded");
  assert.deepEqual(asked.at(-1), ["subscriptions.retrieve params", { expand: ["discounts.source.coupon"] }], "its discounts' coupons, for what its renewals take off");
});

test("a move between monthly and yearly is quoted from Stripe's preview of it as the portal makes it: at once, a new period from now, the unused part credited", async () => {
  const { asked, stripe } = fakeStripe();
  const quote = await stripe.quoteIntervalSwitch({ customerId: "cus_1", subscriptionId: "sub_b", itemId: "si_b", interval: "year" });
  assert.deepEqual(asked.at(-1), [
    "invoices.createPreview",
    { customer: "cus_1", subscription: "sub_b", subscription_details: { items: [{ id: "si_b", price: "price_pro_y", quantity: 1 }], proration_behavior: "always_invoice", billing_cycle_anchor: { type: "now" } } },
  ]);
  assert.deepEqual(quote, { interval: "year", priceCents: 69900, unusedCents: 13481, dueCents: 56419, creditCents: 0, renewsAt: "2027-10-28T02:07:35Z", at: "2026-10-28T02:07:35Z" });
  // Yearly to monthly, 30 days in (dev's preview): the year's unused part pays the first month, and the rest is left as credit.
  const line = (amount: number, proration: boolean, end: number) => ({ amount, period: { start: 1_794_881_268, end }, parent: { type: "subscription_item_details" as const, subscription_item_details: { proration } } as never });
  const monthly = switchQuoteOf({ total: -44255, amount_due: 0, lines: { data: [line(-64155, true, 1_823_825_268), line(19900, false, 1_797_473_268)] } }, "month");
  assert.deepEqual(monthly, { interval: "month", priceCents: 19900, unusedCents: 64155, dueCents: 0, creditCents: 44255, renewsAt: "2026-12-17T02:07:48Z", at: "2026-11-17T02:07:48Z" });
  // Credit on the balance before (a referral's) comes off what is due, and leaves the move's own credit at none.
  assert.deepEqual([switchQuoteOf({ total: 56419, amount_due: 51419, lines: { data: [line(-13481, true, 1), line(69900, false, 1_826_000_000)] } }, "year")].map((q) => [q.dueCents, q.creditCents, q.priceCents]), [[51419, 0, 69900]]);
  assert.throws(() => switchQuoteOf({ total: -100, amount_due: 0, lines: { data: [line(-100, true, 1)] } }, "year"), /no line for the new price/);
});

test("a subscription's next charge is its next invoice's amount due, as Stripe previews it", async () => {
  const { asked, stripe } = fakeStripe();
  assert.equal(await stripe.nextChargeCents({ customerId: "cus_1", subscriptionId: "sub_b" }), 56419);
  assert.deepEqual(asked.at(-1), ["invoices.createPreview", { customer: "cus_1", subscription: "sub_b" }]);
});

test("a card saved for Run is read from its setup session and made the customer's default; a move to Run sets Pro to end at its period's end, nothing prorated", async () => {
  const { asked, stripe } = fakeStripe();
  assert.deepEqual(await stripe.runCardSession("cs_setup"), { id: "cs_setup", customerId: "cus_1", userId: "user-123", saved: true, paymentMethodId: "pm_saved" });
  assert.deepEqual(asked.at(-1), ["checkout.sessions.retrieve", ["cs_setup", { expand: ["setup_intent"] }]]);
  assert.equal(await stripe.runCardSession("cs_paid"), null, "a payment's session is no card saved for Run");
  assert.equal(await stripe.runCardSession("cs_gone"), null);
  await stripe.useCardForRuns("cus_1", "pm_saved");
  assert.deepEqual(asked.at(-1), ["customers.update", ["cus_1", { invoice_settings: { default_payment_method: "pm_saved" } }]]);
  await stripe.moveToRunAtPeriodEnd("sub_pro");
  assert.deepEqual(asked.at(-1), ["subscriptions.update", ["sub_pro", { cancel_at_period_end: true, proration_behavior: "none", metadata: { oneprofile_run_from: "2026-11-14T12:00:00Z" } }]]);
  // Cancelled in the portal already (it sets cancel_at): it ends then, and Run follows.
  await stripe.moveToRunAtPeriodEnd("sub_cancelling");
  assert.deepEqual(asked.at(-1), ["subscriptions.update", ["sub_cancelling", { proration_behavior: "none", metadata: { oneprofile_run_from: "2026-11-14T12:00:00Z" } }]]);
  await stripe.dropRunMove("sub_pro");
  assert.deepEqual(asked.at(-1), ["subscriptions.update", ["sub_pro", { metadata: { oneprofile_run_from: "" } }]]);
});

test("a run's payment is made on the customer's card, by an idempotency key of the run, then confirmed off-session", async () => {
  const { asked, stripe } = fakeStripe();
  assert.deepEqual(await stripe.prepareRunPayment({ userId: "user-123", customerId: "cus_1", runId: "run-1", amountCents: 5000 }), { paymentIntentId: "pi_new" });
  assert.deepEqual(asked.at(-1), [
    "paymentIntents.create",
    [
      { amount: 5000, currency: "usd", customer: "cus_1", payment_method: "pm_default", allowed_payment_method_types: ["card"], description: "OneProfile Run: one run", metadata: { userId: "user-123", runId: "run-1" }, receipt_email: "sam@example.com" },
      { idempotencyKey: "oneprofile-run-user-123-run-1" },
    ],
  ]);
  // A default that isn't a card: the newest card. None at all: no card.
  await stripe.prepareRunPayment({ userId: "user-123", customerId: "cus_link", runId: "run-2", amountCents: 5000 });
  assert.equal((asked.at(-1)?.[1] as [{ payment_method: string }])[0].payment_method, "pm_newest_card");
  assert.equal(await stripe.prepareRunPayment({ userId: "user-123", customerId: "cus_none", runId: "run-3", amountCents: 5000 }), "no_card");

  assert.deepEqual(await stripe.confirmRunPayment("pi_new"), { status: "succeeded" });
  assert.deepEqual(asked.at(-1), ["paymentIntents.confirm", ["pi_new", { off_session: true }, { idempotencyKey: "pi_new-confirm" }]]);
  // Confirmed already: read, not confirmed again.
  asked.length = 0;
  assert.deepEqual(await stripe.confirmRunPayment("pi_paid"), { status: "succeeded" });
  assert.deepEqual(asked.map(([call]) => call), ["paymentIntents.retrieve"]);
  assert.deepEqual(await stripe.confirmRunPayment("pi_declines"), { status: "declined", code: "insufficient_funds", message: "Your card has insufficient funds." });
  assert.deepEqual(await stripe.confirmRunPayment("pi_authenticates"), { status: "needs_authentication" });
  await stripe.cancelRunPayment("pi_authenticates");
  assert.deepEqual(asked.at(-1), ["paymentIntents.cancel", ["pi_authenticates", { cancellation_reason: "abandoned" }]]);
  asked.length = 0;
  await stripe.cancelRunPayment("pi_paid");
  assert.deepEqual(asked.map(([call]) => call), ["paymentIntents.retrieve"], "a paid one isn't cancelled");
});

test("a payment's state, for the backend: a bank's reason told only where it helps the customer", () => {
  const declined = (code: string, decline_code?: string) => paymentOf({ status: "requires_payment_method", last_payment_error: { code, ...(decline_code ? { decline_code } : {}), type: "card_error" } as Stripe.PaymentIntent.LastPaymentError });
  assert.deepEqual(declined("card_declined", "stolen_card"), { status: "declined", code: "stolen_card", message: "Your card was declined." });
  assert.deepEqual(declined("card_declined", "do_not_honor"), { status: "declined", code: "do_not_honor", message: "Your card was declined." });
  assert.deepEqual(declined("expired_card"), { status: "declined", code: "expired_card", message: "Your card has expired." });
  assert.deepEqual(declined("authentication_required"), { status: "needs_authentication" });
  assert.deepEqual(paymentOf({ status: "requires_action", last_payment_error: null }), { status: "needs_authentication" });
  assert.deepEqual(paymentOf({ status: "processing", last_payment_error: null }), { status: "pending" });
  assert.deepEqual(paymentOf({ status: "canceled", last_payment_error: null }), { status: "canceled" });
});

test("a run's bank confirmation is a Checkout page for the run alone, one a run, its card saved for the runs after; a refund is one a payment", async () => {
  const { asked, stripe } = fakeStripe();
  const page = await stripe.createRunConfirmation({ userId: "user-123", customerId: "cus_1", runId: "run-1", amountCents: 5000, expiresAt: "2026-10-14T13:00:00Z", successUrl: "https://d/s", cancelUrl: "https://d/c" });
  assert.deepEqual(page, { sessionId: "cs_new", url: "https://checkout.stripe.com/c/pay/cs_test_new", status: "open", paymentIntentId: null, paymentMethodId: null });
  const [params, options] = asked.at(-1)?.[1] as [Record<string, unknown>, unknown];
  assert.deepEqual(
    { ...params, integration_identifier: undefined, custom_text: undefined },
    {
      mode: "payment",
      customer: "cus_1",
      client_reference_id: "user-123",
      line_items: [{ price_data: { currency: "usd", product: "oneprofile-run", unit_amount: 5000 }, quantity: 1 }],
      allowed_payment_method_types: ["card"],
      wallet_options: { link: { display: "never" } },
      payment_intent_data: { setup_future_usage: "off_session", description: "OneProfile Run: one run", metadata: { userId: "user-123", runId: "run-1", purpose: "run" } },
      metadata: { userId: "user-123", runId: "run-1", purpose: "run" },
      expires_at: 1_791_982_800,
      success_url: "https://d/s",
      cancel_url: "https://d/c",
      managed_payments: { enabled: false },
      integration_identifier: undefined,
      custom_text: undefined,
    },
  );
  assert.deepEqual(options, { idempotencyKey: "oneprofile-run-confirm-user-123-run-1" });
  assert.deepEqual(await stripe.runConfirmation("cs_paid"), { sessionId: "cs_paid", url: "", status: "complete", paymentIntentId: "pi_page", paymentMethodId: "pm_confirmed" });
  assert.deepEqual(asked.at(-1), ["checkout.sessions.retrieve", ["cs_paid", { expand: ["payment_intent"] }]]);
  assert.equal((await stripe.runConfirmation("cs_expired"))?.status, "expired");
  assert.equal(await stripe.runConfirmation("cs_gone"), null);

  assert.deepEqual(await stripe.refundRunPayment({ paymentIntentId: "pi_paid", runId: "run-1", reason: "never_began" }), { refundId: "re_1" });
  assert.deepEqual(asked.at(-1), ["refunds.create", [{ payment_intent: "pi_paid", reason: "requested_by_customer", metadata: { runId: "run-1", why: "never_began" } }, { idempotencyKey: "oneprofile-run-refund-pi_paid" }]]);
  assert.deepEqual(await stripe.refundRunPayment({ paymentIntentId: "pi_refunded", runId: "run-2", reason: "start_failed" }), { refundId: "re_earlier" }, "refunded already: that refund");
});

test("the owner's promo codes are a coupon and a promotion code marked OneProfile's: made, found by code whatever its case, ended; another's is left alone", async () => {
  const asked: Array<[string, unknown]> = [];
  const list = <T>(data: T[]) => Object.assign(Promise.resolve({ object: "list", data, has_more: false }), { async *[Symbol.asyncIterator]() { yield* data; } });
  const coupon = { id: "coupon_1", percent_off: 20, amount_off: null, currency: null, duration: "repeating", duration_in_months: 3 };
  const code = (more: Record<string, unknown> = {}) => ({ id: "promo_1", code: "spring20", active: true, expires_at: 1_794_657_600, max_redemptions: 50, times_redeemed: 4, created: 1_791_979_200, metadata: { oneprofile_promotion: "true" }, promotion: { type: "coupon", coupon }, ...more });
  let taken = false;
  const client = {
    coupons: {
      create: async (params: unknown) => (asked.push(["coupons.create", params]), coupon),
      del: async (id: string) => (asked.push(["coupons.del", id]), {}),
    },
    promotionCodes: {
      list: (params: { active?: boolean }) => (asked.push(["promotionCodes.list", params]), list(params.active ? (taken ? [code()] : []) : [code({ id: "promo_theirs", metadata: {} }), code({ active: false, id: "promo_old" }), code()])),
      create: async (params: unknown) => (asked.push(["promotionCodes.create", params]), code()),
      retrieve: async (id: string) => (asked.push(["promotionCodes.retrieve", id]), id === "promo_theirs" ? code({ id, metadata: {} }) : code({ id })),
      update: async (id: string, params: unknown) => (asked.push(["promotionCodes.update", [id, params]]), code({ id, active: false })),
    },
  };
  const stripe = stripeProvider({ apiKey: async () => "sk_test_fake", client: () => client as unknown as Stripe });
  const made = await stripe.createPromotion({ code: "SPRING20", percentOff: 20, amountOffCents: null, duration: "repeating", months: 3, expiresAt: "2026-11-14T12:00:00Z", maxRedemptions: 50 });
  assert.deepEqual(made, { id: "promo_1", code: "SPRING20", couponId: "coupon_1", percentOff: 20, amountOffCents: null, duration: "repeating", months: 3, expiresAt: "2026-11-14T12:00:00Z", maxRedemptions: 50, timesRedeemed: 4, active: true, createdAt: "2026-10-14T12:00:00Z" });
  assert.deepEqual(asked.slice(1).map(([, params]) => params), [
    { percent_off: 20, duration: "repeating", duration_in_months: 3, name: "SPRING20", metadata: { oneprofile_promotion: "true" } },
    { promotion: { type: "coupon", coupon: "coupon_1" }, code: "SPRING20", expires_at: 1_794_657_600, max_redemptions: 50, metadata: { oneprofile_promotion: "true" }, expand: ["promotion.coupon"] },
  ]);
  taken = true;
  asked.length = 0;
  assert.equal(await stripe.createPromotion({ code: "SPRING20", percentOff: null, amountOffCents: 500, duration: "once", months: null, expiresAt: null, maxRedemptions: null }), "code_taken");
  assert.deepEqual(asked.map(([call]) => call), ["promotionCodes.list"], "no coupon made for a code taken");
  // Found by its code: the active one of the owner's, not another's.
  assert.equal((await stripe.promotionByCode("Spring20"))?.id, "promo_1");
  assert.deepEqual((await stripe.promotions()).map((promotion) => promotion.id), ["promo_old", "promo_1"]);
  assert.equal((await stripe.endPromotion("promo_1"))?.active, false);
  assert.deepEqual(asked.at(-1), ["promotionCodes.update", ["promo_1", { active: false, expand: ["promotion.coupon"] }]]);
  assert.equal(await stripe.endPromotion("promo_theirs"), null);
});

test("a referral credit goes on the customer's balance once an invoice, and a referral's cards are compared by fingerprint", async () => {
  const asked: Array<[string, unknown]> = [];
  const list = <T>(data: T[]) => Object.assign(Promise.resolve({ object: "list", data, has_more: false }), { async *[Symbol.asyncIterator]() { yield* data; } });
  const client = {
    customers: {
      listBalanceTransactions: (id: string, params: unknown) => (asked.push(["customers.listBalanceTransactions", [id, params]]), list([{ id: "cbtxn_earlier", metadata: { oneprofile_credit_invoice: "in_earlier" } }])),
      createBalanceTransaction: async (id: string, params: unknown, options: unknown) => (asked.push(["customers.createBalanceTransaction", [id, params, options]]), { id: "cbtxn_new" }),
      listPaymentMethods: (id: string, params: unknown) => (asked.push(["customers.listPaymentMethods", [id, params]]), list([{ card: { fingerprint: "fp_1" } }, { card: null }, { card: { fingerprint: "fp_2" } }])),
    },
    invoices: { retrieve: async (id: string) => ({ id, customer: "cus_1", status: "draft", total: 19900, amount_paid: 0, parent: { subscription_details: { subscription: "sub_1" } } }) },
  };
  const stripe = stripeProvider({ apiKey: async () => "sk_test_fake", client: () => client as unknown as Stripe });
  assert.equal(await stripe.creditCustomer({ customerId: "cus_1", cents: 5000, invoiceId: "in_earlier" }), "cbtxn_earlier", "put there already");
  assert.equal(await stripe.creditCustomer({ customerId: "cus_1", cents: 5000, invoiceId: "in_1" }), "cbtxn_new");
  assert.deepEqual(asked.at(-1), ["customers.createBalanceTransaction", ["cus_1", { amount: -5000, currency: "usd", description: "OneProfile referral credit", metadata: { oneprofile_credit_invoice: "in_1" } }, { idempotencyKey: "oneprofile-credit-in_1" }]]);
  assert.deepEqual(await stripe.cardFingerprints("cus_1"), ["fp_1", "fp_2"]);
  assert.deepEqual(await stripe.invoice("in_1"), { id: "in_1", customerId: "cus_1", subscriptionId: "sub_1", status: "draft", totalCents: 19900, amountPaidCents: 0 });
  assert.equal(webhookEventOf(JSON.parse(eventJson("invoice.created", { id: "in_1", customer: "cus_1", parent: null })) as Stripe.Event).invoiceId, "in_1");
});
