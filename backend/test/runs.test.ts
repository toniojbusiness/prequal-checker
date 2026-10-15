import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import type { GetCommand, PutCommand, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import assert from "node:assert/strict";
import { test } from "node:test";
import { meHandler } from "../src/handlers/me.ts";
import { runsHandler } from "../src/handlers/runsStart.ts";
import { logger } from "../src/lib/log.ts";
import { type CoverItem, RETRY_HOURS, retryOf, type RunAsked, runsIn, type Sender, tableRuns, usageAfter } from "../src/lib/runs.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { fakeProvider, memoryRuns } from "./billingFakes.ts";
import { signedIn } from "./events.ts";

// POST /runs: OneProfile Run's runs, billed by the backend alone (docs/aws-architecture.md, "OneProfile Pro and Run").

const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const KEY = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
const RUN_1 = "11111111-1111-4111-8111-111111111111";
const RUN_2 = "22222222-2222-4222-8222-222222222222";
const RUN_3 = "33333333-3333-4333-8333-333333333333";
const PERIOD_END = "2026-11-14T12:00:00Z";
/** A profile's and a site's codes, as the app makes them. */
const SAM = "profileSam000000000000";
const JO = "profileJo0000000000000";
const site = (n: number) => `site${String(n).padStart(18, "0")}`;
/** A YOLO start of `profile`'s (a section, its Continue, a pass over Needs you), and a site run alone. */
const YOLO: RunAsked = { kind: "yolo", profile: SAM };
const alone = (n: number, profile = SAM): RunAsked => ({ kind: "site", profile, site: site(n) });
const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });

/** An account on `plan`, its installation an active device holding the session, and POST /runs and GET /me for it. */
async function account(plan: "run" | "pro" | null = "run", more: { provider?: string; tester?: boolean; owner?: boolean; status?: string } = {}) {
  const memory = memoryAccounts();
  const userId = "user-123";
  await memory.accounts.acceptTerms(userId, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
  memory.put(`USER#${userId}`, "ACCOUNT", { providerCustomerId: "cus_1" });
  if (plan) memory.put(`USER#${userId}`, "SUBSCRIPTION", { status: more.status ?? "ACTIVE", plan, provider: more.provider ?? "stripe", providerSubscriptionId: "sub_1", currentPeriodEnd: PERIOD_END, cancelAtPeriodEnd: false });
  else memory.put(`USER#${userId}`, "TRIAL", { plan: "pro", startedAt: "2026-10-14T00:00:00Z", endsAt: "2026-10-15T00:00:00Z" });
  if (more.tester) memory.put(`USER#${userId}`, "TESTER", { grantedBy: "owner-1", grantedAt: "2026-10-01T00:00:00Z" });
  memory.put(`USER#${userId}`, `DEVICE#${INSTALLATION}`, { status: "ACTIVE", cognitoDeviceKey: KEY });
  memory.put(`USER#${userId}`, "LEASE", { installationId: INSTALLATION, sessionId: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a", acquiredAt: "2026-10-14T11:58:00Z", renewedAt: "2026-10-14T11:58:00Z", leaseUntil: "2099-01-01T00:00:00Z", expiresAt: 0 });
  const stripe = fakeProvider();
  const { runs, before } = memoryRuns(memory);
  let now = new Date("2026-10-14T12:00:00Z");
  const claims = { sub: userId, token_use: "access", device_key: KEY, ...(more.owner ? { "cognito:groups": "[owners]" } : {}) };
  const handler = runsHandler(() => memory.accounts, { now: () => now, provider: stripe.provider, runs, log: quiet });
  const start = async (runId: unknown, asked: unknown) => handler(signedIn("POST /runs", claims, { headers: { "x-installation-id": INSTALLATION }, body: JSON.stringify({ runId, ...(asked as object) }) }));
  const me = async () => body(await meHandler(() => memory.accounts, { now: () => now, computerKey: async () => "computer", log: quiet })(signedIn("GET /me", claims, { headers: { "x-installation-id": INSTALLATION } })));
  return { ...memory, stripe, before, start, me, at: (iso: string) => (now = new Date(iso)) };
}

test("on OneProfile Run, a new YOLO pass is told to Stripe and counted; the same run id again is the same run, told once", async () => {
  const t = await account();
  const first = await t.start(RUN_1, YOLO);
  assert.deepEqual([first.statusCode, body(first)], [200, { run: { id: RUN_1, billed: true, reason: "new_run" }, usage: { runs: 1, centsPerRun: 999 } }]);
  assert.deepEqual(t.stripe.calls.filter((c) => c.call === "recordRun"), [{ call: "recordRun", customerId: "cus_1", identifier: `user-123.${RUN_1}`, at: "2026-10-14T12:00:00Z" }]);
  assert.deepEqual(t.item("RUNS#user-123", `RUN#${RUN_1}`), { runId: RUN_1, kind: "yolo", startedAt: "2026-10-14T12:00:00Z", state: "billed", billedAt: "2026-10-14T12:00:00Z", expiresAt: 1_791_979_200 + 400 * 86_400 });
  assert.deepEqual(t.item("RUNS#user-123", `COVER#2026-10-14T12:00:00Z#${RUN_1}`), { runId: RUN_1, startedAt: "2026-10-14T12:00:00Z", kind: "yolo", profile: SAM, expiresAt: 1_791_979_200 + 48 * 3600 });
  assert.deepEqual(t.item("USER#user-123", "USAGE"), { periodEnd: PERIOD_END, runs: 1, lastRunAt: "2026-10-14T12:00:00Z" });
  // A duplicate start (the app trying again after a timeout): the same answer, Stripe not told again.
  t.at("2026-10-14T12:00:30Z");
  assert.deepEqual(body(await t.start(RUN_1, YOLO)), { run: { id: RUN_1, billed: true, reason: "new_run" }, usage: { runs: 1, centsPerRun: 999 } });
  assert.equal(t.stripe.calls.filter((c) => c.call === "recordRun").length, 1);
  // GET /me says the period's runs and what each costs, for the card's estimate.
  assert.deepEqual((await t.me()).account.usage, { runs: 1, centsPerRun: 999 });
});

test("within 24 hours of a billed pass, every section's YOLO, its Continue and every site run alone, for the same profile, are part of it; another profile's, or after, a new run", async () => {
  const t = await account();
  await t.start(RUN_1, YOLO);
  // The pass's other sections, a Continue, a pass over Needs you, a section again: each a YOLO start of the same profile.
  for (const [hour, id] of [["13", RUN_2], ["15", RUN_3], ["20", "44444444-4444-4444-8444-444444444444"]] as const) {
    t.at(`2026-10-14T${hour}:00:00Z`);
    assert.deepEqual(body(await t.start(id, YOLO)), { run: { id, billed: false, reason: "retry" }, usage: { runs: 1, centsPerRun: 999 } }, hour);
  }
  assert.equal(t.item("RUNS#user-123", `RUN#${RUN_2}`)?.retryOf, RUN_1);
  // Any site run alone: one of the pass's sites, run again.
  assert.equal(body(await t.start("55555555-5555-4555-8555-555555555555", alone(7))).run.reason, "retry");
  // Another profile's pass and site: new runs of their own.
  assert.equal(body(await t.start("66666666-6666-4666-8666-666666666666", { kind: "yolo", profile: JO })).run.reason, "new_run");
  assert.equal(body(await t.start("77777777-7777-4777-8777-777777777777", alone(7, "profileX0000000000000a"))).run.reason, "new_run");
  // 24 hours after the pass began, its profile's next YOLO start is a new pass.
  t.at("2026-10-15T12:00:00Z");
  const next = await t.start("88888888-8888-4888-8888-888888888888", YOLO);
  assert.deepEqual(body(next), { run: { id: "88888888-8888-4888-8888-888888888888", billed: true, reason: "new_run" }, usage: { runs: 4, centsPerRun: 999 } });
  assert.equal(t.stripe.runs.size, 4, "Stripe counted 4 runs: two passes of Sam's, Jo's pass, and a site alone");
  assert.deepEqual((await t.me()).account.usage, { runs: 4, centsPerRun: 999 });
});

test("a site run alone is one run, and running that site again within 24 hours is part of it; another site, or a YOLO start, is a run of its own", async () => {
  const t = await account();
  assert.deepEqual(body(await t.start(RUN_1, alone(1))).run, { id: RUN_1, billed: true, reason: "new_run" });
  assert.deepEqual(t.item("RUNS#user-123", `COVER#2026-10-14T12:00:00Z#${RUN_1}`), { runId: RUN_1, startedAt: "2026-10-14T12:00:00Z", kind: "site", profile: SAM, site: site(1), expiresAt: 1_791_979_200 + 48 * 3600 });
  t.at("2026-10-14T18:00:00Z");
  assert.equal(body(await t.start(RUN_2, alone(1))).run.reason, "retry");
  assert.equal(body(await t.start(RUN_3, alone(2))).run.reason, "new_run");
  // A site run alone covers no section: a YOLO start after it is a pass of its own, which then covers every site.
  assert.equal(body(await t.start("44444444-4444-4444-8444-444444444444", YOLO)).run.reason, "new_run");
  assert.equal(body(await t.start("55555555-5555-4555-8555-555555555555", alone(9))).run.reason, "retry");
  assert.equal(t.stripe.runs.size, 3);
});

test("a run Stripe didn't hear of isn't counted, and the same id again tells Stripe and counts it once", async () => {
  const t = await account();
  t.stripe.failing.add("recordRun");
  assert.equal((await t.start(RUN_1, YOLO)).statusCode, 500, "the app is told it didn't start");
  assert.equal(t.item("RUNS#user-123", `RUN#${RUN_1}`)?.state, "pending");
  assert.equal(t.item("USER#user-123", "USAGE"), undefined, "nothing counted");
  t.stripe.failing.clear();
  assert.equal(body(await t.start(RUN_2, alone(1))).run.reason, "new_run", "and it covers nothing");
  assert.deepEqual(body(await t.start(RUN_1, YOLO)).run, { id: RUN_1, billed: true, reason: "new_run" });
  assert.deepEqual([t.stripe.runs.size, t.item("USER#user-123", "USAGE")?.runs], [2, 2]);
  // The retry was told with the run's first time, the identifier the same.
  assert.deepEqual(t.stripe.runs.get(`user-123.${RUN_1}`), { customerId: "cus_1", at: "2026-10-14T12:00:00Z" });
});

test("two requests of the same run at once, or of two runs at once, count each run once", async () => {
  const t = await account();
  // Another request bills the same run between this one's telling Stripe and its write.
  let raced = false;
  t.before.bill = () => {
    if (raced) return;
    raced = true;
    t.put("RUNS#user-123", `RUN#${RUN_1}`, { state: "billed", billedAt: "2026-10-14T12:00:00Z" });
    t.put("USER#user-123", "USAGE", { periodEnd: PERIOD_END, runs: 1 });
  };
  assert.deepEqual(body(await t.start(RUN_1, YOLO)), { run: { id: RUN_1, billed: true, reason: "new_run" }, usage: { runs: 1, centsPerRun: 999 } });
  // Another run counted between this one's read of the count and its write: read again, counted after it.
  raced = false;
  t.before.bill = () => {
    if (raced) return;
    raced = true;
    t.put("USER#user-123", "USAGE", { periodEnd: PERIOD_END, runs: 2 });
  };
  assert.equal(body(await t.start(RUN_2, { kind: "yolo", profile: JO })).usage.runs, 3);
});

test("a new billing period counts from 1; Pro, a trial, a tester's, the owner's and a test subscription's runs bill nothing and write nothing", async () => {
  const t = await account();
  t.put("USER#user-123", "USAGE", { periodEnd: "2026-10-14T00:00:00Z", runs: 7 });
  assert.equal(body(await t.start(RUN_1, YOLO)).usage.runs, 1);
  for (const [plan, more] of [["pro", {}], [null, {}], ["run", { tester: true }], ["run", { owner: true }], ["run", { provider: "admin" }]] as const) {
    const other = await account(plan, more);
    const answer = await other.start(RUN_1, YOLO);
    assert.deepEqual([answer.statusCode, body(answer)], [200, { run: { id: RUN_1, billed: false, reason: "not_metered" }, usage: null }], JSON.stringify([plan, more]));
    assert.deepEqual([other.stripe.calls, other.keys().filter((key) => key.startsWith("RUNS#") || key.endsWith("|USAGE"))], [[], []]);
    assert.equal((await other.me()).account.usage, null);
  }
});

test("a Run account past due within its grace, or cancelled with its period on, is billed by the run; expired, it may start none", async () => {
  const pastDue = await account("run", { status: "PAST_DUE" });
  pastDue.put("USER#user-123", "SUBSCRIPTION", { pastDueSince: "2026-10-14T11:00:00Z" });
  assert.equal(body(await pastDue.start(RUN_1, YOLO)).run.billed, true);
  const cancelled = await account("run", { status: "CANCELLED" });
  assert.equal(body(await cancelled.start(RUN_1, YOLO)).run.billed, true);
  cancelled.at("2026-11-14T12:00:01Z");
  const ended = await cancelled.start(RUN_2, alone(1));
  assert.deepEqual([ended.statusCode, body(ended)], [403, { error: "account_expired", reason: "subscription_ended" }]);
  assert.equal(cancelled.stripe.runs.size, 1);
});

test("a run's body is checked: a UUID, a kind, the profile's code, and a site's for a site run alone", async () => {
  const t = await account();
  for (const [runId, asked] of [
    [undefined, YOLO],
    ["not-a-uuid", YOLO],
    [RUN_1, { kind: "section", profile: SAM }],
    [RUN_1, { kind: "yolo" }],
    [RUN_1, { kind: "yolo", profile: "short" }],
    [RUN_1, { kind: "yolo", profile: SAM, site: site(1) }],
    [RUN_1, { kind: "site", profile: SAM }],
    [RUN_1, { kind: "site", profile: SAM, site: 42 }],
  ] as const) {
    assert.equal((await t.start(runId, asked)).statusCode, 400, JSON.stringify([runId, asked]));
  }
  assert.deepEqual(t.stripe.calls, []);
  assert.equal((await t.start(RUN_1, alone(1))).statusCode, 200);
});

test("the rules: a pass covers its profile's every start for 24 hours; a site run alone, that site's", () => {
  const now = new Date("2026-10-15T12:00:00Z");
  const cover = (runId: string, startedAt: string, asked: RunAsked): CoverItem => ({ runId, startedAt, ...asked, expiresAt: 0 });
  const covers = [cover("pass", "2026-10-14T12:00:01Z", YOLO), cover("one", "2026-10-15T11:00:00Z", alone(3, JO))];
  assert.equal(retryOf(YOLO, covers, now), "pass");
  assert.equal(retryOf(alone(5), covers, now), "pass");
  assert.equal(retryOf({ kind: "yolo", profile: JO }, covers, now), null, "a site alone covers no YOLO start");
  assert.equal(retryOf(alone(3, JO), covers, now), "one");
  assert.equal(retryOf(alone(4, JO), covers, now), null);
  assert.equal(retryOf(YOLO, covers, new Date(Date.parse("2026-10-14T12:00:01Z") + RETRY_HOURS * 3_600_000)), null, "at 24 hours, over");
  assert.deepEqual(usageAfter({ periodEnd: "p1", runs: 4 }, "p1", "t"), { periodEnd: "p1", runs: 5, lastRunAt: "t" });
  assert.deepEqual(usageAfter({ periodEnd: "p0", runs: 4 }, "p1", "t"), { periodEnd: "p1", runs: 1, lastRunAt: "t" });
  assert.deepEqual([runsIn({ periodEnd: "p1", runs: 4 }, "p1"), runsIn({ periodEnd: "p0", runs: 4 }, "p1"), runsIn(null, "p1"), runsIn({ periodEnd: "p1", runs: 4 }, null)], [4, 0, 0, 0]);
});

type Command = GetCommand | PutCommand | QueryCommand | TransactWriteCommand;

test("in DynamoDB: a run's items are in a partition of their own; a billing is one transaction of its record, its sites and the period's count", async () => {
  const sent: Command[] = [];
  let answer: (command: Command) => unknown = () => ({});
  const client: Sender = {
    async send(command) {
      sent.push(command);
      return answer(command);
    },
  };
  const runs = tableRuns("prequal-checker-test", client);
  assert.equal(await runs.run("u", RUN_1), null);
  assert.deepEqual(sent.at(-1)?.input, { TableName: "prequal-checker-test", Key: { PK: "RUNS#u", SK: `RUN#${RUN_1}` }, ConsistentRead: true });
  answer = () => ({ Items: [{ PK: "RUNS#u", SK: `COVER#2026-10-14T12:00:00Z#${RUN_1}`, runId: RUN_1, startedAt: "2026-10-14T12:00:00Z", kind: "yolo", profile: SAM, expiresAt: 1 }] });
  assert.deepEqual(await runs.covering("u", "2026-10-14T00:00:00Z"), [{ runId: RUN_1, startedAt: "2026-10-14T12:00:00Z", kind: "yolo", profile: SAM, expiresAt: 1 }]);
  assert.deepEqual(sent.at(-1)?.input, { TableName: "prequal-checker-test", KeyConditionExpression: "PK = :pk AND SK BETWEEN :from AND :to", ExpressionAttributeValues: { ":pk": "RUNS#u", ":from": "COVER#2026-10-14T00:00:00Z", ":to": "COVER#~" }, ConsistentRead: true });
  answer = () => ({ Item: { PK: "USER#u", SK: "USAGE", periodEnd: PERIOD_END, runs: 2 } });
  assert.deepEqual(await runs.usage("u"), { periodEnd: PERIOD_END, runs: 2 });
  assert.deepEqual(sent.at(-1)?.input, { TableName: "prequal-checker-test", Key: { PK: "USER#u", SK: "USAGE" }, ConsistentRead: true });

  answer = () => ({});
  const run = { runId: RUN_1, kind: "yolo" as const, startedAt: "2026-10-14T12:00:00Z", state: "pending" as const, expiresAt: 1 };
  assert.equal(await runs.start("u", run), "written");
  assert.deepEqual(sent.at(-1)?.input, { TableName: "prequal-checker-test", Item: { PK: "RUNS#u", SK: `RUN#${RUN_1}`, ...run }, ConditionExpression: "attribute_not_exists(PK)" });
  answer = () => {
    throw Object.assign(new Error("failed"), { name: "ConditionalCheckFailedException" });
  };
  assert.equal(await runs.start("u", run), "conflict");

  answer = () => ({});
  const cover: CoverItem = { runId: RUN_1, startedAt: "2026-10-14T12:00:00Z", kind: "yolo", profile: SAM, expiresAt: 2 };
  assert.equal(await runs.bill("u", { runId: RUN_1, at: "2026-10-14T12:00:01Z", cover, seen: { periodEnd: PERIOD_END, runs: 2 }, usage: { periodEnd: PERIOD_END, runs: 3, lastRunAt: "2026-10-14T12:00:01Z" } }), "written");
  assert.deepEqual((sent.at(-1) as TransactWriteCommand).input.TransactItems, [
    {
      Update: {
        TableName: "prequal-checker-test",
        Key: { PK: "RUNS#u", SK: `RUN#${RUN_1}` },
        UpdateExpression: "SET #state = :billed, billedAt = :at",
        ConditionExpression: "#state = :pending",
        ExpressionAttributeNames: { "#state": "state" },
        ExpressionAttributeValues: { ":billed": "billed", ":pending": "pending", ":at": "2026-10-14T12:00:01Z" },
      },
    },
    { Put: { TableName: "prequal-checker-test", Item: { PK: "RUNS#u", SK: `COVER#2026-10-14T12:00:00Z#${RUN_1}`, ...cover }, ConditionExpression: "attribute_not_exists(PK)" } },
    {
      Put: {
        TableName: "prequal-checker-test",
        Item: { PK: "USER#u", SK: "USAGE", periodEnd: PERIOD_END, runs: 3, lastRunAt: "2026-10-14T12:00:01Z" },
        ConditionExpression: "#end = :end AND #runs = :runs",
        ExpressionAttributeNames: { "#end": "periodEnd", "#runs": "runs" },
        ExpressionAttributeValues: { ":end": PERIOD_END, ":runs": 2 },
      },
    },
  ]);
  await runs.bill("u", { runId: RUN_1, at: "t", cover, seen: null, usage: { periodEnd: PERIOD_END, runs: 1 } });
  assert.deepEqual(((sent.at(-1) as TransactWriteCommand).input.TransactItems?.[2]?.Put as { ConditionExpression?: string }).ConditionExpression, "attribute_not_exists(PK)");
  answer = () => {
    throw new TransactionCanceledException({ message: "cancelled", $metadata: {}, CancellationReasons: [{ Code: "None" }, { Code: "None" }, { Code: "ConditionalCheckFailed" }] });
  };
  assert.equal(await runs.bill("u", { runId: RUN_1, at: "t", cover, seen: null, usage: { periodEnd: PERIOD_END, runs: 1 } }), "conflict");
});
