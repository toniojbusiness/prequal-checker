import assert from "node:assert/strict";
import { test } from "node:test";
import type { SubscriptionItem } from "../src/lib/accounts.ts";
import { accountStatus } from "../src/lib/accountState.ts";
import { discountedRenewal, PLAN_PRICES_CENTS, planOfLookupKey, PRICE_LOOKUP_KEYS, priceCents, type ProviderSubscription, runItem, stillOn, subscriptionItemFor, YEARLY_PRICES_CENTS } from "../src/lib/payments.ts";

const NOW = new Date("2026-10-14T12:00:00Z");
const EVENT = "2026-10-14T11:59:58Z";
const sub = (more: Partial<ProviderSubscription> = {}): ProviderSubscription => ({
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
/** What the account may do with `item` as its subscription, at `at`. */
const access = (item: SubscriptionItem | null, at = NOW) => accountStatus({ account: { termsVersion: "2026-10" }, trial: null, subscription: item }, at).access;

test("Pro's prices have lookup keys, which name its plan, as its $59.95 one's before still does; Run has none, each run charged its amount: Pro $199 a month or $699 a year, Run $50 a run", () => {
  assert.deepEqual(PRICE_LOOKUP_KEYS, { pro: { month: "oneprofile-pro-monthly-199", year: "oneprofile-pro-yearly-699" } });
  assert.deepEqual(PLAN_PRICES_CENTS, { pro: 19900, run: 5000 });
  assert.deepEqual(YEARLY_PRICES_CENTS, { pro: 69900 });
  assert.deepEqual([priceCents("pro", "month"), priceCents("pro", "year")], [19900, 69900]);
  assert.equal(planOfLookupKey("oneprofile-pro-monthly-199"), "pro");
  assert.equal(planOfLookupKey("oneprofile-pro-yearly-699"), "pro", "Pro yearly is Pro");
  assert.equal(planOfLookupKey("oneprofile-pro-monthly"), "pro", "the subscriptions on $59.95 stay Pro's");
  assert.equal(planOfLookupKey(""), null);
  assert.equal(planOfLookupKey("oneprofile-run-per-run"), null, "Run's metered price is no plan's now");
  assert.equal(planOfLookupKey("oneprofile-starter-monthly"), null, "nor Starter's");
  assert.equal(planOfLookupKey("something-else"), null);
  assert.equal(planOfLookupKey(null), null);
});

test("an active subscription is ACTIVE, renewing at its period's end", () => {
  const item = subscriptionItemFor(sub(), null, EVENT, NOW);
  assert.deepEqual(item, { provider: "stripe", providerSubscriptionId: "sub_1", plan: "pro", interval: "month", currentPeriodEnd: "2026-11-14T12:00:00Z", cancelAtPeriodEnd: false, lastEventAt: EVENT, status: "ACTIVE", discount: null });
  assert.deepEqual(access(item), { allowed: true, reason: "subscription_active" });
  assert.equal(subscriptionItemFor(sub({ status: "trialing" }), null, EVENT, NOW)?.status, "ACTIVE");
});

test("one set to cancel at its period's end is CANCELLED, with access until then, and ACTIVE again once renewed", () => {
  const cancelled = subscriptionItemFor(sub({ cancelsAt: "2026-11-14T12:00:00Z" }), null, EVENT, NOW);
  assert.deepEqual([cancelled?.status, cancelled?.currentPeriodEnd, cancelled?.cancelAtPeriodEnd], ["CANCELLED", "2026-11-14T12:00:00Z", true]);
  assert.deepEqual(access(cancelled), { allowed: true, reason: "cancelled_until_period_end" });
  assert.deepEqual(access(cancelled, new Date("2026-11-14T12:00:00Z")), { allowed: false, reason: "subscription_ended" });
  // Cancelled at a time of its own (cancel_at), before the period's end: access until then.
  assert.equal(subscriptionItemFor(sub({ cancelsAt: "2026-10-20T00:00:00Z" }), null, EVENT, NOW)?.currentPeriodEnd, "2026-10-20T00:00:00Z");
  assert.equal(subscriptionItemFor(sub(), cancelled, "2026-10-14T13:00:00Z", NOW)?.status, "ACTIVE");
});

test("an active subscription's item has its discount, and what its next renewal charges where the caller read it; a cancelled one's has neither", () => {
  const discount = { percentOff: 100, amountOffCents: null, until: "2027-11-14T12:00:00Z" };
  const active = subscriptionItemFor(sub({ discount }), null, EVENT, NOW, 0);
  assert.deepEqual([active?.status, active?.discount, active?.nextChargeCents], ["ACTIVE", discount, 0]);
  assert.equal(Object.hasOwn(subscriptionItemFor(sub({ discount }), null, EVENT, NOW) ?? {}, "nextChargeCents"), false, "a charge not read is left out");
  assert.equal(subscriptionItemFor(sub(), null, EVENT, NOW)?.discount, null, "none, said: an item written before discounts has no discount at all");
  const cancelled = subscriptionItemFor(sub({ discount, cancelsAt: "2026-11-14T12:00:00Z" }), null, EVENT, NOW, 0);
  assert.deepEqual([cancelled?.status, cancelled?.discount, cancelled?.nextChargeCents], ["CANCELLED", undefined, undefined]);
  assert.deepEqual([discountedRenewal(sub({ discount })), discountedRenewal(sub()), discountedRenewal(sub({ discount, cancelsAt: "2026-11-14T12:00:00Z" })), discountedRenewal(sub({ discount, status: "past_due" }))], [true, false, false, false]);
});

test("a Pro moved to Run is CANCELLED until its period's end and followed by Run, which is the account's from then, though Stripe hasn't said so yet", () => {
  const moving = subscriptionItemFor(sub({ cancelsAt: "2026-11-14T12:00:00Z", runFrom: "2026-11-14T12:00:00Z" }), null, EVENT, NOW);
  assert.deepEqual([moving?.status, moving?.currentPeriodEnd, moving?.followedBy], ["CANCELLED", "2026-11-14T12:00:00Z", "run"]);
  const status = (at: Date) => accountStatus({ account: { termsVersion: "2026-10" }, trial: null, subscription: moving }, at);
  assert.deepEqual([status(NOW).plan, status(NOW).access.reason, status(NOW).subscription?.followedBy], ["pro", "cancelled_until_period_end", "run"]);
  const after = status(new Date("2026-11-14T12:00:00Z"));
  assert.deepEqual([after.state, after.plan, after.access, after.subscription], ["ACTIVE", "run", { allowed: true, reason: "subscription_active" }, { status: "ACTIVE", plan: "run", interval: null, currentPeriodEnd: null, cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, discount: null, nextChargeCents: null }]);
  // Ended then: Run's item. Ended before (cancelled at once by hand), or a move dropped: no Run after.
  assert.deepEqual(subscriptionItemFor(sub({ status: "canceled", endedAt: "2026-11-14T12:00:00Z", runFrom: "2026-11-14T12:00:00Z" }), moving, "2026-11-14T12:00:01Z", NOW), runItem("2026-11-14T12:00:01Z"));
  assert.deepEqual(runItem("t"), { provider: "stripe", plan: "run", status: "ACTIVE", cancelAtPeriodEnd: false, lastEventAt: "t" });
  assert.equal(subscriptionItemFor(sub({ status: "canceled", endedAt: "2026-10-20T00:00:00Z", runFrom: "2026-11-14T12:00:00Z" }), moving, EVENT, NOW)?.plan, "pro");
  assert.equal(subscriptionItemFor(sub({ cancelsAt: "2026-12-14T12:00:00Z", runFrom: "2026-11-14T12:00:00Z" }), null, EVENT, NOW)?.followedBy, undefined, "cancelling at another time than the move's: no Run after");
  // Run's item stands against an old Pro's late events.
  assert.equal(subscriptionItemFor(sub({ id: "sub_old", status: "canceled", endedAt: "2026-09-01T00:00:00Z" }), runItem(EVENT), EVENT, NOW), null);
});

test("a failed renewal is PAST_DUE from the first failed payment, which later events keep, so the 3 days' grace counts from it", () => {
  const first = subscriptionItemFor(sub({ status: "past_due" }), subscriptionItemFor(sub(), null, "2026-10-13T00:00:00Z", NOW), EVENT, NOW);
  assert.deepEqual([first?.status, first?.pastDueSince], ["PAST_DUE", EVENT]);
  const retried = subscriptionItemFor(sub({ status: "past_due" }), first, "2026-10-16T11:00:00Z", NOW);
  assert.equal(retried?.pastDueSince, EVENT, "a retry that fails again doesn't restart the grace");
  assert.deepEqual(access(retried, new Date("2026-10-17T11:59:57Z")), { allowed: true, reason: "past_due_grace" });
  assert.deepEqual(access(retried, new Date("2026-10-17T11:59:58Z")), { allowed: false, reason: "payment_past_due" });
  // Paid: ACTIVE, and the grace is gone with it.
  const paid = subscriptionItemFor(sub(), retried, "2026-10-17T12:00:00Z", NOW);
  assert.deepEqual([paid?.status, paid?.pastDueSince], ["ACTIVE", undefined]);
  // Past due again a month later: a new grace.
  assert.equal(subscriptionItemFor(sub({ status: "past_due" }), paid, "2026-11-14T13:00:00Z", NOW)?.pastDueSince, "2026-11-14T13:00:00Z");
});

test("an ended subscription is CANCELLED until it ended: no access once it has", () => {
  const ended = subscriptionItemFor(sub({ status: "canceled", endedAt: "2026-10-14T11:59:00Z" }), null, EVENT, NOW);
  assert.deepEqual([ended?.status, ended?.currentPeriodEnd], ["CANCELLED", "2026-10-14T11:59:00Z"]);
  assert.deepEqual(access(ended), { allowed: false, reason: "subscription_ended" });
});

test("unpaid and paused give no access; incomplete changes nothing, so a trial runs on; incomplete_expired ends only the subscription it was", () => {
  for (const status of ["unpaid", "paused"]) {
    const item = subscriptionItemFor(sub({ status }), null, EVENT, NOW);
    assert.equal(item?.status, "EXPIRED", status);
    assert.equal(access(item).allowed, false, status);
  }
  assert.equal(subscriptionItemFor(sub({ status: "incomplete" }), null, EVENT, NOW), null);
  assert.equal(subscriptionItemFor(sub({ status: "incomplete_expired" }), null, EVENT, NOW), null);
  const unpaid = subscriptionItemFor(sub({ status: "unpaid" }), null, EVENT, NOW);
  assert.equal(subscriptionItemFor(sub({ status: "incomplete_expired" }), unpaid, EVENT, NOW)?.status, "EXPIRED");
  assert.equal(subscriptionItemFor(sub({ status: "some_new_status" }), null, EVENT, NOW), null, "a status no rule knows changes nothing (and is logged)");
});

test("an old subscription's late event doesn't replace one still on; a new one replaces an ended one", () => {
  const current = subscriptionItemFor(sub({ id: "sub_new" }), null, EVENT, NOW)!;
  assert.equal(subscriptionItemFor(sub({ id: "sub_old", status: "canceled", endedAt: "2026-09-01T00:00:00Z" }), current, EVENT, NOW), null);
  const ended = subscriptionItemFor(sub({ id: "sub_old", status: "canceled", endedAt: "2026-09-01T00:00:00Z" }), null, EVENT, NOW)!;
  assert.equal(subscriptionItemFor(sub({ id: "sub_new" }), ended, EVENT, NOW)?.providerSubscriptionId, "sub_new");
  // An administrator's test subscription gives way to Stripe's.
  assert.equal(subscriptionItemFor(sub({ status: "canceled", endedAt: "2026-09-01T00:00:00Z" }), { status: "ACTIVE", plan: "pro", provider: "admin" }, EVENT, NOW)?.provider, "stripe");
});

test("a subscription whose price isn't a plan's is an error, not a plan of nothing", () => {
  assert.throws(() => subscriptionItemFor(sub({ plan: null }), null, EVENT, NOW), /isn't a plan's/);
});

test("a subscription is on while paid, past due, or cancelled with its period running", () => {
  assert.equal(stillOn(null, NOW), false);
  assert.equal(stillOn({ status: "ACTIVE" }, NOW), true);
  assert.equal(stillOn({ status: "PAST_DUE" }, NOW), true);
  assert.equal(stillOn({ status: "CANCELLED", currentPeriodEnd: "2026-10-15T00:00:00Z" }, NOW), true);
  assert.equal(stillOn({ status: "CANCELLED", currentPeriodEnd: "2026-10-14T00:00:00Z" }, NOW), false);
  assert.equal(stillOn({ status: "EXPIRED" }, NOW), false);
});
