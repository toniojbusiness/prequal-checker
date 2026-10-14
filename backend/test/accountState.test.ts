import assert from "node:assert/strict";
import { test } from "node:test";
import type { AccountRecord } from "../src/lib/accounts.ts";
import { ACCOUNT_STATES, ALLOWED, accountStatus, PAST_DUE_GRACE_HOURS, REFUSED, type TrialRefused } from "../src/lib/accountState.ts";

// The account-state rules (docs/aws-architecture.md, "Account states"), at each boundary, with the
// clock given: the same items at a millisecond either side of a boundary fall either side of it.

const NOW = new Date("2026-10-14T12:00:00.000Z");
const ms = (offset: number) => new Date(NOW.getTime() + offset).toISOString();
const SECOND = 1000;
const HOUR = 3_600_000;
const GRACE = PAST_DUE_GRACE_HOURS * HOUR;

type Items = Partial<Pick<AccountRecord, "account" | "trial" | "subscription">> & { trialRefused?: TrialRefused };
const accepted = { termsVersion: "2026-10", createdAt: ms(-48 * HOUR) };
const trial = (endsAt: string, plan = "pro") => ({ plan, startedAt: ms(-HOUR), endsAt });
const subscription = (status: string, extra: Record<string, unknown> = {}) => ({ status, plan: "starter", currentPeriodEnd: ms(20 * 24 * HOUR), ...extra });
const status = (items: Items, now = NOW) => accountStatus({ account: null, trial: null, subscription: null, ...items }, now);

const cases: Array<[string, Items, string, string]> = [
  // A new account: no trial and no subscription.
  ["no account item at all", {}, "EXPIRED", "no_trial_or_subscription"],
  ["an account with neither a trial nor a subscription", { account: accepted }, "EXPIRED", "no_trial_or_subscription"],
  ["no trial, as this computer had one", { account: accepted, trialRefused: "trial_used_on_this_computer" }, "EXPIRED", "trial_used_on_this_computer"],
  ["no trial, as the app sent no machine key", { account: accepted, trialRefused: "computer_unidentified" }, "EXPIRED", "computer_unidentified"],

  // The trial: TRIAL while its end is ahead.
  ["a trial a day from its end", { account: accepted, trial: trial(ms(24 * HOUR)) }, "TRIAL", "trial"],
  ["a trial a millisecond from its end", { account: accepted, trial: trial(ms(1)) }, "TRIAL", "trial"],
  ["a trial at its end", { account: accepted, trial: trial(ms(0)) }, "EXPIRED", "trial_ended"],
  ["a trial a millisecond past its end", { account: accepted, trial: trial(ms(-1)) }, "EXPIRED", "trial_ended"],
  ["a trial whose end isn't a time", { account: accepted, trial: trial("soon") }, "EXPIRED", "trial_ended"],
  ["a trial's refusal reason means nothing beside a trial", { account: accepted, trial: trial(ms(HOUR)), trialRefused: "trial_used_on_this_computer" }, "TRIAL", "trial"],

  // A subscription decides, whatever the trial says.
  ["an active subscription", { account: accepted, subscription: subscription("ACTIVE") }, "ACTIVE", "subscription_active"],
  ["an active subscription with its trial over", { account: accepted, trial: trial(ms(-HOUR)), subscription: subscription("ACTIVE") }, "ACTIVE", "subscription_active"],
  ["an active subscription its period end passed (the provider renews it)", { account: accepted, subscription: subscription("ACTIVE", { currentPeriodEnd: ms(-HOUR) }) }, "ACTIVE", "subscription_active"],
  ["an expired subscription beside a running trial", { account: accepted, trial: trial(ms(HOUR)), subscription: subscription("EXPIRED") }, "EXPIRED", "subscription_ended"],
  ["a subscription of a status no rule knows", { account: accepted, trial: trial(ms(HOUR)), subscription: subscription("INCOMPLETE") }, "EXPIRED", "subscription_ended"],

  // Past due: access for 3 days from the first failed payment.
  ["past due since now", { account: accepted, subscription: subscription("PAST_DUE", { pastDueSince: ms(0) }) }, "PAST_DUE", "past_due_grace"],
  ["past due a millisecond short of 3 days", { account: accepted, subscription: subscription("PAST_DUE", { pastDueSince: ms(1 - GRACE) }) }, "PAST_DUE", "past_due_grace"],
  ["past due for 3 days exactly", { account: accepted, subscription: subscription("PAST_DUE", { pastDueSince: ms(-GRACE) }) }, "PAST_DUE", "payment_past_due"],
  ["past due for 3 days and a millisecond", { account: accepted, subscription: subscription("PAST_DUE", { pastDueSince: ms(-GRACE - 1) }) }, "PAST_DUE", "payment_past_due"],
  ["past due for a week", { account: accepted, subscription: subscription("PAST_DUE", { pastDueSince: ms(-7 * 24 * HOUR) }) }, "PAST_DUE", "payment_past_due"],
  ["past due with no time it began", { account: accepted, subscription: subscription("PAST_DUE") }, "PAST_DUE", "payment_past_due"],
  ["past due since a time that isn't one", { account: accepted, subscription: subscription("PAST_DUE", { pastDueSince: "yesterday" }) }, "PAST_DUE", "payment_past_due"],

  // Cancelled: access until the paid period ends, then EXPIRED.
  ["cancelled, its period ending in 10 days", { account: accepted, subscription: subscription("CANCELLED", { currentPeriodEnd: ms(10 * 24 * HOUR), cancelAtPeriodEnd: true }) }, "CANCELLED", "cancelled_until_period_end"],
  ["cancelled, its period ending in a millisecond", { account: accepted, subscription: subscription("CANCELLED", { currentPeriodEnd: ms(1) }) }, "CANCELLED", "cancelled_until_period_end"],
  ["cancelled, at its period's end", { account: accepted, subscription: subscription("CANCELLED", { currentPeriodEnd: ms(0) }) }, "EXPIRED", "subscription_ended"],
  ["cancelled, a millisecond past its period's end", { account: accepted, subscription: subscription("CANCELLED", { currentPeriodEnd: ms(-1) }) }, "EXPIRED", "subscription_ended"],
  ["cancelled with no period end", { account: accepted, subscription: subscription("CANCELLED", { currentPeriodEnd: undefined }) }, "EXPIRED", "subscription_ended"],
  ["an expired subscription", { account: accepted, subscription: subscription("EXPIRED", { currentPeriodEnd: ms(-HOUR) }) }, "EXPIRED", "subscription_ended"],

  // DISABLED wins over everything.
  ["disabled, with nothing else", { account: { ...accepted, disabledAt: ms(-HOUR) } }, "DISABLED", "account_disabled"],
  ["disabled during a trial", { account: { ...accepted, disabledAt: ms(-HOUR) }, trial: trial(ms(HOUR)) }, "DISABLED", "account_disabled"],
  ["disabled with an active subscription", { account: { ...accepted, disabledAt: ms(-HOUR), disabledReason: "chargeback" }, subscription: subscription("ACTIVE") }, "DISABLED", "account_disabled"],
  ["disabled within a past-due grace", { account: { ...accepted, disabledAt: ms(-HOUR) }, subscription: subscription("PAST_DUE", { pastDueSince: ms(0) }) }, "DISABLED", "account_disabled"],
];

for (const [name, items, state, reason] of cases) {
  test(`state: ${name} is ${state} (${reason})`, () => {
    const result = status(items);
    assert.equal(result.state, state);
    assert.equal(result.access.reason, reason);
    assert.equal(result.access.allowed, (ALLOWED as readonly string[]).includes(reason));
  });
}

test("every state and every reason is reached by a case above, and each reason allows or refuses, never both", () => {
  assert.deepEqual(new Set(cases.map(([, , state]) => state)), new Set(ACCOUNT_STATES));
  assert.deepEqual(new Set(cases.map(([, , , reason]) => reason)), new Set([...ALLOWED, ...REFUSED]));
  assert.equal([...ALLOWED].filter((reason) => (REFUSED as readonly string[]).includes(reason)).length, 0);
});

test("only the trial, an active subscription, a past-due grace and a cancelled period still to run may use the app", () => {
  const allowed = cases.filter(([, items]) => status(items).access.allowed).map(([, , state]) => state);
  assert.deepEqual(new Set(allowed), new Set(["TRIAL", "ACTIVE", "PAST_DUE", "CANCELLED"]));
});

test("the same items move from one state to the next as the server's clock does, and only with it", () => {
  const items: Items = { account: accepted, trial: { plan: "pro", startedAt: "2026-10-14T00:00:00Z", endsAt: "2026-10-15T00:00:00Z" } };
  assert.equal(status(items, new Date("2026-10-14T23:59:59.999Z")).state, "TRIAL");
  assert.equal(status(items, new Date("2026-10-15T00:00:00.000Z")).state, "EXPIRED");
  const cancelled: Items = { account: accepted, subscription: subscription("CANCELLED", { currentPeriodEnd: "2026-11-01T00:00:00Z" }) };
  assert.equal(status(cancelled, new Date("2026-10-31T23:59:59Z")).state, "CANCELLED");
  assert.equal(status(cancelled, new Date("2026-11-01T00:00:01Z")).state, "EXPIRED");
  const pastDue: Items = { account: accepted, subscription: subscription("PAST_DUE", { pastDueSince: "2026-10-14T00:00:00Z" }) };
  assert.equal(status(pastDue, new Date("2026-10-16T23:59:59Z")).access.allowed, true);
  assert.equal(status(pastDue, new Date("2026-10-17T00:00:00Z")).access.allowed, false);
});

test("the trial's answer: its plan and times as written, and the whole seconds left, never fewer than 0", () => {
  const remaining = (endsAt: string) => status({ account: accepted, trial: trial(endsAt) }).trial?.remainingSeconds;
  assert.deepEqual(status({ account: accepted, trial: trial(ms(24 * HOUR)) }).trial, { plan: "pro", startedAt: ms(-HOUR), endsAt: ms(24 * HOUR), remainingSeconds: 86_400 });
  assert.equal(remaining(ms(1500)), 1);
  assert.equal(remaining(ms(999)), 0);
  assert.equal(remaining(ms(-SECOND)), 0);
  assert.equal(remaining("soon"), 0);
  assert.equal(status({ account: accepted }).trial, null);
});

test("the subscription's answer: its status, plan, period, whether it cancels at the period's end, and when a past-due grace ends", () => {
  assert.deepEqual(status({ account: accepted, subscription: subscription("PAST_DUE", { pastDueSince: "2026-10-13T08:30:00Z", currentPeriodEnd: "2026-11-01T00:00:00Z" }) }).subscription, {
    status: "PAST_DUE",
    plan: "starter",
    currentPeriodEnd: "2026-11-01T00:00:00Z",
    cancelAtPeriodEnd: false,
    graceEndsAt: "2026-10-16T08:30:00Z",
  });
  const cancelled = status({ account: accepted, subscription: subscription("CANCELLED", { cancelAtPeriodEnd: true }) }).subscription;
  assert.equal(cancelled?.cancelAtPeriodEnd, true);
  assert.equal(cancelled?.graceEndsAt, null);
  assert.equal(status({ account: accepted, subscription: { status: "ACTIVE", plan: "pro" } }).subscription?.currentPeriodEnd, null);
  assert.equal(status({ account: accepted }).subscription, null);
});

test("the plan is the subscription's, or else the trial's, and none that isn't a plan", () => {
  assert.equal(status({ account: accepted, trial: trial(ms(HOUR)) }).plan, "pro");
  assert.equal(status({ account: accepted, trial: trial(ms(-HOUR)) }).plan, "pro", "an expired trial was still of Pro");
  assert.equal(status({ account: accepted, trial: trial(ms(HOUR)), subscription: subscription("ACTIVE") }).plan, "starter");
  assert.equal(status({ account: { ...accepted, disabledAt: ms(0) }, subscription: subscription("ACTIVE", { plan: "pro" }) }).plan, "pro");
  assert.equal(status({ account: accepted, subscription: subscription("ACTIVE", { plan: "enterprise" }) }).plan, null);
  assert.equal(status({ account: accepted, trial: trial(ms(HOUR), "gold") }).trial?.plan, null);
  assert.equal(status({ account: accepted }).plan, null);
});
