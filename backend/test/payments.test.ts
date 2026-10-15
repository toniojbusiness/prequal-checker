import assert from "node:assert/strict";
import { test } from "node:test";
import type { SubscriptionItem } from "../src/lib/accounts.ts";
import { accountStatus } from "../src/lib/accountState.ts";
import { PLAN_PRICES_CENTS, planOfLookupKey, PRICE_LOOKUP_KEYS, type ProviderSubscription, stillOn, subscriptionItemFor } from "../src/lib/payments.ts";

const NOW = new Date("2026-10-14T12:00:00Z");
const EVENT = "2026-10-14T11:59:58Z";
const sub = (more: Partial<ProviderSubscription> = {}): ProviderSubscription => ({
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
  ...more,
});
/** What the account may do with `item` as its subscription, at `at`. */
const access = (item: SubscriptionItem | null, at = NOW) => accountStatus({ account: { termsVersion: "2026-10" }, trial: null, subscription: item }, at).access;

test("each plan's price has a lookup key of its own, and a lookup key names its plan: Pro $59.95 a month, Run $9.99 a run", () => {
  assert.deepEqual(PRICE_LOOKUP_KEYS, { pro: "oneprofile-pro-monthly", run: "oneprofile-run-per-run" });
  assert.deepEqual(PLAN_PRICES_CENTS, { pro: 5995, run: 999 });
  assert.equal(planOfLookupKey("oneprofile-pro-monthly"), "pro");
  assert.equal(planOfLookupKey("oneprofile-run-per-run"), "run");
  assert.equal(planOfLookupKey("oneprofile-starter-monthly"), null, "Starter's is no plan's now");
  assert.equal(planOfLookupKey("something-else"), null);
  assert.equal(planOfLookupKey(null), null);
});

test("an active subscription is ACTIVE, renewing at its period's end", () => {
  const item = subscriptionItemFor(sub(), null, EVENT, NOW);
  assert.deepEqual(item, { provider: "stripe", providerSubscriptionId: "sub_1", plan: "pro", currentPeriodEnd: "2026-11-14T12:00:00Z", cancelAtPeriodEnd: false, lastEventAt: EVENT, status: "ACTIVE" });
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
