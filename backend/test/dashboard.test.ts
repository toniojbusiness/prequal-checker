import type { ScanCommand } from "@aws-sdk/lib-dynamodb";
import assert from "node:assert/strict";
import { test } from "node:test";
import { customersHandler } from "../src/handlers/adminCustomers.ts";
import { overviewHandler } from "../src/handlers/adminOverview.ts";
import { runsHandler } from "../src/handlers/adminRuns.ts";
import { customersOf, overviewOf, perDay, runsOf, snapshotOf, tableEverything } from "../src/lib/dashboard.ts";
import { logger } from "../src/lib/log.ts";
import { type People, peopleFromEnvironment, peopleOf, type Person } from "../src/lib/people.ts";
import { monthlyCentsOf, stripeBilled } from "../src/lib/stripe.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { signedIn } from "./events.ts";

// The owner's Admin panels' figures (docs/api-contract.md, GET /admin/overview and GET
// /admin/customers): every account with its plan, state and computers, how many of each, the new
// ones a day, and what the subscriptions bill a month; the owner's alone.

const OWNER = "0a000000-0000-4000-8000-00000000000a";
const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const KEY = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
const NOW = new Date("2026-10-15T12:00:00Z");
const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const id = (n: number) => `c0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A table of every kind of account, as a scan reads it: its items, with their keys. */
function items(): Record<string, unknown>[] {
  const user = (n: number, sk: string, item: Record<string, unknown> = {}) => ({ PK: `USER#${id(n)}`, SK: sk, ...item });
  const accepted = { termsVersion: CURRENT_TERMS, createdAt: "2026-10-01T00:00:00Z" };
  return [
    // 1: the trial, a computer seen.
    user(1, "ACCOUNT", accepted),
    user(1, "TRIAL", { plan: "pro", startedAt: "2026-10-14T00:00:00Z", signups: 30, signupsUsed: 3 }),
    user(1, `DEVICE#${INSTALLATION}`, { status: "ACTIVE", lastSeenAt: "2026-10-15T10:00:00Z" }),
    // 2: Pro, paid, two computers and one removed; 2 people, over the 1 the owner lowered it to.
    user(2, "ACCOUNT", { ...accepted, activeProfiles: 2 }),
    user(2, "ENTITLEMENTS", { maxProfiles: 1, grantedBy: OWNER, grantedAt: "2026-10-14T00:00:00Z", reason: "set from the Admin panel" }),
    user(2, "SUBSCRIPTION", { status: "ACTIVE", plan: "pro", provider: "stripe", providerSubscriptionId: "sub_pro_old" }),
    user(2, "DEVICE#a", { status: "ACTIVE", lastSeenAt: "2026-10-12T00:00:00Z" }),
    user(2, "DEVICE#b", { status: "ACTIVE", lastSeenAt: "2026-10-14T00:00:00Z" }),
    user(2, "DEVICE#c", { status: "REMOVED", lastSeenAt: "2026-10-15T11:00:00Z" }),
    // 3: Pro, its payment failed.
    user(3, "ACCOUNT", accepted),
    user(3, "SUBSCRIPTION", { status: "PAST_DUE", plan: "pro", pastDueSince: "2026-10-15T00:00:00Z", providerSubscriptionId: "sub_late" }),
    // 4: Run, with this month's charges and last month's.
    user(4, "ACCOUNT", accepted),
    user(4, "SUBSCRIPTION", { status: "ACTIVE", plan: "run" }),
    { PK: `RUNS#${id(4)}`, SK: "RUN#r1", runId: "r1", kind: "yolo", state: "begun", amountCents: 5000, paidAt: "2026-10-02T00:00:00Z" },
    { PK: `RUNS#${id(4)}`, SK: "RUN#r2", runId: "r2", kind: "site", state: "paid", amountCents: 5000, paidAt: "2026-10-15T11:00:00Z" },
    { PK: `RUNS#${id(4)}`, SK: "RUN#r3", runId: "r3", kind: "site", state: "refunded", amountCents: 5000, paidAt: "2026-10-03T00:00:00Z" },
    { PK: `RUNS#${id(4)}`, SK: "RUN#r4", runId: "r4", kind: "yolo", state: "begun", amountCents: 5000, paidAt: "2026-09-30T23:59:59Z" },
    { PK: `RUNS#${id(4)}`, SK: "RUN#r5", runId: "r5", kind: "yolo", state: "retry", startedAt: "2026-10-04T00:00:00Z" },
    // 5: Business, paid at its own price.
    user(5, "ACCOUNT", accepted),
    user(5, "BUSINESS", { invitedBy: OWNER, invitedAt: "2026-10-01T00:00:00Z", priceCents: 125000, priceId: "price_b" }),
    user(5, "SUBSCRIPTION", { status: "ACTIVE", plan: "business", providerSubscriptionId: "sub_biz", currentPeriodEnd: "2026-11-01T00:00:00Z" }),
    // 6: invited to Business, not subscribed.
    user(6, "ACCOUNT", accepted),
    user(6, "BUSINESS", { invitedBy: OWNER, invitedAt: "2026-10-10T00:00:00Z", priceCents: 49900, priceId: "price_c" }),
    // 7: a tester, the owner's 3 people and any number of computers over a tester's own.
    user(7, "ACCOUNT", { ...accepted, activeProfiles: 2 }),
    user(7, "TESTER", { grantedBy: OWNER, grantedAt: "2026-10-01T00:00:00Z" }),
    user(7, "ENTITLEMENTS", { maxProfiles: 3, maxDevices: null, swapsPer30Days: 5 }),
    // 8: Pro, cancelled, its period on.
    user(8, "ACCOUNT", accepted),
    user(8, "SUBSCRIPTION", { status: "CANCELLED", plan: "pro", currentPeriodEnd: "2026-10-30T00:00:00Z" }),
    // 9: its trial used up.
    user(9, "ACCOUNT", accepted),
    user(9, "TRIAL", { plan: "pro", startedAt: "2026-09-01T00:00:00Z", signups: 30, signupsUsed: 30, usedUpAt: "2026-09-02T00:00:00Z" }),
    // 10: disabled.
    user(10, "ACCOUNT", { ...accepted, disabledAt: "2026-10-05T00:00:00Z" }),
    // 11: signed up, the terms never accepted: nothing in the table but what its first request made.
    // 12: Pro, paid, with no Stripe subscription of its own (the admin script's).
    user(12, "ACCOUNT", accepted),
    user(12, "SUBSCRIPTION", { status: "ACTIVE", plan: "pro", provider: "admin" }),
    // The owner.
    { PK: `USER#${OWNER}`, SK: "ACCOUNT", ...accepted },
    // What a snapshot doesn't read.
    user(1, "TERMS#2026-10", { acceptedAt: "x" }),
    user(1, "PROFILE#k", { claimedAt: "x" }),
    { PK: "AUDIT", SK: "2026-10-01T00:00:00Z#x", action: "tester.grant" },
    // A plan's item, which its accounts' limits are over: Business's 3 computers here, not none.
    { PK: "PLAN#business", SK: "ENTITLEMENTS", maxDevices: 3 },
    // The trial's sign-ups: when each was taken, never its codes.
    { PK: `RUNS#${id(1)}`, SK: "TRIALSIGNUP#s1#p", profile: "code", person: "code", takenAt: "2026-10-14T01:00:00Z" },
    { PK: `RUNS#${id(1)}`, SK: "TRIALSIGNUP#s2#p", profile: "code", person: "code", takenAt: "2026-10-15T01:00:00Z" },
    { PK: `RUNS#${id(1)}`, SK: "TRIALSIGNUP#s3#p", profile: "code", person: "code", takenAt: "2026-09-01T01:00:00Z" },
    { PK: `RUNS#${id(1)}`, SK: "COVER#x#r1", kind: "yolo" },
  ];
}

/** The user pool's listing: each account but 12, made a day apart, and 11, which never accepted the terms. */
function listed(): Person[] {
  const people: Person[] = Array.from({ length: 11 }, (_, i) => ({ userId: id(i + 1), email: `c${i + 1}@example.com`, createdAt: new Date(Date.UTC(2026, 9, 1 + i)).toISOString().replace(".000", ""), signedIn: i !== 5 }));
  return [...people, { userId: OWNER, email: "owner@example.com", createdAt: "2026-09-01T00:00:00Z", signedIn: true }];
}

test("a snapshot sorts the table's items into each account's record and its runs, and leaves the rest out", () => {
  const snapshot = snapshotOf(items());
  assert.equal(snapshot.records.size, 12);
  const pro = snapshot.records.get(id(2))!;
  assert.deepEqual([pro.subscription?.plan, pro.devices.length, pro.devices.map((d) => d.installationId)], ["pro", 3, ["a", "b", "c"]]);
  assert.deepEqual(snapshot.records.get(id(1))!.profiles, []);
  assert.deepEqual(
    snapshot.runs.map((run) => [run.userId, run.runId]),
    ["r1", "r2", "r3", "r4", "r5"].map((run) => [id(4), run]),
  );
  assert.deepEqual(snapshot.trialSignups, [
    { userId: id(1), takenAt: "2026-10-14T01:00:00Z" },
    { userId: id(1), takenAt: "2026-10-15T01:00:00Z" },
    { userId: id(1), takenAt: "2026-09-01T01:00:00Z" },
  ]);
});

test("the runs a day are the backend's own records: Run's runs started, retries apart, and charged by when they were paid; the trial's sign-ups", () => {
  const items = [
    ...[
      { runId: "a", state: "begun", startedAt: "2026-10-14T10:00:00Z", paidAt: "2026-10-14T10:00:01Z", amountCents: 5000 },
      // Started late on a day, paid after midnight UTC: started the 14th, charged the 15th.
      { runId: "b", state: "paid", startedAt: "2026-10-14T23:59:59Z", paidAt: "2026-10-15T00:00:02Z", amountCents: 5000 },
      { runId: "c", state: "retry", startedAt: "2026-10-15T09:00:00Z" },
      { runId: "d", state: "refunded", startedAt: "2026-10-15T09:00:00Z", paidAt: "2026-10-15T09:00:01Z", amountCents: 5000 },
      { runId: "e", state: "declined", startedAt: "2026-10-15T10:00:00Z" },
      { runId: "f", state: "begun", startedAt: "2026-09-01T10:00:00Z", paidAt: "2026-09-01T10:00:01Z", amountCents: 5000 },
    ].map((run) => ({ PK: `RUNS#${id(4)}`, SK: `RUN#${run.runId}`, kind: "yolo", ...run })),
    { PK: `RUNS#${id(1)}`, SK: "TRIALSIGNUP#s#p", takenAt: "2026-10-15T01:00:00Z" },
  ];
  const runs = runsOf(snapshotOf(items), NOW);
  assert.equal(runs.days.length, 30);
  assert.deepEqual(runs.days.slice(-2), [
    { day: "2026-10-14", runStarted: 2, runRetries: 0, runCharged: 1, trialSignups: 0 },
    { day: "2026-10-15", runStarted: 2, runRetries: 1, runCharged: 1, trialSignups: 1 },
  ]);
  assert.deepEqual(runs.totals, { runStarted: 4, runRetries: 1, runCharged: 2, chargedCents: 10000, refunded: 1, declined: 1, trialSignups: 1 });
});

test("each account's plan and state are its own requests', NEW before it accepted the terms and INVITED to a Business it hasn't subscribed to", () => {
  const customers = customersOf(snapshotOf(items()), listed(), new Set([OWNER]), NOW);
  const of = (n: number) => customers.find((c) => c.userId === id(n))!;
  assert.deepEqual(
    Array.from({ length: 12 }, (_, i) => [of(i + 1).plan, of(i + 1).state]),
    [
      ["trial", "TRIAL"],
      ["pro", "ACTIVE"],
      ["pro", "PAST_DUE"],
      ["run", "ACTIVE"],
      ["business", "ACTIVE"],
      ["business", "INVITED"],
      ["tester", "TESTER"],
      ["pro", "CANCELLED"],
      ["none", "EXPIRED"],
      ["none", "DISABLED"],
      ["none", "NEW"],
      ["pro", "ACTIVE"],
    ],
  );
  const unset = { maxProfiles: "plan", maxDevices: "plan" };
  assert.deepEqual(customers.find((c) => c.userId === OWNER)!, {
    userId: OWNER,
    email: "owner@example.com",
    createdAt: "2026-09-01T00:00:00Z",
    signedIn: true,
    state: "OWNER",
    plan: "owner",
    computers: 0,
    lastSeenAt: null,
    limits: { maxProfiles: null, maxDevices: null, set: unset, defaults: { maxProfiles: null, maxDevices: null }, profiles: 0, computers: 0 },
  });
  // Each one's limits: the owner's overrides over the plan's (its PLAN# item's, else the code's), or a tester's own.
  assert.deepEqual(of(7).limits, { maxProfiles: 3, maxDevices: null, set: { maxProfiles: 3, maxDevices: null }, defaults: { maxProfiles: 2, maxDevices: 2 }, profiles: 2, computers: 0 });
  assert.deepEqual(of(2).limits, { maxProfiles: 1, maxDevices: 2, set: { maxProfiles: 1, maxDevices: "plan" }, defaults: { maxProfiles: null, maxDevices: 2 }, profiles: 2, computers: 2 }, "lowered below what it has");
  assert.deepEqual([of(5).limits.maxProfiles, of(5).limits.maxDevices, of(6).limits.maxDevices], [null, 3, 3], "Business's, invited or paid");
  assert.deepEqual([of(1).limits.maxDevices, of(4).limits.maxDevices], [2, 1], "the trial's plan's, and Run's");
  assert.equal(of(9).limits.maxDevices, 2, "its trial over: its trial's plan's");
  assert.deepEqual(of(11).limits, { maxProfiles: null, maxDevices: null, set: unset, defaults: { maxProfiles: null, maxDevices: null }, profiles: 0, computers: 0 }, "no plan: its overrides alone");
  // Its active computers, and when any was last seen (a removed one too).
  assert.deepEqual([of(2).computers, of(2).lastSeenAt, of(1).computers], [2, "2026-10-15T11:00:00Z", 1]);
  assert.deepEqual([of(6).email, of(6).signedIn], ["c6@example.com", false]);
  // In the table, not the user pool (deleted from it): no email, and when the table made it.
  assert.deepEqual([of(12).email, of(12).createdAt], [null, "2026-10-01T00:00:00Z"]);
  // Newest first.
  assert.deepEqual(
    customers.slice(0, 3).map((c) => c.userId),
    [id(11), id(10), id(9)],
  );
});

test("the overview counts the accounts by state and plan, the new ones a day, and what the paid subscriptions bill a month, Stripe's amount each", () => {
  const overview = overviewOf(snapshotOf(items()), listed(), new Set([OWNER]), new Map([["sub_pro_old", 5995], ["sub_biz", 125000], ["sub_other", 777]]), NOW);
  assert.equal(overview.accounts.total, 13);
  assert.deepEqual(overview.accounts.byState, { NEW: 1, TRIAL: 1, ACTIVE: 4, PAST_DUE: 1, CANCELLED: 1, INVITED: 1, EXPIRED: 1, DISABLED: 1, TESTER: 1, OWNER: 1 });
  assert.deepEqual(overview.accounts.byPlan, { trial: 1, pro: 4, run: 1, business: 2, tester: 1, owner: 1, none: 3 });
  // 30 days to today, oldest first: the accounts made Oct 1 to 11 one a day.
  assert.equal(overview.newAccounts.length, 30);
  assert.deepEqual(overview.newAccounts[0], { day: "2026-09-16", count: 0 });
  assert.deepEqual(overview.newAccounts.at(-1), { day: "2026-10-15", count: 0 });
  assert.deepEqual(
    overview.newAccounts.filter((d) => d.count).map((d) => d.day),
    ["2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04", "2026-10-05", "2026-10-06", "2026-10-07", "2026-10-08", "2026-10-09", "2026-10-10", "2026-10-11"],
  );
  // Active Pro: Stripe's $59.95 for the one it bills at an old price, Pro's own $199 for the one Stripe doesn't bill; Business's own price; neither the past due nor the cancelled.
  assert.deepEqual(overview.revenue, {
    monthlyCents: 5995 + 19900 + 125000,
    pro: { subscriptions: 2, monthlyCents: 5995 + 19900 },
    business: { subscriptions: 1, monthlyCents: 125000 },
    // This month's charges that stand: paid and begun, not the refunded, last month's or a retry.
    run: { month: "2026-10", charges: 2, chargedCents: 10000 },
    amountsFrom: "stripe",
  });
  // Stripe unreachable: the backend's own prices.
  const offline = overviewOf(snapshotOf(items()), listed(), new Set([OWNER]), null, NOW);
  assert.deepEqual([offline.revenue.pro.monthlyCents, offline.revenue.business.monthlyCents, offline.revenue.amountsFrom], [2 * 19900, 125000, "backend"]);
});

test("new accounts a day: 30 days to today, UTC, a time that isn't one left out", () => {
  const days = perDay(["2026-10-15T23:59:59Z", "2026-10-15T00:00:00Z", "2026-09-16T00:00:00Z", "2026-09-15T23:59:59Z", null, "soon"], NOW);
  assert.deepEqual([days.length, days[0], days.at(-1)], [30, { day: "2026-09-16", count: 1 }, { day: "2026-10-15", count: 2 }]);
});

test("the table is read whole in 4 parts at once, every page of each, keeping only the items a snapshot reads", async () => {
  const sent: ScanCommand[] = [];
  const everything = tableEverything("prequal-checker-test", {
    async send(command) {
      sent.push(command);
      const { Segment, ExclusiveStartKey } = command.input;
      if (Segment === 2 && !ExclusiveStartKey) return { Items: [{ PK: `USER#${id(1)}`, SK: "ACCOUNT" }], LastEvaluatedKey: { PK: "x", SK: "y" } };
      if (Segment === 2) return { Items: [{ PK: `RUNS#${id(1)}`, SK: "RUN#r", runId: "r" }] };
      return { Items: [] };
    },
  });
  const snapshot = await everything.snapshot();
  assert.deepEqual([snapshot.records.size, snapshot.runs.length], [1, 1]);
  assert.equal(sent.length, 5);
  assert.deepEqual(
    sent.map((command) => command.input.Segment).sort(),
    [0, 1, 2, 2, 3],
  );
  assert.deepEqual(sent[0]?.input, {
    TableName: "prequal-checker-test",
    Segment: 0,
    TotalSegments: 4,
    FilterExpression: "SK IN (:sk0, :sk1, :sk2, :sk3, :sk4, :sk5, :sk6) OR begins_with(SK, :prefix0) OR begins_with(SK, :prefix1) OR begins_with(SK, :prefix2)",
    ExpressionAttributeValues: { ":sk0": "ACCOUNT", ":sk1": "TRIAL", ":sk2": "SUBSCRIPTION", ":sk3": "TESTER", ":sk4": "BUSINESS", ":sk5": "USAGE", ":sk6": "ENTITLEMENTS", ":prefix0": "DEVICE#", ":prefix1": "RUN#", ":prefix2": "TRIALSIGNUP#" },
  });
  assert.deepEqual(sent.find((command) => command.input.ExclusiveStartKey)?.input.ExclusiveStartKey, { PK: "x", SK: "y" });
});

test("the user pool is listed whole, 60 a page, and the owners' group", async () => {
  const sent: { name: string; input: Record<string, unknown> }[] = [];
  const people = peopleFromEnvironment({ USER_POOL_ID: "us-east-1_pool" }, {
    async send(command) {
      sent.push({ name: command.constructor.name, input: command.input as unknown as Record<string, unknown> });
      if (command.constructor.name === "ListUsersInGroupCommand") return { Users: [{ Username: OWNER }] };
      if (!("PaginationToken" in command.input)) return { Users: [{ Username: "u1", UserStatus: "CONFIRMED", UserCreateDate: new Date("2026-10-01T00:00:00.123Z"), Attributes: [{ Name: "sub", Value: id(1) }, { Name: "email", Value: "a@example.com" }] }], PaginationToken: "next" };
      return { Users: [{ Username: id(2), UserStatus: "FORCE_CHANGE_PASSWORD", Attributes: [] }] };
    },
  });
  assert.deepEqual(await people.list(), [
    { userId: id(1), email: "a@example.com", createdAt: "2026-10-01T00:00:00Z", signedIn: true },
    { userId: id(2), email: null, createdAt: null, signedIn: false },
  ]);
  assert.deepEqual(await people.owners(), new Set([OWNER]));
  assert.deepEqual(
    sent.map((call) => [call.name, call.input]),
    [
      ["ListUsersCommand", { UserPoolId: "us-east-1_pool", Limit: 60, AttributesToGet: ["sub", "email"] }],
      ["ListUsersCommand", { UserPoolId: "us-east-1_pool", Limit: 60, AttributesToGet: ["sub", "email"], PaginationToken: "next" }],
      ["ListUsersInGroupCommand", { UserPoolId: "us-east-1_pool", GroupName: "owners", Limit: 60 }],
    ],
  );
  assert.deepEqual(peopleOf([{ Attributes: [] }]), []);
});

test("what a subscription bills a month: its prices' monthly amounts, a year's a twelfth; one not in dollars or not recurring is none", async () => {
  const price = (unit_amount: number | null, interval: string, interval_count = 1, currency = "usd") => ({ unit_amount, currency, recurring: { interval, interval_count } }) as Parameters<typeof monthlyCentsOf>[0];
  assert.equal(monthlyCentsOf(price(19900, "month")), 19900);
  assert.equal(monthlyCentsOf(price(120000, "year")), 10000);
  assert.equal(monthlyCentsOf(price(1000, "week")), 4333);
  assert.equal(monthlyCentsOf(price(19900, "month", 3)), 6633);
  assert.equal(monthlyCentsOf(price(5000, "month"), 2), 10000);
  for (const none of [price(100, "month", 1, "eur"), price(null, "month"), { unit_amount: 5000, currency: "usd", recurring: null }, null]) assert.equal(monthlyCentsOf(none as Parameters<typeof monthlyCentsOf>[0]), null);
  const listed = [
    { id: "sub_a", items: { data: [{ price: price(19900, "month"), quantity: 1 }] } },
    { id: "sub_b", items: { data: [{ price: price(100, "month", 1, "eur"), quantity: 1 }] } },
  ];
  let asked: unknown;
  const billed = stripeBilled({
    apiKey: async () => "sk_test_x",
    client: () =>
      ({
        subscriptions: {
          list(params: unknown) {
            asked = params;
            return { async *[Symbol.asyncIterator]() { yield* listed; } };
          },
        },
      }) as never,
  });
  assert.deepEqual(await billed.monthlyAmounts(), new Map([["sub_a", 19900]]));
  assert.deepEqual(asked, { status: "active", limit: 100 });
});

async function setUp() {
  const memory = memoryAccounts();
  const CUSTOMER = id(1);
  for (const userId of [OWNER, CUSTOMER]) {
    await memory.accounts.acceptTerms(userId, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
    memory.put(`USER#${userId}`, `DEVICE#${INSTALLATION}`, { installationId: INSTALLATION, status: "ACTIVE", cognitoDeviceKey: KEY });
    memory.put(`USER#${userId}`, "LEASE", { installationId: INSTALLATION, sessionId: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a", acquiredAt: "2026-10-14T00:00:00Z", renewedAt: "2026-10-14T00:00:00Z", leaseUntil: "2100-01-01T00:00:00Z", expiresAt: 0 });
  }
  memory.put(`USER#${CUSTOMER}`, "SUBSCRIPTION", { status: "ACTIVE", plan: "pro", providerSubscriptionId: "sub_1" });
  const people: People = {
    async list() {
      return [
        { userId: OWNER, email: "owner@example.com", createdAt: "2026-10-01T00:00:00Z", signedIn: true },
        { userId: CUSTOMER, email: "c1@example.com", createdAt: "2026-10-14T00:00:00Z", signedIn: true },
      ];
    },
    async owners() {
      return new Set([OWNER]);
    },
  };
  let stripeDown = false;
  const lines: unknown[] = [];
  const options = {
    now: () => NOW,
    everything: () => ({ snapshot: async () => snapshotOf(memory.keys().map((key) => ({ PK: key.split("|")[0], SK: key.split("|")[1], ...memory.item(key.split("|")[0]!, key.split("|")[1]!) }))) }),
    people: () => people,
    billed: () => ({ monthlyAmounts: async () => (stripeDown ? Promise.reject(new Error("Stripe didn't answer")) : new Map([["sub_1", 5995]])) }),
    log: logger({ info: () => undefined, warn: (line) => void lines.push(line), error: () => undefined }),
  };
  const overview = overviewHandler(() => memory.accounts, options);
  const customers = customersHandler(() => memory.accounts, options);
  const runs = runsHandler(() => memory.accounts, options);
  const as = (userId: string, owner = false) => {
    const claims = { sub: userId, token_use: "access", username: userId, device_key: KEY, ...(owner ? { "cognito:groups": "[owners]" } : {}) };
    const headers = { "x-installation-id": INSTALLATION };
    return { overview: () => overview(signedIn("GET /admin/overview", claims, { headers })), customers: () => customers(signedIn("GET /admin/customers", claims, { headers })), runs: () => runs(signedIn("GET /admin/runs", claims, { headers })) };
  };
  return { customer: as(CUSTOMER), owner: as(OWNER, true), lines, down: () => void (stripeDown = true) };
}

test("only the owner asks for the overview, the customers and the runs (403 owner_required otherwise)", async () => {
  const t = await setUp();
  for (const response of [await t.customer.overview(), await t.customer.customers(), await t.customer.runs()]) assert.deepEqual([response.statusCode, body(response).error], [403, "owner_required"]);
  const customers = await t.owner.customers();
  assert.equal(customers.statusCode, 200);
  assert.deepEqual(
    body(customers).customers.map((c: { email: string; plan: string; state: string; computers: number }) => [c.email, c.plan, c.state, c.computers]),
    [
      ["c1@example.com", "pro", "ACTIVE", 1],
      ["owner@example.com", "owner", "OWNER", 1],
    ],
  );
  const overview = await t.owner.overview();
  assert.equal(overview.statusCode, 200);
  assert.deepEqual([body(overview).accounts.total, body(overview).revenue.monthlyCents, body(overview).revenue.amountsFrom], [2, 5995, "stripe"]);
  const runs = await t.owner.runs();
  assert.deepEqual([runs.statusCode, body(runs).days.length, body(runs).totals.runStarted], [200, 30, 0]);
});

test("Stripe unreachable, the overview still answers, with the backend's own prices, and says so in the log", async () => {
  const t = await setUp();
  t.down();
  const overview = await t.owner.overview();
  assert.deepEqual([overview.statusCode, body(overview).revenue.monthlyCents, body(overview).revenue.amountsFrom], [200, 19900, "backend"]);
  assert.equal(t.lines.length, 1);
});
