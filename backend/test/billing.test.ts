import assert from "node:assert/strict";
import { test } from "node:test";
import { checkoutHandler } from "../src/handlers/billingCheckout.ts";
import { portalHandler } from "../src/handlers/billingPortal.ts";
import { switchHandler } from "../src/handlers/billingSwitch.ts";
import { meHandler } from "../src/handlers/me.ts";
import { webhookHandler } from "../src/handlers/stripeWebhook.ts";
import type { BillingOptions } from "../src/lib/billing.ts";
import { computerKeyOf } from "../src/lib/computers.ts";
import { logger } from "../src/lib/log.ts";
import type { ProviderSubscription, RunCardSession } from "../src/lib/payments.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { fakeProvider, memorySubscriptions } from "./billingFakes.ts";
import { event, signedIn } from "./events.ts";

const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const DEVICE_KEY = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
const MACHINE_KEY = "q5Yc0b5a4f7e3c1d4e2f9a8b7c6d5e4f3a2bQ5yC0b5";
const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });
const NOW = new Date("2026-10-14T12:00:00Z");
process.env.DOWNLOADS_URL = "https://d1example.cloudfront.net/";

/** A fresh table, provider and handlers around them, for user-123 with the current terms accepted. */
async function setup(options: { terms?: string | null; more?: BillingOptions; owner?: boolean } = {}) {
  const memory = memoryAccounts();
  const { subscriptions, before } = memorySubscriptions(memory);
  const stripe = fakeProvider();
  let now = NOW;
  const deps: BillingOptions = { provider: stripe.provider, subscriptions, users: { verifiedEmail: async () => "sam@example.com" }, now: () => now, log: quiet, ...options.more };
  if (options.terms !== null) await memory.accounts.acceptTerms("user-123", { version: options.terms ?? CURRENT_TERMS, at: "2026-10-14T11:00:00Z", installationId: null, network: null });
  const request = (routeKey: string, more: { body?: unknown; headers?: Record<string, string> } = {}) =>
    signedIn(routeKey, { sub: "user-123", token_use: "access", username: "user-123", device_key: DEVICE_KEY, ...(options.owner ? { "cognito:groups": "[owners]" } : {}) }, { ...(more.body === undefined ? {} : { body: JSON.stringify(more.body) }), headers: { "x-installation-id": INSTALLATION, "x-machine-key": MACHINE_KEY, ...more.headers } });
  const checkout = (plan: unknown, interval?: unknown) => checkoutHandler(() => memory.accounts, deps)(request("POST /billing/checkout", { body: interval === undefined ? { plan } : { plan, interval } }));
  const portal = () => portalHandler(() => memory.accounts, deps)(request("POST /billing/portal", { body: {} }));
  const quote = () => switchHandler(() => memory.accounts, deps)(request("GET /billing/switch"));
  const me = async () => body(await meHandler(() => memory.accounts, { now: () => now, computerKey: async (key) => computerKeyOf(key, "secret-of-the-tests-0123456789abcdef"), provider: stripe.provider, subscriptions, log: quiet })(request("GET /me")));
  const webhook = (delivery: { body: string; isBase64Encoded: boolean; headers: Record<string, string | undefined> }) =>
    webhookHandler(() => memory.accounts, deps)({ ...event("POST /webhooks/stripe"), body: delivery.body, isBase64Encoded: delivery.isBase64Encoded, headers: delivery.headers });
  return { memory, stripe, subscriptions, before, checkout, portal, quote, me, webhook, at: (iso: string) => (now = new Date(iso)) };
}

/** A subscription as Stripe would have it, for the account's customer. */
const subscription = (more: Partial<ProviderSubscription> = {}): ProviderSubscription => ({
  id: "sub_1",
  customerId: "cus_1",
  status: "active",
  interval: "month",
  plan: "pro",
  currentPeriodEnd: "2026-11-14T12:00:00Z",
  cancelsAt: null,
  endedAt: null,
  userId: "user-123",
  itemId: "si_1",
  runFrom: null,
  priceAccount: null,
  discount: null,
  ...more,
});

test("POST /billing/checkout makes the account's Stripe customer once, links it, and opens Checkout for the plan", async () => {
  const { checkout, stripe, memory } = await setup();
  const first = await checkout("pro");
  assert.equal(first.statusCode, 200, first.body);
  assert.deepEqual(body(first), { url: "https://checkout.stripe.com/c/pay/cs_test_pro", opens: "checkout" });
  assert.deepEqual(stripe.calls[0], { call: "createCustomer", userId: "user-123", email: "sam@example.com" });
  assert.deepEqual(stripe.calls.at(-1), {
    call: "createCheckout",
    userId: "user-123",
    customerId: "cus_1",
    plan: "pro",
    interval: "month",
    successUrl: "https://d1example.cloudfront.net/billing/success.html",
    cancelUrl: "https://d1example.cloudfront.net/billing/cancel.html",
  });
  const account = memory.item("USER#user-123", "ACCOUNT");
  assert.deepEqual([account?.providerCustomerId, account?.GSI1PK, account?.GSI1SK], ["cus_1", "CUSTOMER#stripe#cus_1", "USER#user-123"]);
  // Again, for Run: the same customer, none made.
  stripe.calls.length = 0;
  assert.equal(body(await checkout("run")).opens, "checkout");
  assert.deepEqual(stripe.calls.map((c) => c.call), ["liveSubscriptions", "createCheckout"]);
});

test("POST /billing/checkout is for an expired account too, but not before the terms, a disabled account, a removed computer, or a plan that isn't one", async () => {
  const expired = await setup();
  assert.equal((await expired.me()).account.state, "TRIAL");
  expired.memory.put("USER#user-123", "TRIAL", { signupsUsed: 30, usedUpAt: "2026-10-14T12:00:00Z" });
  expired.at("2026-10-14T13:00:00Z");
  assert.equal((await expired.me()).account.state, "EXPIRED");
  assert.equal((await expired.checkout("run")).statusCode, 200, "the trial's sign-ups used: subscribing is what the account can do");

  const before = await setup({ terms: "2025-01" });
  assert.deepEqual([(await before.checkout("pro")).statusCode, body(await before.checkout("pro"))], [403, { error: "terms_required", current: CURRENT_TERMS }]);
  const none = await setup({ terms: null });
  assert.equal((await none.checkout("pro")).statusCode, 403);

  const disabled = await setup();
  disabled.memory.put("USER#user-123", "ACCOUNT", { disabledAt: "2026-10-14T00:00:00Z" });
  assert.deepEqual(body(await disabled.checkout("pro")), { error: "account_disabled" });

  const removed = await setup();
  removed.memory.put("USER#user-123", `DEVICE#${INSTALLATION}`, { status: "REMOVED", cognitoDeviceKey: DEVICE_KEY });
  assert.equal(body(await removed.checkout("pro")).error, "device_removed");

  const bad = await setup();
  for (const plan of [undefined, "enterprise", "starter", 3]) assert.equal((await bad.checkout(plan)).statusCode, 400);
  assert.deepEqual(bad.stripe.calls, [], "nothing asked of Stripe for any of them");
});

test("with a plan on, POST /billing/checkout sells none alongside it: its own plan, a move under way or one not paid up opens the portal; the other is a checkout", async () => {
  const { checkout, stripe, memory } = await setup();
  await checkout("pro");
  stripe.subscriptions.set("sub_1", subscription({ plan: "pro" }));
  // The plan it is on: the portal.
  stripe.calls.length = 0;
  assert.deepEqual(body(await checkout("pro")), { url: "https://billing.stripe.com/p/session/test_1", opens: "portal" });
  assert.deepEqual(stripe.calls.at(-1), { call: "createPortal", customerId: "cus_1", returnUrl: "https://d1example.cloudfront.net/billing/done.html" });
  assert.ok(!stripe.calls.some((c) => c.call === "createCheckout"));
  // Pro, paid, to Run: Run's checkout saves the card; Pro runs on to its period's end (the webhook sets it so).
  assert.deepEqual(body(await checkout("run")), { url: "https://checkout.stripe.com/c/pay/cs_test_run", opens: "checkout" });
  assert.deepEqual(stripe.calls.at(-1), { call: "createCheckout", userId: "user-123", customerId: "cus_1", plan: "run", successUrl: "https://d1example.cloudfront.net/billing/success.html", cancelUrl: "https://d1example.cloudfront.net/billing/cancel.html" });
  // With 2 computers in use: no move to Run, which allows 1, until one is removed. Its 2 people are
  // Run's to keep, as Run takes any number.
  memory.put("USER#user-123", "ACCOUNT", { activeDevices: 2, activeProfiles: 2 });
  stripe.calls.length = 0;
  const refused = await checkout("run");
  assert.deepEqual([refused.statusCode, body(refused)], [409, { error: "plan_too_small", plan: "run", maxDevices: 1, maxProfiles: null, devices: 2, profiles: 2 }]);
  assert.ok(!stripe.calls.some((c) => c.call === "createCheckout" || c.call === "createPortal"));
  memory.put("USER#user-123", "ACCOUNT", { activeDevices: 1 });
  // Past due or unpaid: the portal, where its card is changed, before any move.
  for (const status of ["past_due", "unpaid"]) {
    stripe.subscriptions.set("sub_1", subscription({ plan: "pro", status }));
    assert.equal(body(await checkout("run")).opens, "portal", status);
  }
  // Moving to Run already (Pro ending, Run to follow): the portal, where Pro can be kept instead.
  memory.put("USER#user-123", "SUBSCRIPTION", { provider: "stripe", providerSubscriptionId: "sub_1", plan: "pro", status: "CANCELLED", currentPeriodEnd: "2026-11-14T12:00:00Z", cancelAtPeriodEnd: true, followedBy: "run", lastEventAt: "2026-10-14T12:00:00Z" });
  stripe.subscriptions.set("sub_1", subscription({ plan: "pro", cancelsAt: "2026-11-14T12:00:00Z", runFrom: "2026-11-14T12:00:00Z" }));
  assert.equal(body(await checkout("run")).opens, "portal");
  assert.equal(body(await checkout("pro")).opens, "portal");

  // On Run (no subscription in Stripe: the table's word): Run again is the portal, for its card; Pro
  // a checkout, which once paid takes Run's place, with any number of people; but not with more computers than Pro's 2.
  stripe.subscriptions.delete("sub_1");
  memory.put("USER#user-123", "SUBSCRIPTION", { provider: "stripe", plan: "run", status: "ACTIVE", cancelAtPeriodEnd: false, lastEventAt: "2026-10-14T12:00:00Z", providerSubscriptionId: undefined, followedBy: undefined, currentPeriodEnd: undefined });
  assert.equal(body(await checkout("run")).opens, "portal");
  assert.equal(body(await checkout("pro")).opens, "checkout");
  memory.put("USER#user-123", "ACCOUNT", { activeProfiles: 30 });
  assert.equal(body(await checkout("pro")).opens, "checkout");
  memory.put("USER#user-123", "ACCOUNT", { activeDevices: 3 });
  assert.deepEqual(body(await checkout("pro")), { error: "plan_too_small", plan: "pro", maxDevices: 2, maxProfiles: null, devices: 3, profiles: 30 });
});

test("POST /billing/portal opens the customer's portal, even before the terms are accepted again; without a customer, 409", async () => {
  const fresh = await setup();
  assert.deepEqual([(await fresh.portal()).statusCode, body(await fresh.portal()).error], [409, "no_billing_account"]);
  await fresh.checkout("pro");
  const opened = await fresh.portal();
  assert.deepEqual([opened.statusCode, body(opened)], [200, { url: "https://billing.stripe.com/p/session/test_1" }]);
  assert.deepEqual(fresh.stripe.calls.at(-1), { call: "createPortal", customerId: "cus_1", returnUrl: "https://d1example.cloudfront.net/billing/done.html" });
  // A newer version of the terms to accept, or turned off: the subscription can still be cancelled.
  fresh.memory.put("USER#user-123", "ACCOUNT", { termsVersion: "2025-01", disabledAt: "2026-10-14T00:00:00Z" });
  assert.equal((await fresh.portal()).statusCode, 200);
  fresh.memory.put("USER#user-123", `DEVICE#${INSTALLATION}`, { status: "REMOVED", cognitoDeviceKey: DEVICE_KEY });
  assert.equal(body(await fresh.portal()).error, "device_removed");
});

test("Pro yearly: its checkout from a trial or Run; a monthly Pro's move to it, and back, the portal's confirmation of it; an interval no plan but Pro's has, 400", async () => {
  const { checkout, stripe, memory, me, webhook } = await setup();
  for (const [plan, interval] of [["pro", "week"], ["run", "year"], ["business", "year"], ["pro", 12]] as const) {
    const refused = await checkout(plan, interval);
    assert.deepEqual([refused.statusCode, body(refused).error], [400, "bad_request"], `${plan} ${interval}`);
  }
  assert.ok(!stripe.calls.some((c) => c.call === "createCheckout"));
  // From the trial: Checkout for the yearly price.
  assert.equal(body(await checkout("pro", "year")).opens, "checkout");
  assert.deepEqual([stripe.calls.at(-1)?.call, stripe.calls.at(-1)?.plan, stripe.calls.at(-1)?.interval], ["createCheckout", "pro", "year"]);
  assert.equal(body(await checkout("run", "month")).opens, "checkout", "Run's own interval is no interval at all");
  // Paid: the webhook writes Pro, yearly, renewing in a year.
  stripe.subscriptions.set("sub_1", subscription({ interval: "year", currentPeriodEnd: "2027-10-14T12:00:00Z" }));
  await webhook(stripe.deliver({ type: "checkout.session.completed", subscriptionId: "sub_1", customerId: "cus_1", userId: "user-123" }));
  assert.deepEqual([memory.item("USER#user-123", "SUBSCRIPTION")?.interval, (await me()).account.subscription], ["year", { status: "ACTIVE", plan: "pro", interval: "year", currentPeriodEnd: "2027-10-14T12:00:00Z", cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, discount: null, nextChargeCents: null }]);
  // Yearly already, yearly again: the portal, as for any plan the account is on.
  stripe.calls.length = 0;
  assert.equal(body(await checkout("pro", "year")).opens, "portal");
  assert.deepEqual(stripe.calls.at(-1), { call: "createPortal", customerId: "cus_1", returnUrl: "https://d1example.cloudfront.net/billing/done.html" });
  // Monthly from yearly: the portal, on confirming the move of its item to the monthly price.
  assert.equal(body(await checkout("pro", "month")).opens, "portal");
  assert.deepEqual(stripe.calls.at(-1), { call: "createPortal", customerId: "cus_1", returnUrl: "https://d1example.cloudfront.net/billing/done.html", switchTo: { subscriptionId: "sub_1", itemId: "si_1", interval: "month" } });
  assert.ok(!stripe.calls.some((c) => c.call === "createCheckout"), "never a second subscription");
  // Monthly now, as Stripe says once the move is made: yearly is the portal's move the other way.
  stripe.subscriptions.set("sub_1", subscription({ interval: "month" }));
  await webhook(stripe.deliver({ type: "customer.subscription.updated", subscriptionId: "sub_1", customerId: "cus_1", created: "2026-10-14T12:05:00Z" }));
  assert.equal((await me()).account.subscription.interval, "month");
  assert.equal(body(await checkout("pro", "year")).opens, "portal");
  assert.deepEqual(stripe.calls.at(-1)?.switchTo, { subscriptionId: "sub_1", itemId: "si_1", interval: "year" });
  // Ending (cancelled, or moving to Run), or a payment to fix: the portal's own page, where it is renewed or paid first.
  for (const more of [{ cancelsAt: "2026-11-14T12:00:00Z" }, { status: "past_due" }]) {
    stripe.subscriptions.set("sub_1", subscription({ interval: "month", ...more }));
    stripe.calls.length = 0;
    assert.equal(body(await checkout("pro", "year")).opens, "portal");
    assert.deepEqual(stripe.calls.at(-1), { call: "createPortal", customerId: "cus_1", returnUrl: "https://d1example.cloudfront.net/billing/done.html" }, JSON.stringify(more));
  }
});

test("GET /billing/switch quotes a Pro subscription's move to its other interval, as the portal makes it, and changes nothing; no move to quote, 409 no_switch", async () => {
  const { checkout, quote, stripe, memory } = await setup();
  // A trial: no customer yet, nothing to move.
  assert.deepEqual([(await quote()).statusCode, body(await quote()).error], [409, "no_switch"]);
  await checkout("pro");
  stripe.calls.length = 0;
  // Monthly, on and renewing: what yearly comes to now.
  stripe.subscriptions.set("sub_1", subscription());
  const yearly = await quote();
  assert.equal(yearly.statusCode, 200);
  assert.deepEqual(body(yearly), { interval: "year", priceCents: 69900, unusedCents: 9950, dueCents: 59950, creditCents: 0, renewsAt: "2027-10-14T12:00:00Z", at: "2026-10-14T12:00:00Z" });
  assert.deepEqual(stripe.calls.at(-1), { call: "quoteIntervalSwitch", customerId: "cus_1", subscriptionId: "sub_1", itemId: "si_1", interval: "year" });
  // Yearly: what monthly comes to, the year's unused part left as credit.
  stripe.subscriptions.set("sub_1", subscription({ interval: "year", currentPeriodEnd: "2027-10-14T12:00:00Z" }));
  assert.deepEqual([body(await quote()).interval, body(await quote()).dueCents, body(await quote()).creditCents], ["month", 0, 15050]);
  assert.ok(!stripe.calls.some((c) => ["createCheckout", "createPortal", "changeSubscriptionPrice", "endSubscription"].includes(c.call)), "a quote changes nothing");
  // Ending (cancelled, or moving to Run), a payment to fix, Run, Business, an interval it doesn't know: none.
  for (const more of [{ cancelsAt: "2026-11-14T12:00:00Z" }, { status: "past_due" }, { status: "unpaid" }, { plan: "business" as const }, { interval: null }, { itemId: null }]) {
    stripe.subscriptions.set("sub_1", subscription(more));
    const refused = await quote();
    assert.deepEqual([refused.statusCode, body(refused).error], [409, "no_switch"], JSON.stringify(more));
  }
  stripe.subscriptions.delete("sub_1");
  assert.equal(body(await quote()).error, "no_switch", "no live subscription: Run, or none");
  // Stripe not answering: the request fails, and the app shows the switch without its amounts.
  stripe.subscriptions.set("sub_1", subscription());
  stripe.failing.add("quoteIntervalSwitch");
  assert.equal((await quote()).statusCode, 500);
  // Refused as a checkout is: an account turned off; one invited to Business, offered Business alone.
  stripe.failing.delete("quoteIntervalSwitch");
  memory.put("USER#user-123", "ACCOUNT", { disabledAt: "2026-10-14T11:30:00Z" });
  assert.equal(body(await quote()).error, "account_disabled");
  memory.put("USER#user-123", "ACCOUNT", { disabledAt: undefined });
  memory.put("USER#user-123", "BUSINESS", { priceId: "price_business_1", priceCents: 50000, invitedAt: "2026-10-14T11:00:00Z" });
  assert.equal(body(await quote()).error, "business_invited");
});

test("a trial account checks out Pro and turns ACTIVE through the webhook alone", async () => {
  const { checkout, stripe, me, webhook, memory } = await setup();
  assert.equal((await me()).account.state, "TRIAL");
  await checkout("pro");
  // Paid in Checkout: until Stripe's webhook says so, nothing changes.
  stripe.subscriptions.set("sub_1", subscription());
  assert.equal((await me()).account.state, "TRIAL");
  const completed = await webhook(stripe.deliver({ type: "checkout.session.completed", subscriptionId: "sub_1", customerId: "cus_1", userId: "user-123" }));
  assert.deepEqual([completed.statusCode, body(completed)], [200, { received: true }]);
  const account = (await me()).account;
  assert.deepEqual([account.state, account.plan, account.access, account.subscription], [
    "ACTIVE",
    "pro",
    { allowed: true, reason: "subscription_active" },
    { status: "ACTIVE", plan: "pro", interval: "month", currentPeriodEnd: "2026-11-14T12:00:00Z", cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, discount: null, nextChargeCents: null },
  ]);
  assert.deepEqual(memory.item("USER#user-123", "SUBSCRIPTION"), { provider: "stripe", providerSubscriptionId: "sub_1", plan: "pro", interval: "month", currentPeriodEnd: "2026-11-14T12:00:00Z", cancelAtPeriodEnd: false, lastEventAt: "2026-10-14T12:00:00Z", status: "ACTIVE", discount: null });
  assert.ok(memory.item("WEBHOOK#stripe#evt_1", "EVENT"), "the event is kept, to know it again");
});

test("a discounted Pro is written with its discount and what its next renewal charges, read again on the discount's own events", async () => {
  const { checkout, stripe, me, webhook, memory } = await setup();
  await checkout("pro");
  const freeYear = { percentOff: 100, amountOffCents: null, until: "2027-11-14T12:00:00Z" };
  stripe.subscriptions.set("sub_1", subscription({ discount: freeYear }));
  stripe.nextCharges.set("sub_1", 0);
  await webhook(stripe.deliver({ type: "customer.subscription.updated", subscriptionId: "sub_1", customerId: "cus_1", created: "2026-10-20T12:00:00Z" }));
  assert.deepEqual(stripe.calls.at(-1), { call: "nextChargeCents", customerId: "cus_1", subscriptionId: "sub_1" });
  assert.deepEqual([memory.item("USER#user-123", "SUBSCRIPTION")?.discount, memory.item("USER#user-123", "SUBSCRIPTION")?.nextChargeCents], [freeYear, 0]);
  let view = (await me()).account.subscription;
  assert.deepEqual([view.status, view.currentPeriodEnd, view.discount, view.nextChargeCents], ["ACTIVE", "2026-11-14T12:00:00Z", freeYear, 0]);

  // Taken off in Stripe's Dashboard: its own event reads the subscription again, with no discount and no preview.
  stripe.subscriptions.set("sub_1", subscription());
  stripe.calls.length = 0;
  const deleted = await webhook(stripe.deliver({ type: "customer.discount.deleted", subscriptionId: "sub_1", customerId: "cus_1", created: "2026-10-21T12:00:00Z" }));
  assert.equal(deleted.statusCode, 200);
  assert.deepEqual(stripe.calls.map((c) => c.call), ["subscription"]);
  view = (await me()).account.subscription;
  assert.deepEqual([view.discount, view.nextChargeCents, memory.item("USER#user-123", "SUBSCRIPTION")?.lastEventAt], [null, null, "2026-10-21T12:00:00Z"]);

  // 20% off, its preview failing: the discount is written still, without the charge.
  const fifth = { percentOff: 20, amountOffCents: null, until: null };
  stripe.subscriptions.set("sub_1", subscription({ discount: fifth }));
  stripe.failing.add("nextChargeCents");
  await webhook(stripe.deliver({ type: "customer.discount.created", subscriptionId: "sub_1", customerId: "cus_1", created: "2026-10-22T12:00:00Z" }));
  view = (await me()).account.subscription;
  assert.deepEqual([view.discount, view.nextChargeCents], [fifth, null]);
  stripe.failing.delete("nextChargeCents");

  // Cancelled at the period's end: nothing more charged, so no preview, and the card says it ends.
  stripe.subscriptions.set("sub_1", subscription({ discount: fifth, cancelsAt: "2026-11-14T12:00:00Z" }));
  stripe.calls.length = 0;
  await webhook(stripe.deliver({ type: "customer.subscription.updated", subscriptionId: "sub_1", customerId: "cus_1", created: "2026-10-23T12:00:00Z" }));
  assert.deepEqual(stripe.calls.map((c) => c.call), ["subscription"]);
  view = (await me()).account.subscription;
  assert.deepEqual([view.status, view.discount, view.nextChargeCents], ["CANCELLED", null, null]);
});

test("a Pro written before discounts has its discount read from Stripe at GET /me, once, nothing changed in Stripe; one Stripe can't say is left for the next", async () => {
  const { stripe, me, memory } = await setup();
  // The captain's customer: Pro since before the release, a free year put on it in the Dashboard.
  const old = { provider: "stripe", providerSubscriptionId: "sub_1", plan: "pro", interval: "month", currentPeriodEnd: "2026-11-14T12:00:00Z", cancelAtPeriodEnd: false, lastEventAt: "2026-10-01T12:00:00Z", status: "ACTIVE" };
  memory.put("USER#user-123", "SUBSCRIPTION", old);
  const freeYear = { percentOff: 100, amountOffCents: null, until: "2027-11-14T12:00:00Z" };
  stripe.subscriptions.set("sub_1", subscription({ discount: freeYear }));
  stripe.nextCharges.set("sub_1", 0);
  stripe.failing.add("subscription");
  let view = (await me()).account.subscription;
  assert.deepEqual([view.status, view.discount, view.nextChargeCents, memory.item("USER#user-123", "SUBSCRIPTION")?.discount], ["ACTIVE", null, null, undefined], "Stripe not answering: as it was, to be read again");
  stripe.failing.delete("subscription");
  stripe.calls.length = 0;
  view = (await me()).account.subscription;
  assert.deepEqual([view.discount, view.nextChargeCents], [freeYear, 0]);
  assert.deepEqual(stripe.calls.map((c) => c.call), ["subscription", "nextChargeCents"], "only read");
  assert.deepEqual(memory.item("USER#user-123", "SUBSCRIPTION"), { ...old, discount: freeYear, nextChargeCents: 0 }, "filled in, its last event the same");
  stripe.calls.length = 0;
  assert.deepEqual((await me()).account.subscription.discount, freeYear);
  assert.equal(stripe.calls.length, 0, "once");

  // One without a discount is said so once; one set to end in Stripe has none to say; Run's and a cancelled one are never read.
  memory.remove("USER#user-123", "SUBSCRIPTION");
  memory.put("USER#user-123", "SUBSCRIPTION", old);
  stripe.subscriptions.set("sub_1", subscription({ discount: freeYear, cancelsAt: "2026-11-14T12:00:00Z" }));
  stripe.calls.length = 0;
  assert.equal((await me()).account.subscription.discount, null);
  assert.deepEqual([stripe.calls.map((c) => c.call), memory.item("USER#user-123", "SUBSCRIPTION")?.discount], [["subscription"], null]);
  memory.remove("USER#user-123", "SUBSCRIPTION");
  memory.put("USER#user-123", "SUBSCRIPTION", { ...old, status: "CANCELLED", cancelAtPeriodEnd: true });
  stripe.calls.length = 0;
  await me();
  assert.equal(stripe.calls.length, 0);
});

test("GET /me's discount never undoes a newer event's item: written only on the item it read", async () => {
  const { memory, subscriptions } = await setup();
  const old = { provider: "stripe", providerSubscriptionId: "sub_1", plan: "pro", status: "ACTIVE", lastEventAt: "2026-10-01T12:00:00Z" };
  memory.put("USER#user-123", "SUBSCRIPTION", { ...old, lastEventAt: "2026-10-20T12:00:00Z", discount: null });
  assert.equal(await subscriptions.fillDiscount("user-123", old, { percentOff: 100, amountOffCents: null, until: null }, 0), false);
  assert.equal(memory.item("USER#user-123", "SUBSCRIPTION")?.discount, null);
});

test("the webhook refuses a forged, tampered or unsigned request, and writes nothing", async () => {
  const { stripe, webhook, memory } = await setup();
  const before = memory.keys().length;
  const good = stripe.deliver({ type: "customer.subscription.updated", subscriptionId: "sub_1", customerId: "cus_1" });
  stripe.subscriptions.set("sub_1", subscription());
  for (const forged of [
    { ...good, headers: { "stripe-signature": "t=1,v1=forged" } },
    { ...good, body: good.body.replace("updated", "deleted") },
    { ...good, headers: {} },
  ]) {
    const refused = await webhook(forged);
    assert.deepEqual([refused.statusCode, body(refused)], [400, { error: "signature_invalid" }]);
  }
  assert.equal(memory.keys().length, before);
  assert.ok(!stripe.calls.some((c) => c.call === "subscription"), "Stripe isn't asked anything for a request that isn't its");
});

test("the webhook reads a base64 body as its bytes, ignores events it doesn't act on, and an event seen before changes nothing", async () => {
  const { checkout, stripe, webhook, memory, at } = await setup();
  await checkout("pro");
  stripe.subscriptions.set("sub_1", subscription());
  const delivery = stripe.deliver({ type: "customer.subscription.created", subscriptionId: "sub_1", customerId: "cus_1" }, { base64: true });
  assert.equal((await webhook(delivery)).statusCode, 200);
  assert.equal(memory.item("USER#user-123", "SUBSCRIPTION")?.status, "ACTIVE");
  // The same event again (Stripe retries), after the subscription changed: it changes nothing. Stripe is
  // asked for the subscription only for a move to Run to take off, which a failure may have left on.
  stripe.subscriptions.set("sub_1", subscription({ status: "past_due" }));
  stripe.calls.length = 0;
  at("2026-10-14T12:05:00Z");
  assert.equal((await webhook(delivery)).statusCode, 200);
  assert.equal(memory.item("USER#user-123", "SUBSCRIPTION")?.status, "ACTIVE");
  assert.deepEqual(stripe.calls, [{ call: "subscription", id: "sub_1" }]);
  const ignored = await webhook(stripe.deliver({ type: "customer.created", customerId: "cus_1" }));
  assert.deepEqual([ignored.statusCode, body(ignored)], [200, { received: true }]);
  assert.equal(memory.item("WEBHOOK#stripe#evt_2", "EVENT"), undefined, "an event it doesn't act on isn't kept");
});

test("each event reads the subscription again from Stripe; an older one than the last written changes nothing", async () => {
  const { checkout, stripe, webhook, me, memory, at } = await setup();
  await checkout("pro");
  stripe.subscriptions.set("sub_1", subscription());
  await webhook(stripe.deliver({ type: "customer.subscription.created", subscriptionId: "sub_1", created: "2026-10-14T12:00:00Z" }));
  // The renewal fails: the event's body could say anything, the subscription read from Stripe is past due.
  at("2026-11-14T13:00:00Z");
  stripe.subscriptions.set("sub_1", subscription({ status: "past_due", currentPeriodEnd: "2026-12-14T12:00:00Z" }));
  await webhook(stripe.deliver({ type: "invoice.payment_failed", subscriptionId: "sub_1", created: "2026-11-14T13:00:00Z" }));
  let account = (await me()).account;
  assert.deepEqual([account.state, account.access, account.subscription.graceEndsAt], ["PAST_DUE", { allowed: true, reason: "past_due_grace" }, "2026-11-17T13:00:00Z"]);
  // A delivery from before it, late: recorded, changing nothing.
  await webhook(stripe.deliver({ type: "invoice.paid", subscriptionId: "sub_1", created: "2026-10-14T12:00:01Z" }));
  assert.equal(memory.item("USER#user-123", "SUBSCRIPTION")?.lastEventAt, "2026-11-14T13:00:00Z");
  assert.ok(memory.item("WEBHOOK#stripe#evt_3", "EVENT"));
  // 3 days on, unpaid: no access; paid then: ACTIVE.
  at("2026-11-17T13:00:00Z");
  account = (await me()).account;
  assert.deepEqual([account.state, account.access], ["PAST_DUE", { allowed: false, reason: "payment_past_due" }]);
  stripe.subscriptions.set("sub_1", subscription({ currentPeriodEnd: "2026-12-14T12:00:00Z" }));
  await webhook(stripe.deliver({ type: "invoice.paid", subscriptionId: "sub_1", created: "2026-11-17T14:00:00Z" }));
  assert.equal((await me()).account.state, "ACTIVE");
});

test("cancelled at the period's end keeps access until it, then expires", async () => {
  const { checkout, stripe, webhook, me, at } = await setup();
  await checkout("pro");
  stripe.subscriptions.set("sub_1", subscription());
  await webhook(stripe.deliver({ type: "checkout.session.completed", subscriptionId: "sub_1", userId: "user-123" }));
  assert.deepEqual([(await me()).account.plan, (await me()).entitlements.maxDevices], ["pro", 2]);
  stripe.subscriptions.set("sub_1", subscription({ cancelsAt: "2026-11-14T12:00:00Z" }));
  await webhook(stripe.deliver({ type: "customer.subscription.updated", subscriptionId: "sub_1", created: "2026-10-14T12:20:00Z" }));
  at("2026-11-14T11:59:59Z");
  assert.deepEqual((await me()).account.access, { allowed: true, reason: "cancelled_until_period_end" });
  at("2026-11-14T12:00:01Z");
  stripe.subscriptions.set("sub_1", subscription({ status: "canceled", endedAt: "2026-11-14T12:00:00Z", cancelsAt: "2026-11-14T12:00:00Z" }));
  await webhook(stripe.deliver({ type: "customer.subscription.deleted", subscriptionId: "sub_1", created: "2026-11-14T12:00:00Z" }));
  const account = (await me()).account;
  assert.deepEqual([account.state, account.access.reason, account.subscription.status], ["EXPIRED", "subscription_ended", "CANCELLED"]);
});

/** A setup-mode Checkout session that saved a card for Run, as Stripe has it once complete. */
const runCard = (more: Partial<RunCardSession> = {}): RunCardSession => ({ id: "cs_setup_1", customerId: "cus_1", userId: "user-123", saved: true, paymentMethodId: "pm_run_1", ...more });

test("Run: the card saved through Checkout is the customer's default, and the account is on Run from then, nothing charged", async () => {
  const { checkout, stripe, webhook, me, memory } = await setup();
  await checkout("run");
  stripe.setups.set("cs_setup_1", runCard());
  stripe.calls.length = 0;
  const done = await webhook(stripe.deliver({ type: "checkout.session.completed", sessionId: "cs_setup_1", mode: "setup", customerId: "cus_1", userId: "user-123", created: "2026-10-14T12:05:00Z" }));
  assert.equal(done.statusCode, 200);
  assert.deepEqual(stripe.calls, [
    { call: "runCardSession", id: "cs_setup_1" },
    { call: "useCardForRuns", customerId: "cus_1", paymentMethodId: "pm_run_1" },
    { call: "liveSubscriptions", customerId: "cus_1" },
  ]);
  assert.deepEqual(memory.item("USER#user-123", "SUBSCRIPTION"), { provider: "stripe", plan: "run", status: "ACTIVE", cancelAtPeriodEnd: false, lastEventAt: "2026-10-14T12:05:00Z" });
  const account = (await me()).account;
  assert.deepEqual([account.state, account.plan, account.subscription, account.usage], ["ACTIVE", "run", { status: "ACTIVE", plan: "run", interval: null, currentPeriodEnd: null, cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, discount: null, nextChargeCents: null }, { runs: 0, centsPerRun: 5000, chargedCents: 0 }]);
  assert.equal((await me()).entitlements.maxDevices, 1);
  assert.deepEqual(stripe.kept(), [], "nothing charged");
  // A session not complete, or no card saved: nothing written. A run's own payment page: not the webhook's.
  stripe.setups.set("cs_setup_2", runCard({ id: "cs_setup_2", saved: false, paymentMethodId: null }));
  await webhook(stripe.deliver({ type: "checkout.session.completed", sessionId: "cs_setup_2", mode: "setup", created: "2026-10-14T12:06:00Z" }));
  assert.equal(memory.item("USER#user-123", "SUBSCRIPTION")?.lastEventAt, "2026-10-14T12:05:00Z");
  stripe.calls.length = 0;
  await webhook(stripe.deliver({ type: "checkout.session.completed", sessionId: "cs_run_1", mode: "payment", created: "2026-10-14T12:07:00Z" }));
  assert.deepEqual(stripe.calls, []);
});

test("Pro to Run: the card is saved at the switch, Pro runs to the end of the month paid for, nothing prorated or refunded, and Run follows it", async () => {
  const { checkout, stripe, webhook, me, memory, at } = await setup();
  await checkout("pro");
  stripe.subscriptions.set("sub_1", subscription());
  await webhook(stripe.deliver({ type: "checkout.session.completed", subscriptionId: "sub_1", userId: "user-123", created: "2026-10-14T12:00:00Z" }));
  // Switch to Run: its checkout saves the card, and Pro is set to end at its period's end, then Run.
  await checkout("run");
  stripe.setups.set("cs_setup_1", runCard());
  await webhook(stripe.deliver({ type: "checkout.session.completed", sessionId: "cs_setup_1", mode: "setup", customerId: "cus_1", created: "2026-10-14T12:10:00Z" }));
  assert.deepEqual(stripe.calls.filter((c) => c.call === "moveToRunAtPeriodEnd" || c.call === "useCardForRuns").map((c) => c.call), ["useCardForRuns", "moveToRunAtPeriodEnd"]);
  assert.deepEqual([stripe.subscriptions.get("sub_1")?.cancelsAt, stripe.subscriptions.get("sub_1")?.runFrom], ["2026-11-14T12:00:00Z", "2026-11-14T12:00:00Z"]);
  assert.equal(memory.item("USER#user-123", "SUBSCRIPTION")?.plan, "pro", "Pro until Pro's own event says it ends");
  await webhook(stripe.deliver({ type: "customer.subscription.updated", subscriptionId: "sub_1", created: "2026-10-14T12:10:01Z" }));
  let account = (await me()).account;
  assert.deepEqual([account.state, account.plan, account.subscription], ["CANCELLED", "pro", { status: "CANCELLED", plan: "pro", interval: "month", currentPeriodEnd: "2026-11-14T12:00:00Z", cancelAtPeriodEnd: true, graceEndsAt: null, followedBy: "run", discount: null, nextChargeCents: null }]);
  assert.deepEqual([(await me()).entitlements.maxDevices, (await me()).entitlements.maxProfiles], [2, null], "Pro's, for the month paid for");
  // Its end passed, before Stripe's event about it came: Run already, by the server's clock.
  at("2026-11-14T12:00:01Z");
  account = (await me()).account;
  assert.deepEqual([account.state, account.plan, account.access, account.usage], ["ACTIVE", "run", { allowed: true, reason: "subscription_active" }, { runs: 0, centsPerRun: 5000, chargedCents: 0 }]);
  // Stripe ended it: Run's item written.
  stripe.subscriptions.set("sub_1", subscription({ status: "canceled", endedAt: "2026-11-14T12:00:00Z", cancelsAt: "2026-11-14T12:00:00Z", runFrom: "2026-11-14T12:00:00Z" }));
  await webhook(stripe.deliver({ type: "customer.subscription.deleted", subscriptionId: "sub_1", created: "2026-11-14T12:00:02Z" }));
  assert.deepEqual(memory.item("USER#user-123", "SUBSCRIPTION"), { provider: "stripe", plan: "run", status: "ACTIVE", cancelAtPeriodEnd: false, lastEventAt: "2026-11-14T12:00:02Z" });
  assert.deepEqual([(await me()).entitlements.maxDevices, (await me()).entitlements.maxProfiles], [1, null], "Run's");
  // A later event of the old Pro's (its last invoice): Run stands.
  await webhook(stripe.deliver({ type: "invoice.paid", subscriptionId: "sub_1", created: "2026-11-14T12:00:03Z" }));
  assert.equal((await me()).account.plan, "run");
});

test("a Pro kept after its move to Run (renewed in the portal) has the move taken off: a later cancelling ends it, with no Run after", async () => {
  const { stripe, webhook, me, memory, at } = await setup();
  stripe.subscriptions.set("sub_1", subscription({ cancelsAt: "2026-11-14T12:00:00Z", runFrom: "2026-11-14T12:00:00Z" }));
  await webhook(stripe.deliver({ type: "customer.subscription.updated", subscriptionId: "sub_1", customerId: "cus_1", userId: "user-123", created: "2026-10-14T12:00:00Z" }));
  assert.equal(memory.item("USER#user-123", "SUBSCRIPTION")?.followedBy, "run");
  stripe.subscriptions.set("sub_1", subscription({ runFrom: "2026-11-14T12:00:00Z" }));
  await webhook(stripe.deliver({ type: "customer.subscription.updated", subscriptionId: "sub_1", created: "2026-10-14T12:05:00Z" }));
  assert.deepEqual(stripe.calls.filter((c) => c.call === "dropRunMove"), [{ call: "dropRunMove", id: "sub_1" }]);
  assert.deepEqual([memory.item("USER#user-123", "SUBSCRIPTION")?.status, memory.item("USER#user-123", "SUBSCRIPTION")?.followedBy], ["ACTIVE", undefined]);
  stripe.subscriptions.set("sub_1", subscription({ cancelsAt: "2026-11-14T12:00:00Z" }));
  await webhook(stripe.deliver({ type: "customer.subscription.updated", subscriptionId: "sub_1", created: "2026-10-14T12:10:00Z" }));
  at("2026-11-14T12:00:01Z");
  assert.deepEqual([(await me()).account.state, (await me()).account.access.reason], ["EXPIRED", "subscription_ended"]);
});

test("a move to Run whose Pro Stripe failed to set is set at the event's retry", async () => {
  const { stripe, webhook, memory } = await setup();
  memory.put("USER#user-123", "ACCOUNT", { providerCustomerId: "cus_1", GSI1PK: "CUSTOMER#stripe#cus_1", GSI1SK: "USER#user-123" });
  stripe.subscriptions.set("sub_1", subscription());
  stripe.setups.set("cs_setup_1", runCard());
  const delivery = stripe.deliver({ type: "checkout.session.completed", sessionId: "cs_setup_1", mode: "setup", created: "2026-10-14T12:10:00Z" });
  stripe.failing.add("moveToRunAtPeriodEnd");
  assert.equal((await webhook(delivery)).statusCode, 500, "Stripe is to deliver it again");
  assert.equal(memory.item("WEBHOOK#stripe#evt_1", "EVENT"), undefined, "not handled yet");
  stripe.failing.clear();
  assert.equal((await webhook(delivery)).statusCode, 200);
  assert.equal(stripe.subscriptions.get("sub_1")?.runFrom, "2026-11-14T12:00:00Z");
});

test("the webhook finds the account by its customer, or by the checkout's user id when the customer is linked to none, and no other", async () => {
  const { stripe, webhook, memory } = await setup();
  // A customer the account isn't linked to yet (made elsewhere): the checkout's client_reference_id links it.
  stripe.subscriptions.set("sub_9", subscription({ id: "sub_9", customerId: "cus_9", userId: null }));
  await webhook(stripe.deliver({ type: "checkout.session.completed", subscriptionId: "sub_9", customerId: "cus_9", userId: "user-123" }));
  assert.equal(memory.item("USER#user-123", "ACCOUNT")?.providerCustomerId, "cus_9");
  assert.equal(memory.item("USER#user-123", "SUBSCRIPTION")?.providerSubscriptionId, "sub_9");
  // Another customer naming the same account: not its, as it is linked to cus_9.
  stripe.subscriptions.set("sub_8", subscription({ id: "sub_8", customerId: "cus_8", userId: "user-123" }));
  await webhook(stripe.deliver({ type: "customer.subscription.created", subscriptionId: "sub_8", created: "2026-10-14T12:30:00Z" }));
  assert.equal(memory.item("USER#user-123", "SUBSCRIPTION")?.providerSubscriptionId, "sub_9");
  // An account that doesn't exist, or a subscription Stripe no longer has: recorded, nothing written.
  stripe.subscriptions.set("sub_7", subscription({ id: "sub_7", customerId: "cus_7", userId: "nobody" }));
  for (const subscriptionId of ["sub_7", "sub_missing"]) assert.equal((await webhook(stripe.deliver({ type: "customer.subscription.updated", subscriptionId }))).statusCode, 200);
  assert.equal(memory.item("USER#nobody", "SUBSCRIPTION"), undefined);
});

test("two events written at once: the second reads the item again rather than undo the first", async () => {
  const { checkout, stripe, webhook, memory, before } = await setup();
  await checkout("pro");
  stripe.subscriptions.set("sub_1", subscription());
  await webhook(stripe.deliver({ type: "customer.subscription.created", subscriptionId: "sub_1", created: "2026-10-14T12:00:00Z" }));
  // Another delivery writes a later event between this one's read and its write.
  let raced = false;
  before.record = () => {
    if (raced) return;
    raced = true;
    memory.put("USER#user-123", "SUBSCRIPTION", { lastEventAt: "2026-10-14T12:01:00Z", status: "PAST_DUE", pastDueSince: "2026-10-14T12:01:00Z" });
  };
  stripe.subscriptions.set("sub_1", subscription({ status: "past_due" }));
  assert.equal((await webhook(stripe.deliver({ type: "invoice.payment_failed", subscriptionId: "sub_1", created: "2026-10-14T12:00:30Z" }))).statusCode, 200);
  assert.deepEqual([memory.item("USER#user-123", "SUBSCRIPTION")?.lastEventAt, memory.item("USER#user-123", "SUBSCRIPTION")?.pastDueSince], ["2026-10-14T12:01:00Z", "2026-10-14T12:01:00Z"], "the later one stands");
});

test("the owner's account and a running tester's are never offered a checkout; a tester keeps the portal, and an ended one may subscribe", async () => {
  const owner = await setup({ owner: true });
  assert.deepEqual([(await owner.checkout("pro")).statusCode, body(await owner.checkout("pro")).error], [403, "billing_exempt"]);
  assert.deepEqual(owner.stripe.calls, [], "nothing asked of Stripe");
  assert.equal(body(await owner.portal()).error, "no_billing_account", "the owner, who can't check out, has no customer");

  const tester = await setup();
  await tester.checkout("run");
  tester.memory.put("USER#user-123", "TESTER", { grantedBy: "owner-1", grantedAt: "2026-10-14T00:00:00Z", endsAt: "2026-11-01T00:00:00Z" });
  tester.stripe.calls.length = 0;
  assert.equal(body(await tester.checkout("pro")).error, "billing_exempt");
  assert.deepEqual(tester.stripe.calls, []);
  assert.equal((await tester.portal()).statusCode, 200, "a customer made a tester can still end the subscription it had");
  tester.at("2026-11-01T00:00:00Z");
  assert.equal(body(await tester.checkout("pro")).opens, "checkout", "its grant over, it subscribes like anyone");
  tester.memory.put("USER#user-123", "TESTER", { cancelledAt: "2026-10-20T00:00:00Z" });
  tester.at("2026-10-21T00:00:00Z");
  assert.equal(body(await tester.checkout("pro")).opens, "checkout", "cancelled, the same");
});

test("a tester's subscription from before its grant is written as Stripe says, its TESTER state winning while the grant runs", async () => {
  const { checkout, stripe, webhook, me, memory, at } = await setup();
  await checkout("run");
  memory.put("USER#user-123", "TESTER", { grantedBy: "owner-1", grantedAt: "2026-10-14T00:00:00Z", endsAt: "2026-11-01T00:00:00Z" });
  stripe.subscriptions.set("sub_1", subscription({ status: "past_due" }));
  await webhook(stripe.deliver({ type: "invoice.payment_failed", subscriptionId: "sub_1" }));
  assert.equal(memory.item("USER#user-123", "SUBSCRIPTION")?.status, "PAST_DUE");
  assert.deepEqual([(await me()).account.state, (await me()).account.access.allowed], ["TESTER", true], "no payment counts against it");
  at("2026-11-01T00:00:00Z");
  assert.deepEqual([(await me()).account.state, (await me()).account.access.reason], ["PAST_DUE", "payment_past_due"], "after the grant, the subscription as it truly is");
});
