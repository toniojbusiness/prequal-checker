import assert from "node:assert/strict";
import { test } from "node:test";
import { createHandler } from "../src/handlers/adminBusinessCreate.ts";
import { endHandler } from "../src/handlers/adminBusinessEnd.ts";
import { listHandler } from "../src/handlers/adminBusinessList.ts";
import { priceHandler } from "../src/handlers/adminBusinessPrice.ts";
import { checkoutHandler } from "../src/handlers/billingCheckout.ts";
import { registerHandler } from "../src/handlers/devicesRegister.ts";
import { meHandler } from "../src/handlers/me.ts";
import { claimHandler } from "../src/handlers/profilesClaim.ts";
import { leaseHandler } from "../src/handlers/sessionsLease.ts";
import { webhookHandler } from "../src/handlers/stripeWebhook.ts";
import type { BusinessItem } from "../src/lib/accounts.ts";
import { accountStatus } from "../src/lib/accountState.ts";
import { businessState, noteOf, priceCentsOf } from "../src/lib/business.ts";
import { logger } from "../src/lib/log.ts";
import type { ProviderSubscription } from "../src/lib/payments.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import type { Directory } from "../src/lib/testers.ts";
import { memoryAccounts } from "./accounts.ts";
import { fakeProvider, memorySubscriptions } from "./billingFakes.ts";
import { event, signedIn } from "./events.ts";

// OneProfile Business (docs/api-contract.md, the /admin/business routes): only the owner invites an
// account, at a price of its own in Stripe; only an invited account checks it out, at that price;
// the webhook writes it only for the account its price was made for; its computers are unlimited
// and each holds a session of its own; and the owner changes its price and ends its access.

const OWNER = "0a000000-0000-4000-8000-00000000000a";
const PRO = "0c000000-0000-4000-8000-00000000000c";
const A = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const B = "1c6b5f8e-4d2e-4f3a-8b9c-8d7e6f5a4b3c";
const KEY_A = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
const KEY_B = "us-east-1_bbbbbbbb-0000-4000-8000-000000000002";
const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });
const SESSION = { sessionId: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a", acquiredAt: "2026-10-14T00:00:00Z", renewedAt: "2026-10-14T00:00:00Z", leaseUntil: "2100-01-01T00:00:00Z", expiresAt: 0 };
process.env.DOWNLOADS_URL = "https://d1example.cloudfront.net/";

/** The user pool's accounts by email, as the tester tests' is. */
function pool() {
  const users = new Map<string, { userId: string; signedIn: boolean }>();
  let next = 1;
  const directory: Directory = {
    async invite(email) {
      const found = users.get(email);
      if (found) return { userId: found.userId, created: false, temporaryPassword: null, signedIn: found.signedIn };
      const userId = `b0000000-0000-4000-8000-${String(next++).padStart(12, "0")}`;
      users.set(email, { userId, signedIn: false });
      return { userId, created: true, temporaryPassword: `Temp-${next}-Aa9!xxxxxxxx`, signedIn: false };
    },
    async describe(userId) {
      for (const [email, user] of users) if (user.userId === userId) return { email, signedIn: user.signedIn };
      return null;
    },
  };
  return { users, directory };
}

async function setUp() {
  const memory = memoryAccounts();
  const { subscriptions } = memorySubscriptions(memory);
  const stripe = fakeProvider();
  const { users, directory } = pool();
  users.set("owner@example.com", { userId: OWNER, signedIn: true });
  users.set("pro@example.com", { userId: PRO, signedIn: true });
  let clock = new Date("2026-10-14T12:00:00Z");
  const now = () => clock;
  /** An account with the terms accepted and computer A active, holding the session. */
  const ready = async (userId: string) => {
    await memory.accounts.acceptTerms(userId, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
    memory.put(`USER#${userId}`, `DEVICE#${A}`, { installationId: A, status: "ACTIVE", cognitoDeviceKey: KEY_A, label: "Front desk", platform: "win32" });
    memory.put(`USER#${userId}`, "ACCOUNT", { activeDevices: 1 });
  };
  await ready(OWNER);
  memory.put(`USER#${OWNER}`, "LEASE", { installationId: A, ...SESSION });
  await ready(PRO);
  memory.put(`USER#${PRO}`, "LEASE", { installationId: A, ...SESSION });
  memory.put(`USER#${PRO}`, "SUBSCRIPTION", { status: "ACTIVE", plan: "pro", provider: "stripe", providerSubscriptionId: "sub_pro", currentPeriodEnd: "2026-11-14T12:00:00Z" });

  const business = { now, directory, provider: stripe.provider, log: quiet };
  const billing = { provider: stripe.provider, subscriptions, users: { verifiedEmail: async () => "ops@acme.example" }, now, log: quiet };
  const device = { now, secret: async () => "secret-of-the-tests-0123456789abcdef", users: { forgetDevice: async () => undefined }, log: quiet };
  const handlers = {
    create: createHandler(() => memory.accounts, business),
    list: listHandler(() => memory.accounts, business),
    price: priceHandler(() => memory.accounts, business),
    end: endHandler(() => memory.accounts, business),
    checkout: checkoutHandler(() => memory.accounts, billing),
    me: meHandler(() => memory.accounts, { now, computerKey: async () => "computer-key", log: quiet }),
    lease: leaseHandler(() => memory.accounts, device),
    register: registerHandler(() => memory.accounts, device),
    claim: claimHandler(() => memory.accounts, device),
  };
  const webhook = webhookHandler(() => memory.accounts, billing);
  /** Who asks: their user id, the owner's group or not, and from which computer (A by default). */
  const as = (userId: string, request: { owner?: boolean; installation?: string; deviceKey?: string } = {}) => {
    const claims = { sub: userId, token_use: "access", username: userId, device_key: request.deviceKey ?? KEY_A, ...(request.owner ? { "cognito:groups": "[owners]" } : {}) };
    // Each computer its own machine key: one computer's installations replace each other's device.
    const installation = request.installation ?? A;
    const headers = { "x-installation-id": installation, "x-machine-key": installation.replaceAll("-", "").padEnd(43, "Q") };
    const call = (handler: (e: never) => Promise<{ statusCode: number; body?: string }>, routeKey: string, payload?: unknown, path?: Record<string, string>) =>
      handler({ ...signedIn(routeKey, claims, { headers, ...(payload === undefined ? {} : { body: JSON.stringify(payload) }) }), ...(path ? { pathParameters: path } : {}) } as never);
    return {
      invite: (payload: unknown) => call(handlers.create, "POST /admin/business", payload),
      list: () => call(handlers.list, "GET /admin/business"),
      price: (target: string, priceCents: unknown) => call(handlers.price, "POST /admin/business/{userId}/price", { priceCents }, { userId: target }),
      end: (target: string, when: unknown) => call(handlers.end, "POST /admin/business/{userId}/end", { when }, { userId: target }),
      checkout: (plan: unknown) => call(handlers.checkout, "POST /billing/checkout", { plan }),
      me: async () => body(await call(handlers.me, "GET /me")),
      lease: (payload: unknown = {}) => call(handlers.lease, "POST /sessions/lease", payload),
      register: () => call(handlers.register, "POST /devices/register", { platform: "win32", appVersion: "1.2.2", label: "Desk" }),
      claim: (fingerprint: string) => call(handlers.claim, "POST /profiles/claim", { fingerprint, profile: "p".repeat(22) }),
    };
  };
  const owner = as(OWNER, { owner: true });
  /** The owner invites `email` at `priceCents`, and the account gets ready: the terms accepted, computer A. */
  const invited = async (email = "ops@acme.example", priceCents = 49900) => {
    const answer = await owner.invite({ email, priceCents, note: "Acme Lending, 12 seats" });
    assert.equal(answer.statusCode, 200, answer.body);
    const { business: view, temporaryPassword } = body(answer);
    await ready(view.userId);
    return { userId: view.userId as string, view, temporaryPassword: temporaryPassword as string | undefined };
  };
  /** Stripe's Business subscription for `userId` on the price made for it, and the webhook's event about it. */
  const subscribed = async (userId: string, more: Partial<ProviderSubscription> = {}) => {
    const customerId = String(memory.item(`USER#${userId}`, "ACCOUNT")?.providerCustomerId ?? "cus_1");
    const subscription: ProviderSubscription = { id: `sub_${userId.slice(-4)}`, customerId, status: "active", plan: "business", interval: "month", currentPeriodEnd: "2026-11-14T12:00:00Z", cancelsAt: null, endedAt: null, userId, itemId: "si_1", runFrom: null, priceAccount: userId, discount: null, ...more };
    stripe.subscriptions.set(subscription.id, subscription);
    const delivery = stripe.deliver({ type: "customer.subscription.updated", subscriptionId: subscription.id, customerId, created: clock.toISOString() });
    const answer = await webhook({ ...event("POST /webhooks/stripe"), body: delivery.body, isBase64Encoded: delivery.isBase64Encoded, headers: delivery.headers });
    assert.equal(answer.statusCode, 200);
    return subscription;
  };
  return { ...memory, stripe, users, as, owner, invited, subscribed, advance: (ms: number) => void (clock = new Date(clock.getTime() + ms)) };
}

test("a price is a whole number of cents from $1 to Stripe's most, and a note up to 200 characters without control characters", () => {
  for (const good of [100, 49900, 99_999_999]) assert.equal(priceCentsOf(good), good);
  for (const bad of [99, 0, -100, 100.5, "4990", null, undefined, 100_000_000, Number.NaN]) assert.equal(priceCentsOf(bad), null, String(bad));
  assert.equal(noteOf(undefined), null);
  assert.equal(noteOf("   "), null);
  assert.equal(noteOf(" Acme\n\tLending "), "Acme Lending");
  assert.equal(noteOf("x".repeat(201)), undefined);
  assert.equal(noteOf(12), undefined);
});

test("the owner's invite makes the account, shows its temporary password once, gives it a Stripe price of its own, and records it", async () => {
  const t = await setUp();
  const answer = await t.owner.invite({ email: " Ops@Acme.example ", priceCents: 49900, note: "Acme Lending" });
  assert.equal(answer.statusCode, 200, answer.body);
  const { business, invited, temporaryPassword } = body(answer);
  assert.equal(invited, true);
  assert.match(temporaryPassword, /^Temp-/);
  assert.deepEqual({ email: business.email, state: business.state, priceCents: business.priceCents, note: business.note, periodEnd: business.periodEnd, endsAt: business.endsAt }, { email: "ops@acme.example", state: "INVITED", priceCents: 49900, note: "Acme Lending", periodEnd: null, endsAt: null });
  // One price, of the amount, made for this account alone.
  assert.deepEqual(t.stripe.calls.filter((c) => c.call === "createBusinessPrice"), [{ call: "createBusinessPrice", userId: business.userId, amountCents: 49900 }]);
  const item = t.item(`USER#${business.userId}`, "BUSINESS");
  assert.equal(item?.GSI1PK, "BUSINESS");
  assert.equal(item?.priceId, [...t.stripe.prices.keys()][0]);
  assert.deepEqual(t.audits.at(-1), { at: "2026-10-14T12:00:00Z", actor: OWNER, action: "business.invite", target: business.userId, priceCents: 49900, invited: true });
  assert.ok(!JSON.stringify(t.audits).includes(temporaryPassword), "the password is kept nowhere");

  const list = body(await t.owner.list());
  assert.deepEqual(list.business.map((row: { email: string; state: string }) => [row.email, row.state]), [["ops@acme.example", "INVITED"]]);
});

test("the Business routes are the owner's alone, and refuse a bad body, the owner's own account, a running tester, a Pro subscription and a second invite", async () => {
  const t = await setUp();
  const customer = t.as(PRO);
  for (const refused of [await customer.invite({ email: "x@example.com", priceCents: 49900 }), await customer.list(), await customer.price(OWNER, 49900), await customer.end(OWNER, "now")]) {
    assert.equal(refused.statusCode, 403);
    assert.equal(body(refused).error, "owner_required");
  }
  assert.equal(t.stripe.calls.length, 0);
  for (const bad of [{ email: "x@example.com" }, { email: "x@example.com", priceCents: 99 }, { email: "not an email", priceCents: 49900 }, { email: "x@example.com", priceCents: 49900, note: "x".repeat(201) }]) {
    assert.equal((await t.owner.invite(bad)).statusCode, 400, JSON.stringify(bad));
  }
  assert.equal(body(await t.owner.invite({ email: "owner@example.com", priceCents: 49900 })).error, "business_is_owner");
  assert.equal(body(await t.owner.invite({ email: "pro@example.com", priceCents: 49900 })).error, "business_has_subscription");
  t.users.set("tess@example.com", { userId: "7e570000-0000-4000-8000-000000000001", signedIn: true });
  t.put("USER#7e570000-0000-4000-8000-000000000001", "TESTER", { grantedBy: OWNER, grantedAt: "2026-10-14T00:00:00Z" });
  assert.equal(body(await t.owner.invite({ email: "tess@example.com", priceCents: 49900 })).error, "business_is_tester");
  await t.invited();
  assert.equal(body(await t.owner.invite({ email: "ops@acme.example", priceCents: 9900 })).error, "business_exists");
  assert.equal(t.stripe.prices.size, 1, "no price made for a refused invite");
});

test("an invited account starts no trial, is offered Business alone at its price, and its checkout is Business's own price", async () => {
  const t = await setUp();
  const { userId } = await t.invited();
  const business = t.as(userId);
  const me = await business.me();
  assert.equal(t.item(`USER#${userId}`, "TRIAL"), undefined, "no trial");
  assert.equal(me.account.state, "EXPIRED");
  assert.deepEqual(me.account.access, { allowed: false, reason: "business_invited" });
  assert.equal(me.account.plan, "business");
  assert.deepEqual(me.account.business, { state: "INVITED", priceCents: 49900, invitedAt: "2026-10-14T12:00:00Z", endsAt: null });
  assert.equal(JSON.stringify(me).includes("Acme Lending"), false, "the owner's note is the owner's alone");

  for (const plan of ["pro", "run"]) {
    const refused = await business.checkout(plan);
    assert.equal(refused.statusCode, 409, plan);
    assert.equal(body(refused).error, "business_invited");
  }
  const opened = await business.checkout("business");
  assert.equal(opened.statusCode, 200, opened.body);
  assert.equal(body(opened).opens, "checkout");
  const made = t.stripe.calls.find((c) => c.call === "createCheckout");
  const priceId = t.item(`USER#${userId}`, "BUSINESS")?.priceId;
  assert.deepEqual({ plan: made?.plan, priceId: made?.priceId, userId: made?.userId }, { plan: "business", priceId, userId });
  assert.equal(t.stripe.prices.get(String(priceId))?.amountCents, 49900);
});

test("an account the owner never invited can't check Business out, whatever it asks, nor have a Business subscription written", async () => {
  const t = await setUp();
  const refused = await t.as(PRO).checkout("business");
  assert.equal(refused.statusCode, 403);
  assert.equal(body(refused).error, "business_not_invited");
  assert.equal(t.stripe.calls.some((c) => c.call === "createCheckout"), false);

  // A Business subscription made some other way, on any price: written nowhere.
  t.put(`USER#${PRO}`, "ACCOUNT", { providerCustomerId: "cus_pro", GSI1PK: "CUSTOMER#stripe#cus_pro", GSI1SK: `USER#${PRO}` });
  await t.subscribed(PRO, { id: "sub_forged", customerId: "cus_pro", priceAccount: PRO });
  assert.equal(t.item(`USER#${PRO}`, "SUBSCRIPTION")?.plan, "pro");
  // Nor one on another account's price, for an account that is invited.
  const { userId } = await t.invited();
  t.put(`USER#${userId}`, "ACCOUNT", { providerCustomerId: "cus_acme", GSI1PK: "CUSTOMER#stripe#cus_acme", GSI1SK: `USER#${userId}` });
  await t.subscribed(userId, { id: "sub_other", customerId: "cus_acme", priceAccount: PRO });
  assert.equal(t.item(`USER#${userId}`, "SUBSCRIPTION"), undefined);
  assert.equal((await t.as(userId).me()).account.access.reason, "business_invited");
});

test("paid, Business has any number of computers and people, and each of its computers holds a session of its own at once", async () => {
  const t = await setUp();
  const { userId } = await t.invited();
  assert.equal((await t.as(userId).checkout("business")).statusCode, 200);
  await t.subscribed(userId);
  const at = (installation: string, deviceKey: string) => t.as(userId, { installation, deviceKey });
  const me = await at(A, KEY_A).me();
  assert.deepEqual(me.account.access, { allowed: true, reason: "subscription_active" });
  assert.equal(me.account.business.state, "ACTIVE");
  assert.deepEqual(me.entitlements, { maxDevices: null, maxProfiles: null, swapsPer30Days: null });

  // Computers past any plan's: five more register.
  for (let i = 0; i < 5; i++) {
    const installation = `${i}c6b5f8e-4d2e-4f3a-8b9c-8d7e6f5a4b3c`;
    const registered = await at(installation, `us-east-1_dddddddd-0000-4000-8000-00000000000${i}`).register();
    assert.equal(registered.statusCode, 200, registered.body);
  }
  assert.equal(t.item(`USER#${userId}`, "ACCOUNT")?.activeDevices, 6);

  // Two computers each take the session, renew it and take it over, and neither is ever in use elsewhere.
  assert.equal((await at(B, KEY_B).register()).statusCode, 200);
  const first = await at(A, KEY_A).lease();
  const second = await at(B, KEY_B).lease();
  assert.equal(first.statusCode, 200, first.body);
  assert.equal(second.statusCode, 200, second.body);
  const renewed = await at(A, KEY_A).lease({ sessionId: body(first).session.sessionId });
  assert.equal(body(renewed).session.sessionId, body(first).session.sessionId);
  assert.equal((await at(B, KEY_B).lease({ takeOver: true })).statusCode, 200);
  assert.equal(t.item(`USER#${userId}`, "LEASE"), undefined, "nothing written");
  assert.deepEqual((await at(B, KEY_B).me()).session, { state: "HELD" });

  // People past any plan's, from both computers at once, with no lease at all.
  for (let i = 0; i < 4; i++) {
    const claimed = await at(i % 2 ? B : A, i % 2 ? KEY_B : KEY_A).claim(String.fromCharCode(97 + i).repeat(43));
    assert.equal(claimed.statusCode, 200, claimed.body);
    // Any number of people, so no swap is ever needed: none limited.
    assert.deepEqual([body(claimed).profiles.max, body(claimed).profiles.swapsLeft, body(claimed).profile.change], [null, null, "new"]);
  }
  assert.equal(t.item(`USER#${userId}`, "ACCOUNT")?.activeProfiles, 4);
});

test("every other account keeps one session at a time: a Pro account's second computer is told it's in use", async () => {
  const t = await setUp();
  t.put(`USER#${PRO}`, `DEVICE#${B}`, { installationId: B, status: "ACTIVE", cognitoDeviceKey: KEY_B });
  assert.equal((await t.as(PRO, { installation: A, deviceKey: KEY_A }).lease()).statusCode, 200);
  const other = await t.as(PRO, { installation: B, deviceKey: KEY_B }).lease();
  assert.equal(other.statusCode, 409);
  assert.equal(body(other).error, "session_in_use");
  const claim = await t.as(PRO, { installation: B, deviceKey: KEY_B }).claim("a".repeat(43));
  assert.equal(body(claim).error, "session_required");
});

test("the owner changes a price from the next billing period: a new price of the account's own, the subscription moved to it, the old archived", async () => {
  const t = await setUp();
  const { userId } = await t.invited();
  const before = String(t.item(`USER#${userId}`, "BUSINESS")?.priceId);
  // Before it subscribes: its checkout is of the new price.
  const changed = await t.owner.price(userId, 59900);
  assert.equal(changed.statusCode, 200, changed.body);
  assert.equal(body(changed).business.priceCents, 59900);
  const after = String(t.item(`USER#${userId}`, "BUSINESS")?.priceId);
  assert.notEqual(after, before);
  assert.equal(t.stripe.prices.get(before)?.active, false);
  assert.equal(t.stripe.prices.get(after)?.amountCents, 59900);
  assert.equal(t.stripe.calls.some((c) => c.call === "changeSubscriptionPrice"), false);
  assert.equal(t.audits.at(-1)?.action, "business.price");

  // Subscribed: moved with nothing prorated, and the same price again moves it once more.
  await t.as(userId).checkout("business");
  const subscription = await t.subscribed(userId);
  await t.owner.price(userId, 69900);
  const current = String(t.item(`USER#${userId}`, "BUSINESS")?.priceId);
  assert.deepEqual(t.stripe.calls.filter((c) => c.call === "changeSubscriptionPrice").at(-1), { call: "changeSubscriptionPrice", id: subscription.id, priceId: current });
  const made = t.stripe.prices.size;
  assert.equal((await t.owner.price(userId, 69900)).statusCode, 200);
  assert.equal(t.stripe.prices.size, made, "the same price makes none");
  assert.equal(t.stripe.calls.filter((c) => c.call === "changeSubscriptionPrice").length, 2);
  assert.equal((await t.owner.price(userId, 50)).statusCode, 400);
  assert.equal(body(await t.owner.price("b0000000-0000-4000-8000-0000000000ff", 49900)).error, "business_not_found");
});

test("the owner ends access at the period's end: it runs until then, can't be renewed past it, and ends", async () => {
  const t = await setUp();
  const { userId } = await t.invited();
  await t.as(userId).checkout("business");
  const subscription = await t.subscribed(userId);
  const ended = await t.owner.end(userId, "period_end");
  assert.equal(ended.statusCode, 200, ended.body);
  assert.deepEqual({ state: body(ended).business.state, endsAt: body(ended).business.endsAt }, { state: "CANCELLED", endsAt: "2026-11-14T12:00:00Z" });
  assert.deepEqual(t.stripe.calls.find((c) => c.call === "endSubscription"), { call: "endSubscription", id: subscription.id, when: "period_end" });
  assert.equal(t.audits.at(-1)?.ending, "period_end");
  // Its access runs on; its checkout is closed, and other plans' wait for its end.
  assert.equal((await t.as(userId).me()).account.access.allowed, true);
  assert.equal(body(await t.as(userId).checkout("business")).error, "business_not_invited");
  assert.equal(body(await t.owner.price(userId, 59900)).error, "business_ended");

  // Renewed in the portal: the webhook sets it to end then again.
  await t.subscribed(userId, { cancelsAt: null });
  assert.equal(t.stripe.calls.filter((c) => c.call === "endSubscription").length, 2);

  t.advance(31 * 86_400_000);
  const me = await t.as(userId).me();
  assert.deepEqual(me.account.access, { allowed: false, reason: "business_ended" });
  // Over: it may take another plan like anyone.
  assert.equal((await t.as(userId).checkout("business")).statusCode, 403);
});

test("the owner ends access now: its subscription is cancelled at once and its access ends at its next request; an unpaid invitation just ends", async () => {
  const t = await setUp();
  const { userId } = await t.invited();
  await t.as(userId).checkout("business");
  await t.subscribed(userId);
  const ended = await t.owner.end(userId, "now");
  assert.equal(ended.statusCode, 200, ended.body);
  assert.equal(body(ended).business.endsAt, "2026-10-14T12:00:00Z");
  assert.equal(t.stripe.calls.find((c) => c.call === "endSubscription")?.when, "now");
  t.advance(1000);
  const refused = await t.as(userId).claim("a".repeat(43));
  assert.equal(refused.statusCode, 403);
  assert.deepEqual(body(refused), { error: "account_expired", reason: "business_ended" });
  // Ending it again changes nothing.
  const audits = t.audits.length;
  assert.equal((await t.owner.end(userId, "now")).statusCode, 200);
  assert.equal(t.audits.length, audits);

  // Not paid for: ended now, whichever was asked, with nothing of Stripe's to end; then it may be invited again.
  const other = await t.invited("lender@example.com", 19900);
  const calls = t.stripe.calls.filter((c) => c.call === "endSubscription").length;
  const closed = body(await t.owner.end(other.userId, "period_end"));
  assert.equal(closed.business.state, "CANCELLED");
  assert.equal(t.stripe.calls.filter((c) => c.call === "endSubscription").length, calls);
  assert.equal((await t.as(other.userId).me()).account.access.reason, "no_trial_or_subscription");
  t.advance(1000);
  const again = await t.owner.invite({ email: "lender@example.com", priceCents: 29900 });
  assert.equal(again.statusCode, 200, again.body);
  assert.equal(body(again).invited, false);
});

test("the state: Business decides over a trial or Run, but not over the owner's or a tester's; a Business subscription without its invitation gives nothing", () => {
  const now = new Date("2026-10-14T12:00:00Z");
  const account = { termsVersion: CURRENT_TERMS };
  const invite: BusinessItem = { invitedBy: OWNER, invitedAt: "2026-10-14T00:00:00Z", priceCents: 49900, priceId: "price_1" };
  const trial = { plan: "pro", startedAt: "2026-10-13T00:00:00Z", signups: 30, signupsUsed: 1 };
  const run = { status: "ACTIVE", plan: "run", provider: "stripe" };
  const paid = { status: "ACTIVE", plan: "business", provider: "stripe", providerSubscriptionId: "sub_1", currentPeriodEnd: "2026-11-14T12:00:00Z" };
  const reason = (record: Parameters<typeof accountStatus>[0]) => accountStatus(record, now).access.reason;
  assert.equal(reason({ account, trial, subscription: null, business: invite }), "business_invited");
  assert.equal(reason({ account, trial: null, subscription: run, business: invite }), "business_invited");
  assert.equal(reason({ account, trial: null, subscription: paid, business: invite }), "subscription_active");
  assert.equal(reason({ account, trial: null, subscription: { ...paid, status: "PAST_DUE", pastDueSince: "2026-10-14T00:00:00Z" }, business: invite }), "past_due_grace");
  assert.equal(reason({ account, trial: null, subscription: { ...paid, status: "CANCELLED", currentPeriodEnd: "2026-10-13T00:00:00Z" }, business: invite }), "business_invited");
  assert.equal(reason({ account, trial: null, subscription: paid, business: { ...invite, endedAt: "2026-10-14T00:00:00Z", endsAt: "2026-10-14T06:00:00Z" } }), "business_ended");
  assert.equal(reason({ account, trial: null, subscription: paid, business: null }), "business_ended");
  assert.equal(reason({ account, trial: null, subscription: paid, business: { ...invite, endsAt: "not a time" } }), "business_ended");
  assert.equal(reason({ account, trial: null, subscription: paid, business: invite, owner: true }), "owner");
  assert.equal(reason({ account, trial: null, subscription: null, business: invite, tester: { grantedBy: OWNER, grantedAt: "2026-10-14T00:00:00Z" } }), "tester");
  assert.equal(businessState({ ...invite, endedAt: "2026-10-14T00:00:00Z", endsAt: "2026-11-14T12:00:00Z" }, paid, now), "CANCELLED");
  assert.equal(businessState(invite, { ...paid, status: "PAST_DUE" }, now), "PAST_DUE");
  assert.equal(businessState(invite, null, now), "INVITED");
});
