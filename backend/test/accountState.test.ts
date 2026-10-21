import assert from "node:assert/strict";
import { test } from "node:test";
import type { AccountRecord } from "../src/lib/accounts.ts";
import { ACCOUNT_STATES, ALLOWED, accountStatus, neverBilled, PAST_DUE_GRACE_HOURS, REFUSED, type TrialRefused, trialSignups } from "../src/lib/accountState.ts";
import { TRIAL_FINISH_MINUTES } from "../src/lib/plans.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";

// The account-state rules (docs/aws-architecture.md, "Account states"), at each boundary, with the
// clock given: the same items at a millisecond either side of a boundary fall either side of it.

const NOW = new Date("2026-10-14T12:00:00.000Z");
const ms = (offset: number) => new Date(NOW.getTime() + offset).toISOString();
const SECOND = 1000;
const HOUR = 3_600_000;
const GRACE = PAST_DUE_GRACE_HOURS * HOUR;

type Items = Partial<Pick<AccountRecord, "account" | "trial" | "subscription" | "tester" | "business">> & { trialRefused?: TrialRefused; owner?: boolean };
const accepted = { termsVersion: CURRENT_TERMS, createdAt: ms(-48 * HOUR) };
/** A trial of 30 sign-ups with `used` of them taken (the last at `usedUpAt`, where all are). */
const trial = (used = 0, extra: Record<string, unknown> = {}) => ({ plan: "pro", startedAt: ms(-HOUR), signups: 30, signupsUsed: used, ...extra });
const FINISH = TRIAL_FINISH_MINUTES * 60_000;
const subscription = (status: string, extra: Record<string, unknown> = {}) => ({ status, plan: "run", currentPeriodEnd: ms(20 * 24 * HOUR), ...extra });
const tester = (endsAt?: string, extra: Record<string, unknown> = {}) => ({ grantedBy: "owner-id", grantedAt: ms(-24 * HOUR), ...(endsAt === undefined ? {} : { endsAt }), ...extra });
/** The owner's invitation to Business, at $499 a month, ending at `endsAt` where given. */
const invite = (endsAt?: string) => ({ invitedBy: "owner-id", invitedAt: ms(-24 * HOUR), priceCents: 49900, priceId: "price_1", ...(endsAt === undefined ? {} : { endedAt: ms(-HOUR), endsAt }) });
const status = (items: Items, now = NOW) => accountStatus({ account: null, trial: null, subscription: null, ...items }, now);

const cases: Array<[string, Items, string, string]> = [
  // A new account: no trial and no subscription.
  ["no account item at all", {}, "EXPIRED", "no_trial_or_subscription"],
  ["an account with neither a trial nor a subscription", { account: accepted }, "EXPIRED", "no_trial_or_subscription"],
  ["no trial, as this computer had one", { account: accepted, trialRefused: "trial_used_on_this_computer" }, "EXPIRED", "trial_used_on_this_computer"],
  ["no trial, as the app sent no machine key", { account: accepted, trialRefused: "computer_unidentified" }, "EXPIRED", "computer_unidentified"],

  // The trial: TRIAL while it has sign-ups left, and for TRIAL_FINISH_MINUTES after its last.
  ["a trial none of whose sign-ups are taken", { account: accepted, trial: trial(0) }, "TRIAL", "trial"],
  ["a trial with one sign-up left", { account: accepted, trial: trial(29) }, "TRIAL", "trial"],
  ["a trial whose last sign-up was just taken", { account: accepted, trial: trial(30, { usedUpAt: ms(0) }) }, "TRIAL", "trial"],
  ["a trial whose last sign-up was taken a millisecond short of the finish", { account: accepted, trial: trial(30, { usedUpAt: ms(1 - FINISH) }) }, "TRIAL", "trial"],
  ["a trial whose last sign-up was taken its finish ago", { account: accepted, trial: trial(30, { usedUpAt: ms(-FINISH) }) }, "EXPIRED", "trial_ended"],
  ["a trial used up with no time it was", { account: accepted, trial: trial(30) }, "EXPIRED", "trial_ended"],
  ["a trial whose count isn't one", { account: accepted, trial: trial(0, { signupsUsed: "lots" }) }, "EXPIRED", "trial_ended"],
  ["a 24-hour trial from before, its end long past: 30 sign-ups, none taken", { account: accepted, trial: { plan: "pro", startedAt: ms(-48 * HOUR), endsAt: ms(-24 * HOUR) } }, "TRIAL", "trial"],
  ["a trial's refusal reason means nothing beside a trial", { account: accepted, trial: trial(3), trialRefused: "trial_used_on_this_computer" }, "TRIAL", "trial"],

  // A subscription decides, whatever the trial says.
  ["an active subscription", { account: accepted, subscription: subscription("ACTIVE") }, "ACTIVE", "subscription_active"],
  ["an active subscription with its trial used up", { account: accepted, trial: trial(30), subscription: subscription("ACTIVE") }, "ACTIVE", "subscription_active"],
  ["an active subscription its period end passed (the provider renews it)", { account: accepted, subscription: subscription("ACTIVE", { currentPeriodEnd: ms(-HOUR) }) }, "ACTIVE", "subscription_active"],
  ["an expired subscription beside a trial with sign-ups left", { account: accepted, trial: trial(2), subscription: subscription("EXPIRED") }, "EXPIRED", "subscription_ended"],
  ["a subscription of a status no rule knows", { account: accepted, trial: trial(2), subscription: subscription("INCOMPLETE") }, "EXPIRED", "subscription_ended"],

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
  ["disabled during a trial", { account: { ...accepted, disabledAt: ms(-HOUR) }, trial: trial(2) }, "DISABLED", "account_disabled"],
  ["disabled with an active subscription", { account: { ...accepted, disabledAt: ms(-HOUR), disabledReason: "chargeback" }, subscription: subscription("ACTIVE") }, "DISABLED", "account_disabled"],
  ["disabled within a past-due grace", { account: { ...accepted, disabledAt: ms(-HOUR) }, subscription: subscription("PAST_DUE", { pastDueSince: ms(0) }) }, "DISABLED", "account_disabled"],

  // The owner's account: OWNER, over a trial, a subscription and a grant; only DISABLED wins over it.
  ["the owner's, with nothing else", { account: accepted, owner: true }, "OWNER", "owner"],
  ["the owner's, with a trial used up and a subscription ended", { account: accepted, owner: true, trial: trial(30), subscription: subscription("EXPIRED") }, "OWNER", "owner"],
  ["the owner's, past due for a week", { account: accepted, owner: true, subscription: subscription("PAST_DUE", { pastDueSince: ms(-7 * 24 * HOUR) }) }, "OWNER", "owner"],
  ["the owner's, with a tester grant ended", { account: accepted, owner: true, tester: tester(ms(-HOUR)) }, "OWNER", "owner"],
  ["the owner's, disabled", { account: { ...accepted, disabledAt: ms(-HOUR) }, owner: true }, "DISABLED", "account_disabled"],

  // A tester: TESTER while its grant runs, over a subscription and a trial; then what else it has.
  ["a tester with no end", { account: accepted, tester: tester() }, "TESTER", "tester"],
  ["a tester a millisecond from its end", { account: accepted, tester: tester(ms(1)) }, "TESTER", "tester"],
  ["a tester over an expired subscription", { account: accepted, tester: tester(ms(HOUR)), subscription: subscription("EXPIRED") }, "TESTER", "tester"],
  ["a tester at its end", { account: accepted, tester: tester(ms(0)) }, "EXPIRED", "tester_ended"],
  ["a tester past its end, its trial used up", { account: accepted, tester: tester(ms(-HOUR)), trial: trial(30) }, "EXPIRED", "tester_ended"],
  ["a tester whose end isn't a time", { account: accepted, tester: tester("soon") }, "EXPIRED", "tester_ended"],
  ["a tester cancelled, its end ahead", { account: accepted, tester: tester(ms(HOUR), { cancelledAt: ms(-SECOND) }) }, "EXPIRED", "tester_ended"],
  ["a tester cancelled who subscribed", { account: accepted, tester: tester(undefined, { cancelledAt: ms(-HOUR) }), subscription: subscription("ACTIVE") }, "ACTIVE", "subscription_active"],
  ["a tester ended, within a trial it had", { account: accepted, tester: tester(ms(-HOUR)), trial: trial(5) }, "TRIAL", "trial"],
  ["a tester, disabled", { account: { ...accepted, disabledAt: ms(-HOUR) }, tester: tester() }, "DISABLED", "account_disabled"],

  // OneProfile Business: an invitation with no Business subscription on is EXPIRED, over a trial or Run; its subscription gives access only while the invitation runs.
  ["invited to Business, nothing else", { account: accepted, business: invite() }, "EXPIRED", "business_invited"],
  ["invited to Business, within a trial", { account: accepted, business: invite(), trial: trial(5) }, "EXPIRED", "business_invited"],
  ["invited to Business, on Run", { account: accepted, business: invite(), subscription: subscription("ACTIVE") }, "EXPIRED", "business_invited"],
  ["on Business, paid", { account: accepted, business: invite(), subscription: subscription("ACTIVE", { plan: "business" }) }, "ACTIVE", "subscription_active"],
  ["on Business, its period ended", { account: accepted, business: invite(), subscription: subscription("CANCELLED", { plan: "business", currentPeriodEnd: ms(-SECOND) }) }, "EXPIRED", "business_invited"],
  ["on Business, ending at a millisecond from now as the owner ended it", { account: accepted, business: invite(ms(1)), subscription: subscription("CANCELLED", { plan: "business", currentPeriodEnd: ms(1) }) }, "CANCELLED", "cancelled_until_period_end"],
  ["on Business, its access ended by the owner", { account: accepted, business: invite(ms(0)), subscription: subscription("ACTIVE", { plan: "business" }) }, "EXPIRED", "business_ended"],
  ["on Business with no invitation", { account: accepted, subscription: subscription("ACTIVE", { plan: "business" }) }, "EXPIRED", "business_ended"],
  ["invited to Business, a tester", { account: accepted, business: invite(), tester: tester() }, "TESTER", "tester"],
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

test("only the owner's, a running tester grant, the trial, an active subscription, a past-due grace and a cancelled period still to run may use the app", () => {
  const allowed = cases.filter(([, items]) => status(items).access.allowed).map(([, , state]) => state);
  assert.deepEqual(new Set(allowed), new Set(["OWNER", "TESTER", "TRIAL", "ACTIVE", "PAST_DUE", "CANCELLED"]));
});

test("the role is the owner's or a running tester's, and their plan none and Pro; the grant is answered as it stands", () => {
  const owner = status({ account: accepted, owner: true, subscription: subscription("ACTIVE") });
  assert.deepEqual([owner.role, owner.plan], ["owner", null]);
  const running = status({ account: accepted, tester: tester(ms(HOUR)), subscription: subscription("ACTIVE") });
  assert.deepEqual([running.role, running.plan], ["tester", "pro"]);
  assert.deepEqual(running.tester, { state: "ACTIVE", grantedAt: ms(-24 * HOUR), endsAt: ms(HOUR), cancelledAt: null });
  const ended = status({ account: accepted, tester: tester(ms(-HOUR)) });
  assert.deepEqual([ended.role, ended.plan, ended.tester?.state], [null, null, "ENDED"]);
  assert.equal(status({ account: accepted, tester: tester(undefined, { cancelledAt: ms(-HOUR) }) }).tester?.state, "CANCELLED");
  assert.equal(status({ account: accepted, owner: false, tester: null }).role, null, "a customer's has none");
  assert.equal(status({ account: accepted }).tester, null);
});

test("the owner's account and a running tester's are never billed; a tester's ended, or a customer's, is", () => {
  assert.equal(neverBilled(status({ account: accepted, owner: true })), true);
  assert.equal(neverBilled(status({ account: accepted, tester: tester(ms(HOUR)) })), true);
  assert.equal(neverBilled(status({ account: accepted, tester: tester(ms(-HOUR)) })), false);
  assert.equal(neverBilled(status({ account: accepted, subscription: subscription("ACTIVE") })), false);
  assert.equal(neverBilled(status({ account: accepted, trial: trial(2) })), false);
  assert.equal(neverBilled(status({ account: { ...accepted, disabledAt: ms(0) }, owner: true })), true, "disabled, it is still the owner's");
  assert.deepEqual([status({ account: { ...accepted, disabledAt: ms(0) }, tester: tester() }).role, status({ account: { ...accepted, disabledAt: ms(0) }, tester: tester() }).access.allowed], ["tester", false]);
});

test("the same items move from one state to the next as the server's clock does, and only with it", () => {
  const items: Items = { account: accepted, trial: trial(30, { usedUpAt: "2026-10-14T00:00:00Z" }) };
  assert.equal(status(items, new Date("2026-10-14T00:59:59.999Z")).state, "TRIAL");
  assert.equal(status(items, new Date("2026-10-14T01:00:00.000Z")).state, "EXPIRED");
  assert.equal(status({ account: accepted, trial: trial(3) }, new Date("2030-01-01T00:00:00Z")).state, "TRIAL", "a trial with sign-ups left never runs out by the clock");
  const cancelled: Items = { account: accepted, subscription: subscription("CANCELLED", { currentPeriodEnd: "2026-11-01T00:00:00Z" }) };
  assert.equal(status(cancelled, new Date("2026-10-31T23:59:59Z")).state, "CANCELLED");
  assert.equal(status(cancelled, new Date("2026-11-01T00:00:01Z")).state, "EXPIRED");
  const pastDue: Items = { account: accepted, subscription: subscription("PAST_DUE", { pastDueSince: "2026-10-14T00:00:00Z" }) };
  assert.equal(status(pastDue, new Date("2026-10-16T23:59:59Z")).access.allowed, true);
  assert.equal(status(pastDue, new Date("2026-10-17T00:00:00Z")).access.allowed, false);
});

test("the trial's answer: its plan and start as written, and its sign-ups, taken and left, never fewer than 0", () => {
  assert.deepEqual(status({ account: accepted, trial: trial(7) }).trial, { plan: "pro", startedAt: ms(-HOUR), signups: 30, signupsUsed: 7, signupsLeft: 23 });
  assert.deepEqual(trialSignups({ signups: 30, signupsUsed: 31 }), { signups: 30, signupsUsed: 31, signupsLeft: 0 });
  assert.deepEqual(trialSignups({}), { signups: 30, signupsUsed: 0, signupsLeft: 30 }, "a 24-hour trial's TRIAL from before");
  assert.deepEqual(trialSignups({ signups: 5, signupsUsed: 2 }), { signups: 5, signupsUsed: 2, signupsLeft: 3 }, "a trial keeps the number it started with");
  assert.equal(status({ account: accepted }).trial, null);
});

test("the subscription's answer: its status, plan, period, whether it cancels at the period's end, and when a past-due grace ends", () => {
  assert.deepEqual(status({ account: accepted, subscription: subscription("PAST_DUE", { pastDueSince: "2026-10-13T08:30:00Z", currentPeriodEnd: "2026-11-01T00:00:00Z" }) }).subscription, {
    status: "PAST_DUE",
    plan: "run",
    interval: null,
    currentPeriodEnd: "2026-11-01T00:00:00Z",
    cancelAtPeriodEnd: false,
    graceEndsAt: "2026-10-16T08:30:00Z",
    followedBy: null,
    discount: null,
    nextChargeCents: null,
  });
  const cancelled = status({ account: accepted, subscription: subscription("CANCELLED", { cancelAtPeriodEnd: true }) }).subscription;
  assert.equal(cancelled?.cancelAtPeriodEnd, true);
  assert.equal(cancelled?.graceEndsAt, null);
  assert.equal(status({ account: accepted, subscription: { status: "ACTIVE", plan: "pro" } }).subscription?.currentPeriodEnd, null);
  // How often it bills: a monthly Pro's item from before yearly Pro has none, as every one was monthly then.
  assert.equal(status({ account: accepted, subscription: { status: "ACTIVE", plan: "pro" } }).subscription?.interval, "month");
  assert.equal(status({ account: accepted, subscription: { status: "ACTIVE", plan: "pro", interval: "year" } }).subscription?.interval, "year");
  assert.equal(status({ account: accepted, subscription: { status: "ACTIVE", plan: "pro", interval: "fortnight" } }).subscription?.interval, "month");
  assert.equal(status({ account: accepted }).subscription, null);
});

test("an active subscription's discount is said with what its next renewal charges; a cancelled one's, and a charge without a discount, aren't", () => {
  const free = { percentOff: 100, amountOffCents: null, until: "2027-11-17T08:00:00Z" };
  const active = status({ account: accepted, subscription: { status: "ACTIVE", plan: "pro", currentPeriodEnd: "2026-11-17T08:00:00Z", discount: free, nextChargeCents: 0 } }).subscription;
  assert.deepEqual([active?.discount, active?.nextChargeCents], [free, 0]);
  const unread = status({ account: accepted, subscription: { status: "ACTIVE", plan: "pro", discount: { percentOff: 20, amountOffCents: null, until: null } } }).subscription;
  assert.deepEqual([unread?.discount, unread?.nextChargeCents], [{ percentOff: 20, amountOffCents: null, until: null }, null], "Stripe's preview not read: no charge to say");
  const cancelled = status({ account: accepted, subscription: { status: "CANCELLED", plan: "pro", currentPeriodEnd: ms(86_400_000), cancelAtPeriodEnd: true, discount: free, nextChargeCents: 0 } }).subscription;
  assert.deepEqual([cancelled?.discount, cancelled?.nextChargeCents], [null, null]);
  assert.equal(status({ account: accepted, subscription: { status: "ACTIVE", plan: "pro", nextChargeCents: 19900 } }).subscription?.nextChargeCents, null);
});

test("the plan is the subscription's, or else the trial's, and none that isn't a plan", () => {
  assert.equal(status({ account: accepted, trial: trial(2) }).plan, "pro");
  assert.equal(status({ account: accepted, trial: trial(30) }).plan, "pro", "a used-up trial was still of Pro");
  assert.equal(status({ account: accepted, trial: trial(2), subscription: subscription("ACTIVE") }).plan, "run");
  assert.equal(status({ account: { ...accepted, disabledAt: ms(0) }, subscription: subscription("ACTIVE", { plan: "pro" }) }).plan, "pro");
  assert.equal(status({ account: accepted, subscription: subscription("ACTIVE", { plan: "enterprise" }) }).plan, null);
  assert.equal(status({ account: accepted, trial: trial(2, { plan: "gold" }) }).trial?.plan, null);
  assert.equal(status({ account: accepted }).plan, null);
});
