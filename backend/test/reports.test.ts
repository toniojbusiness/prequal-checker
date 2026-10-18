import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import type { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import type { DeleteCommand, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import assert from "node:assert/strict";
import { test } from "node:test";
import { getHandler } from "../src/handlers/adminReportsGet.ts";
import { listHandler } from "../src/handlers/adminReportsList.ts";
import { createHandler } from "../src/handlers/reportsCreate.ts";
import { logger } from "../src/lib/log.ts";
import type { People } from "../src/lib/people.ts";
import { type Limit, type LimitKind, nextDayAt, REPORT_BYTES, REPORT_LIMITS, reportOf, type ReportItem, type Reports, reportsFromEnvironment, storedReports, type StoredReport } from "../src/lib/reports.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { event, signedIn } from "./events.ts";
import { reservedIn } from "./reservedWords.ts";

// Problem reports (docs/api-contract.md, POST /reports, POST /reports/signed-out and the
// /admin/reports routes): from any screen, signed in or not, a few a day; only the owner lists
// them and reads one whole.

const OWNER = "0a000000-0000-4000-8000-00000000000a";
const A = "0c000000-0000-4000-8000-00000000000c";
const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const OTHER_INSTALLATION = "1b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const KEY = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const lines: Record<string, unknown>[] = [];
const quiet = logger({ info: (line) => void lines.push(line), warn: (line) => void lines.push(line), error: (line) => void lines.push(line) });

const APP = { version: "1.2.9", environment: "prod", build: "customer", platform: "darwin", arch: "arm64", os: "macOS 15.6" };
const REPORT = { note: "The update screen won't go away", app: APP, logs: [{ name: "errors.log", text: "2026-10-17T21:45:46.412Z UNCAUGHT EXCEPTION TypeError: Invalid URL\n", truncated: false }] };

/** The reports in memory, each write checking the limits as storedReports' transaction does. */
function memoryReports() {
  const counts = new Map<string, number>();
  const items = new Map<string, ReportItem>();
  const objects = new Map<string, string>();
  let failStore = false;
  const reports: Reports = {
    async record(item, limits: Limit[], at) {
      const day = at.toISOString().slice(0, 10);
      const reached = limits.find(({ kind, id }) => (counts.get(`${kind}#${id}#${day}`) ?? 0) >= REPORT_LIMITS[kind]);
      if (reached) return { limit: reached.kind };
      for (const { kind, id } of limits) counts.set(`${kind}#${id}#${day}`, (counts.get(`${kind}#${id}#${day}`) ?? 0) + 1);
      items.set(item.reportId, structuredClone(item));
      return "written";
    },
    async store(report, text) {
      if (failStore) throw new Error("S3 is down");
      objects.set(report.reportId, text);
    },
    async unrecord({ reportId }) {
      items.delete(reportId);
    },
    async list(limit) {
      return structuredClone([...items.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit));
    },
    async read(reportId) {
      const text = objects.get(reportId);
      return text ? (JSON.parse(text) as StoredReport) : null;
    },
  };
  return { reports, items, objects, failStore: () => void (failStore = true) };
}

async function setUp() {
  const memory = memoryAccounts();
  for (const userId of [OWNER, A]) {
    await memory.accounts.acceptTerms(userId, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
    memory.put(`USER#${userId}`, `DEVICE#${INSTALLATION}`, { installationId: INSTALLATION, status: "ACTIVE", cognitoDeviceKey: KEY });
    memory.put(`USER#${userId}`, "LEASE", { installationId: INSTALLATION, sessionId: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a", acquiredAt: "2026-10-14T00:00:00Z", renewedAt: "2026-10-14T00:00:00Z", leaseUntil: "2100-01-01T00:00:00Z", expiresAt: 0 });
  }
  memory.put(`USER#${A}`, "SUBSCRIPTION", { status: "ACTIVE", plan: "pro" });
  const stored = memoryReports();
  let clock = new Date("2026-10-17T12:00:00Z");
  const people: People = {
    async list() {
      return [
        { userId: OWNER, email: "owner@example.com", createdAt: "2026-10-01T00:00:00Z", signedIn: true },
        { userId: A, email: "a@example.com", createdAt: "2026-10-02T00:00:00Z", signedIn: true },
      ];
    },
    async owners() {
      return new Set([OWNER]);
    },
  };
  const options = { now: () => clock, reports: () => stored.reports, people: () => people, log: quiet };
  const create = createHandler({ ...options, environment: "prod" });
  const list = listHandler(() => memory.accounts, options);
  const get = getHandler(() => memory.accounts, options);
  const claims = (userId: string, owner = false) => ({ sub: userId, token_use: "access", username: userId, device_key: KEY, ...(owner ? { "cognito:groups": "[owners]" } : {}) });
  const as = (userId: string, owner = false, installation = INSTALLATION) => {
    const headers = { "x-installation-id": installation };
    return {
      report: (payload: unknown) => create(signedIn("POST /reports", claims(userId, owner), { headers, body: typeof payload === "string" ? payload : JSON.stringify(payload) })),
      list: () => list(signedIn("GET /admin/reports", claims(userId, owner), { headers })),
      get: (reportId: string) => get({ ...signedIn("GET /admin/reports/{reportId}", claims(userId, owner), { headers }), pathParameters: { reportId } }),
    };
  };
  // The open route: API Gateway's authorizer never ran, so there are no claims.
  const signedOut = (payload: unknown, sourceIp = "192.0.2.1") => {
    const base = event("POST /reports/signed-out");
    return create({ ...base, body: JSON.stringify(payload), requestContext: { ...base.requestContext, http: { ...base.requestContext.http, sourceIp } } } as unknown as Parameters<typeof create>[0]);
  };
  return { memory, stored, as, owner: as(OWNER, true), signedOut, advance: (ms: number) => void (clock = new Date(clock.getTime() + ms)) };
}

test("a report is an optional note, the app and up to 8 named logs: anything else is refused", () => {
  assert.deepEqual(reportOf({ ...REPORT, note: "  It\u0000 stopped \n " }), { note: "It stopped", app: APP, logs: REPORT.logs, installationId: null });
  // Only the version and platform are needed; the installation's id is any case of a random UUID.
  assert.deepEqual(reportOf({ app: { version: "1.3.0-beta.1", platform: "win32" }, installationId: INSTALLATION.toUpperCase() }), {
    note: null,
    app: { version: "1.3.0-beta.1", platform: "win32", environment: null, build: null, arch: null, os: null },
    logs: [],
    installationId: INSTALLATION,
  });
  // A log keeps its newlines and tabs, not other control characters.
  assert.equal(reportOf({ app: APP, logs: [{ name: "install.log", text: "a\tb\r\nc\u0007d" }] })?.logs[0]?.text, "a\tb\r\ncd");
  for (const bad of [
    undefined,
    {},
    { app: { ...APP, version: "latest" } },
    { app: { ...APP, platform: "android" } },
    { app: { ...APP, environment: "beta" } },
    { app: { ...APP, build: "pirate" } },
    { app: { ...APP, os: "x".repeat(81) } },
    { app: { ...APP, arch: "arm\n64" } },
    { app: APP, note: "n".repeat(2001) },
    { app: APP, note: 3 },
    { app: APP, logs: "errors.log" },
    { app: APP, logs: [{ name: "../../etc/passwd", text: "" }] },
    { app: APP, logs: [{ name: "errors.txt", text: "" }] },
    { app: APP, logs: [{ name: "errors.log", text: 3 }] },
    { app: APP, logs: [{ name: "errors.log", text: "", truncated: "yes" }] },
    { app: APP, logs: [{ name: "errors.log", text: "" }, { name: "errors.log", text: "" }] },
    { app: APP, logs: Array.from({ length: 9 }, (_, i) => ({ name: `log${i}.log`, text: "" })) },
    { app: APP, installationId: "not-an-id" },
  ]) {
    assert.equal(reportOf(bad as Record<string, unknown> | undefined), null, JSON.stringify(bad));
  }
});

test("signed in, a report is kept whole in the bucket and indexed for the owner, from any account state, and never logged", async () => {
  const t = await setUp();
  lines.length = 0;
  // An account that hasn't accepted the terms, or whose trial ended, still reports: no account checks.
  t.memory.put(`USER#${A}`, "ACCOUNT", { termsVersion: "old" });
  const sent = await t.as(A).report(REPORT);
  assert.equal(sent.statusCode, 201);
  const { report } = body(sent);
  assert.equal(report.at, "2026-10-17T12:00:00Z");
  assert.match(report.reportId, /^[0-9a-f-]{36}$/);
  const kept = JSON.parse(t.stored.objects.get(report.reportId)!);
  assert.deepEqual(kept, { reportId: report.reportId, at: "2026-10-17T12:00:00Z", received: "prod", userId: A, note: REPORT.note, app: APP, logs: REPORT.logs, installationId: INSTALLATION });
  assert.deepEqual(t.stored.items.get(report.reportId), {
    reportId: report.reportId,
    at: "2026-10-17T12:00:00Z",
    userId: A,
    installationId: INSTALLATION,
    version: "1.2.9",
    environment: "prod",
    platform: "darwin",
    os: "macOS 15.6",
    note: REPORT.note,
    bytes: Buffer.byteLength(t.stored.objects.get(report.reportId)!),
    logs: ["errors.log"],
  });
  // The log line says that one came, never what it says.
  assert.ok(!JSON.stringify(lines).includes("update screen") && !JSON.stringify(lines).includes("Invalid URL"));
  // An ID token isn't an access token.
  const idToken = await createHandler({ reports: () => t.stored.reports, log: quiet })(signedIn("POST /reports", { sub: A, token_use: "id" }, { body: JSON.stringify(REPORT) }));
  assert.deepEqual([idToken.statusCode, body(idToken).error], [401, "access_token_required"]);
});

test("signed in, an account and an installation each report 5 a day (UTC), then 429 reports_limit until the next day", async () => {
  const t = await setUp();
  for (let i = 0; i < 5; i++) assert.equal((await t.as(A).report(REPORT)).statusCode, 201);
  const refused = await t.as(A).report(REPORT);
  assert.equal(refused.statusCode, 429);
  assert.deepEqual(body(refused), { error: "reports_limit", limit: "account", perDay: 5, nextReportAt: "2026-10-18T00:00:00Z", message: "That's the most problem reports for today: try again tomorrow" });
  // Another account on the same installation: the installation's day is used too.
  assert.equal(body(await t.as(OWNER, true).report(REPORT)).limit, "installation");
  assert.equal((await t.as(OWNER, true, OTHER_INSTALLATION).report(REPORT)).statusCode, 201);
  t.advance(12 * 3_600_000);
  assert.equal((await t.as(A).report(REPORT)).statusCode, 201);
  assert.equal(nextDayAt(new Date("2026-12-31T23:59:59Z")), "2027-01-01T00:00:00Z");
});

test("signed out, a report names its installation, and counts against it, its network and everyone signed out", async () => {
  const t = await setUp();
  const asked = { ...REPORT, installationId: INSTALLATION };
  assert.deepEqual([(await t.signedOut(REPORT)).statusCode, body(await t.signedOut(REPORT)).error], [400, "bad_request"]);
  const sent = await t.signedOut(asked);
  assert.equal(sent.statusCode, 201);
  const kept = JSON.parse(t.stored.objects.get(body(sent).report.reportId)!);
  assert.deepEqual([kept.userId, kept.installationId], [null, INSTALLATION]);
  for (let i = 0; i < 4; i++) assert.equal((await t.signedOut(asked)).statusCode, 201);
  assert.equal(body(await t.signedOut(asked)).limit, "installation");
  // Other installations on the same network: 10 a day from it.
  const another = (n: number) => ({ ...REPORT, installationId: `${String(n).padStart(8, "0")}-3c1d-4e2f-9a8b-7c6d5e4f3a2b` });
  for (let n = 0; n < 5; n++) assert.equal((await t.signedOut(another(n))).statusCode, 201);
  assert.equal(body(await t.signedOut(another(5))).limit, "network");
  // From everywhere: REPORT_LIMITS["signed-out"] a day in all.
  for (let n = 6; n < 96; n++) assert.equal((await t.signedOut(another(n), `198.51.${n}.1`)).statusCode, 201, String(n));
  assert.equal(body(await t.signedOut(another(100), "203.0.113.1")).limit, "signed-out");
  // A signed-in report isn't counted with them.
  assert.equal((await t.as(A, false, OTHER_INSTALLATION).report(REPORT)).statusCode, 201);
});

test("a report past 256 KB is refused 413 report_too_large; one that couldn't be stored isn't listed", async () => {
  const t = await setUp();
  const big = { ...REPORT, logs: [{ name: "errors.log", text: "x".repeat(REPORT_BYTES) }] };
  const refused = await t.as(A).report(big);
  assert.deepEqual([refused.statusCode, body(refused).error, body(refused).maxBytes], [413, "report_too_large", REPORT_BYTES]);
  assert.equal((await t.as(A).report("not json")).statusCode, 400);
  t.stored.failStore();
  assert.equal((await t.as(A).report(REPORT)).statusCode, 500);
  assert.equal(t.stored.items.size, 0);
});

test("only the owner lists the reports (403 owner_required otherwise), newest first with their emails, and reads one whole", async () => {
  const t = await setUp();
  const first = body(await t.as(A).report(REPORT)).report.reportId;
  t.advance(60_000);
  const second = body(await t.signedOut({ app: { version: "1.2.8", platform: "win32" }, installationId: OTHER_INSTALLATION })).report.reportId;
  for (const response of [await t.as(A).list(), await t.as(A).get(first)]) assert.deepEqual([response.statusCode, body(response).error], [403, "owner_required"]);
  const listed = await t.owner.list();
  assert.equal(listed.statusCode, 200);
  assert.deepEqual(
    body(listed).reports.map((r: Record<string, unknown>) => [r.reportId, r.email, r.version, r.platform, r.note, r.logs]),
    [
      [second, null, "1.2.8", "win32", null, []],
      [first, "a@example.com", "1.2.9", "darwin", REPORT.note, ["errors.log"]],
    ],
  );
  const whole = await t.owner.get(first.toUpperCase());
  assert.equal(whole.statusCode, 200);
  assert.deepEqual(body(whole).report.logs, REPORT.logs);
  for (const missing of ["0f000000-0000-4000-8000-00000000000f", "../reports/x", ""]) assert.deepEqual([(await t.owner.get(missing)).statusCode, body(await t.owner.get(missing)).error], [404, "report_not_found"]);
});

type Command = QueryCommand | TransactWriteCommand | DeleteCommand;
type BucketCommand = PutObjectCommand | GetObjectCommand;

/** A table and a bucket that answer each command with `answer`'s value, keeping what they were sent. */
function stored(answer: (command: Command | BucketCommand) => unknown = () => ({})) {
  const sent: Array<Command | BucketCommand> = [];
  const send = async (command: Command | BucketCommand) => (sent.push(command), answer(command));
  return { sent, reports: storedReports("prequal-checker-test", "reports-bucket", { send }, { send }) };
}

const ITEM: ReportItem = { reportId: "r1", at: "2026-10-17T12:00:00Z", userId: "u", installationId: null, version: "1.2.9", environment: "prod", platform: "darwin", os: null, note: null, bytes: 10, logs: [] };

test("a report is one transaction: a counter a limit for its UTC day, each under its most, and its index item put once", async () => {
  const { sent, reports } = stored();
  const limits: Limit[] = [{ kind: "account", id: "u" }, { kind: "installation", id: INSTALLATION }];
  assert.equal(await reports.record(ITEM, limits, new Date("2026-10-17T12:00:00Z")), "written");
  const items = (sent[0]!.input as TransactWriteCommand["input"]).TransactItems!;
  assert.deepEqual(items[0], {
    Update: {
      TableName: "prequal-checker-test",
      Key: { PK: "REPORTLIMIT#account#u", SK: "DAY#2026-10-17" },
      UpdateExpression: "SET expiresAt = :gone ADD #count :one",
      ConditionExpression: "attribute_not_exists(#count) OR #count < :most",
      ExpressionAttributeNames: { "#count": "count" },
      // The day's end and a day more.
      ExpressionAttributeValues: { ":gone": Date.parse("2026-10-19T00:00:00Z") / 1000, ":one": 1, ":most": 5 },
    },
  });
  assert.deepEqual(items[1]?.Update?.Key, { PK: `REPORTLIMIT#installation#${INSTALLATION}`, SK: "DAY#2026-10-17" });
  assert.deepEqual(items[2], { Put: { TableName: "prequal-checker-test", Item: { PK: "REPORTS", SK: "REPORT#2026-10-17T12:00:00Z#r1", ...ITEM, expiresAt: Date.parse("2027-01-15T12:00:00Z") / 1000 }, ConditionExpression: "attribute_not_exists(PK)" } });
  for (const item of items) assert.deepEqual(reservedIn(`${item.Update?.UpdateExpression ?? ""} ${item.Update?.ConditionExpression ?? item.Put?.ConditionExpression ?? ""}`), []);
  // The limit whose condition failed is the one answered; anything else throws.
  const refused = (at: number) => stored(() => {
    throw new TransactionCanceledException({ message: "cancelled", $metadata: {}, CancellationReasons: [0, 1, 2].map((i) => ({ Code: i === at ? "ConditionalCheckFailed" : "None" })) });
  });
  assert.deepEqual(await refused(1).reports.record(ITEM, limits, new Date()), { limit: "installation" as LimitKind });
  await assert.rejects(refused(2).reports.record(ITEM, limits, new Date()), TransactionCanceledException);
  await assert.rejects(stored(() => Promise.reject(new Error("throttled"))).reports.record(ITEM, limits, new Date()), /throttled/);
});

test("the list is the newest items of the reports' partition, a page at a time; a report whole is its object in the bucket", async () => {
  const pages = [
    { Items: [{ PK: "REPORTS", SK: "REPORT#b#r2", ...ITEM, reportId: "r2", expiresAt: 1 }], LastEvaluatedKey: { PK: "REPORTS", SK: "REPORT#b#r2" } },
    { Items: [{ PK: "REPORTS", SK: "REPORT#a#r1", ...ITEM, expiresAt: 1 }] },
  ];
  const { sent, reports } = stored((command) => ("KeyConditionExpression" in command.input ? pages.shift() : { Body: { transformToString: async () => JSON.stringify({ reportId: "r1" }) } }));
  assert.deepEqual((await reports.list(200)).map((item) => item.reportId), ["r2", "r1"]);
  assert.deepEqual(sent[1]?.input, { TableName: "prequal-checker-test", KeyConditionExpression: "PK = :pk AND begins_with(SK, :report)", ExpressionAttributeValues: { ":pk": "REPORTS", ":report": "REPORT#" }, ScanIndexForward: false, Limit: 199, ExclusiveStartKey: { PK: "REPORTS", SK: "REPORT#b#r2" } });
  assert.deepEqual(await reports.read("r1"), { reportId: "r1" });
  assert.deepEqual(sent[2]?.input, { Bucket: "reports-bucket", Key: "reports/r1.json" });
  await reports.store({ reportId: "r1" } as StoredReport, "{}");
  assert.deepEqual(sent[3]?.input, { Bucket: "reports-bucket", Key: "reports/r1.json", Body: "{}", ContentType: "application/json; charset=utf-8" });
  await reports.unrecord(ITEM);
  assert.deepEqual(sent[4]?.input, { TableName: "prequal-checker-test", Key: { PK: "REPORTS", SK: "REPORT#2026-10-17T12:00:00Z#r1" } });
  const none = stored(() => Promise.reject(Object.assign(new Error("no"), { name: "NoSuchKey" })));
  assert.equal(await none.reports.read("r1"), null);
});

test("the owner's list, given the table alone as its function is, lists the index; storing or reading a report whole needs the bucket", async () => {
  const page = { Items: [{ PK: "REPORTS", SK: "REPORT#a#r1", ...ITEM, expiresAt: 1 }] };
  const send = async () => page;
  const listing = storedReports("prequal-checker-test", null, { send }, { send });
  assert.deepEqual((await listing.list(200)).map((item) => item.reportId), ["r1"]);
  await assert.rejects(listing.store({ reportId: "r1" } as StoredReport, "{}"), /REPORTS_BUCKET isn't set/);
  await assert.rejects(listing.read("r1"), /REPORTS_BUCKET isn't set/);
  // As the infrastructure makes the list's function: TABLE_NAME and no REPORTS_BUCKET.
  assert.doesNotThrow(() => reportsFromEnvironment({ TABLE_NAME: "prequal-checker-test" }));
});
