import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import type { QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import assert from "node:assert/strict";
import { test } from "node:test";
import { logger } from "../src/lib/log.ts";
import { outcomesHandler, siteProblemsHandler } from "../src/lib/siteOutcomeRoutes.ts";
import {
  additionsOf,
  additionUpdate,
  cleanReason,
  OUTCOME_DAYS,
  type OutcomeAddition,
  type OutcomeDay,
  outcomeDayOf,
  OUTCOMES_PER_DAY,
  OUTCOMES_PER_REQUEST,
  outcomesOf,
  REASON_LENGTH,
  SAMPLE_SLOTS,
  sampleSlot,
  type SiteOutcomes,
  siteProblemsOf,
  tableSiteOutcomes,
} from "../src/lib/siteOutcomes.ts";
import { CURRENT_TERMS, SITE_OUTCOMES_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { signedIn } from "./events.ts";
import { reservedIn } from "./reservedWords.ts";

// Site outcomes (docs/api-contract.md, POST /site-outcomes and GET /admin/runs?view=sites): a
// customer's app says how its runs' sites ended, which are added into each site's counts for the
// day with nothing of the account, profile or run; the owner's panel ranks the sites failing most
// and those going worse than usual. Nothing personal is ever kept.

const OWNER = "0a000000-0000-4000-8000-00000000000a";
const CUSTOMER = "0c000000-0000-4000-8000-00000000000c";
const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const KEY = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
const CATALOG = "20261027T120000Z-3fa9c2b41d07";
const NOW = new Date("2026-10-28T15:30:00Z");
const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });
const app = { version: "1.3.7", platform: "darwin" };

test("a reason is kept as one short line with no quoted text, email, link's path or query, or run of digits", () => {
  assert.equal(cleanReason('Couldn\'t find the "Continue as sam@example.com" button'), 'Couldn\'t find the "…" button');
  assert.equal(cleanReason("Timed out at https://shop.example.com/account/create?email=sam%40example.com&code=482913#step2"), "Timed out at https://shop.example.com");
  assert.equal(cleanReason("The code 482913 was refused for zip 94107"), "The code <number> was refused for zip <number>");
  assert.equal(cleanReason("Mail to jordan.lee+promo@example.co.uk bounced"), "Mail to <email> bounced");
  assert.equal(cleanReason("Line one\n\tline\u0000two   and three"), "Line one line two and three");
  // A site's own words in curly quotes, and a typographer's apostrophe left as it is.
  assert.equal(cleanReason("The site says “Welcome back, Jordan” and the site’s button moved"), "The site says “…” and the site’s button moved");
  const long = cleanReason("x".repeat(500));
  assert.equal(long.length, REASON_LENGTH);
  assert.ok(long.endsWith("…"));
});

test("a request names the app, whether it is a test run's, and 1 to 50 outcomes of a site's id, its catalog, its kind and, for one that made no account, its category and reason", () => {
  const asked = outcomesOf({ app, test: false, outcomes: [{ siteId: "acme-signup", catalog: CATALOG, kind: "failed", category: "page-changed", reason: 'Couldn\'t find the "Join" button' }, { siteId: "acme-signup", catalog: null, kind: "made" }] });
  assert.deepEqual(asked, {
    app,
    test: false,
    outcomes: [
      { siteId: "acme-signup", catalog: CATALOG, kind: "failed", category: "page-changed", reason: 'Couldn\'t find the "…" button' },
      { siteId: "acme-signup", catalog: null, kind: "made", category: null, reason: null },
    ],
  });
  const one = { siteId: "acme-signup", catalog: CATALOG, kind: "made" };
  for (const bad of [
    undefined,
    {},
    { app: { version: "one", platform: "darwin" }, outcomes: [one] },
    { app: { version: "1.3.7", platform: "beos" }, outcomes: [one] },
    { app, test: "yes", outcomes: [one] },
    { app, outcomes: [] },
    { app, outcomes: Array.from({ length: OUTCOMES_PER_REQUEST + 1 }, () => one) },
    { app, outcomes: [{ ...one, siteId: "Acme Signup" }] },
    { app, outcomes: [{ ...one, siteId: "../acme" }] },
    { app, outcomes: [{ ...one, catalog: "latest" }] },
    { app, outcomes: [{ ...one, kind: "won" }] },
    // A made account has no category; a problem always has one of the list's.
    { app, outcomes: [{ ...one, category: "error" }] },
    { app, outcomes: [{ ...one, kind: "failed" }] },
    { app, outcomes: [{ ...one, kind: "failed", category: "gremlins" }] },
    { app, outcomes: [{ ...one, kind: "failed", category: "error", reason: 42 }] },
    { app, outcomes: [{ ...one, kind: "failed", category: "error", reason: "x".repeat(REASON_LENGTH * 2 + 1) }] },
  ]) assert.equal(outcomesOf(bad as Record<string, unknown> | undefined), null, JSON.stringify(bad)?.slice(0, 80));
  // A made account's reason, if the app sent one, isn't kept.
  assert.equal(outcomesOf({ app, outcomes: [{ ...one, reason: "Account made for Jordan" }] })?.outcomes[0]?.reason, null);
});

test("a request's outcomes are added a site at a time: its counts, its categories, and its samples a slot each, the same reason always in the same slot", () => {
  const asked = outcomesOf({
    app,
    outcomes: [
      { siteId: "acme-signup", catalog: CATALOG, kind: "failed", category: "page-changed", reason: "Couldn't find the email box" },
      { siteId: "acme-signup", catalog: CATALOG, kind: "failed", category: "page-changed", reason: "Couldn't find the email box" },
      { siteId: "acme-signup", catalog: CATALOG, kind: "made" },
      { siteId: "zen-signup", catalog: CATALOG, kind: "skipped", category: "bot-check", reason: "bot check" },
      { siteId: "zen-signup", catalog: CATALOG, kind: "needs-you", category: "code", reason: "Enter the code the site emailed" },
    ],
  })!;
  const [acme, zen] = additionsOf(asked, "2026-10-28T15:30:00Z");
  assert.deepEqual([acme?.siteId, acme?.counts, acme?.categories, acme?.samples.size], ["acme-signup", { made: 1, exists: 0, ready: 0, skipped: 0, failed: 2, needsYou: 0 }, { "page-changed": 2 }, 1]);
  assert.deepEqual([zen?.siteId, zen?.counts, zen?.categories], ["zen-signup", { made: 0, exists: 0, ready: 0, skipped: 1, failed: 0, needsYou: 1 }, { "bot-check": 1, code: 1 }]);
  assert.equal(sampleSlot("page-changed", "Couldn't find the email box"), sampleSlot("page-changed", "Couldn't find the email box"));
  for (let i = 0; i < 50; i++) assert.ok(sampleSlot("error", `reason ${i}`) < SAMPLE_SLOTS);
});

test("a site's day is one update: counts and categories added, its samples set in their slots, its keys the day's and the site's, and every name aliased", () => {
  const asked = outcomesOf({ app, outcomes: [{ siteId: "acme-signup", catalog: CATALOG, kind: "failed", category: "timeout", reason: "Stopped at the 540 s time limit" }, { siteId: "acme-signup", catalog: CATALOG, kind: "account-exists" }] })!;
  const [addition] = additionsOf(asked, "2026-10-28T15:30:00Z");
  const update = additionUpdate("t", false, "2026-10-28", addition!, "2026-10-28T15:30:00Z");
  assert.deepEqual(update.Key, { PK: "SITEOUTCOMES", SK: "DAY#2026-10-28#SITE#acme-signup" });
  assert.deepEqual(additionUpdate("t", true, "2026-10-28", addition!, "2026-10-28T15:30:00Z").Key, { PK: "SITEOUTCOMES#TEST", SK: "DAY#2026-10-28#SITE#acme-signup" });
  assert.deepEqual(reservedIn(update.UpdateExpression!), []);
  const names = update.ExpressionAttributeNames!;
  const values = update.ExpressionAttributeValues!;
  const addedTo = (name: string) => values[`:${Object.entries(names).find(([, n]) => n === name)![0].slice(1)}`];
  assert.deepEqual([addedTo("failed"), addedTo("exists"), addedTo("category_timeout")], [1, 1, 1]);
  assert.equal(Object.values(names).includes("made"), false, "a count not added isn't named");
  // Kept OUTCOME_DAYS after its day ends.
  assert.equal(values[":gone"], Date.parse("2026-10-29T00:00:00Z") / 1000 + OUTCOME_DAYS * 86_400);
  const sample = Object.entries(values).find(([key]) => /^:s\d$/.test(key))![1];
  assert.deepEqual(sample, { at: "2026-10-28T15:30:00Z", kind: "failed", category: "timeout", reason: "Stopped at the 540 s time limit", appVersion: "1.3.7", platform: "darwin", catalog: CATALOG });
  // Read back as the panel reads it.
  const item: Record<string, unknown> = { siteId: "acme-signup", day: "2026-10-28", lastAt: "2026-10-28T15:30:00Z" };
  for (const [alias, name] of Object.entries(names)) item[name] = values[`:${alias.slice(1)}`] ?? item[name];
  item.siteId = "acme-signup";
  item.day = "2026-10-28";
  const day = outcomeDayOf(item);
  assert.deepEqual([day?.failed, day?.exists, day?.made, day?.categories, day?.samples.length, day?.lastCatalog], [1, 1, 0, { timeout: 1 }, 1, CATALOG]);
});

/** A stand-in for DynamoDB's document client: the calls it was sent, an account's day of outcomes, and the days the queries read. */
function fakeTable(options: { limitFull?: boolean; items?: Record<string, unknown>[] } = {}) {
  const sent: Array<QueryCommand | UpdateCommand> = [];
  return {
    sent,
    client: {
      async send(command: QueryCommand | UpdateCommand) {
        sent.push(command);
        if ("UpdateExpression" in command.input && String(command.input.Key?.PK).startsWith("SITEOUTCOMELIMIT#") && options.limitFull) {
          throw new ConditionalCheckFailedException({ message: "The conditional request failed", $metadata: {} });
        }
        return "KeyConditionExpression" in command.input ? { Items: options.items ?? [] } : {};
      },
    },
  };
}

test("the table counts a request against the account's day, then adds each site's day; an account's full day adds nothing", async () => {
  const asked = outcomesOf({ app, outcomes: [{ siteId: "acme-signup", catalog: CATALOG, kind: "made" }, { siteId: "zen-signup", catalog: CATALOG, kind: "failed", category: "network", reason: "net::ERR_NAME_NOT_RESOLVED" }] })!;
  const additions = additionsOf(asked, "2026-10-28T15:30:00Z");
  const table = fakeTable();
  assert.equal(await tableSiteOutcomes("t", table.client).record(CUSTOMER, false, additions, 2, NOW), "written");
  const [limit, ...days] = table.sent.map((command) => command.input as UpdateCommand["input"]);
  assert.deepEqual(limit?.Key, { PK: `SITEOUTCOMELIMIT#${CUSTOMER}`, SK: "DAY#2026-10-28" });
  assert.deepEqual([limit?.ExpressionAttributeValues?.[":count"], limit?.ExpressionAttributeValues?.[":room"]], [2, OUTCOMES_PER_DAY - 2]);
  assert.deepEqual(reservedIn(`${limit?.UpdateExpression} ${limit?.ConditionExpression}`), []);
  assert.deepEqual(days.map((day) => day.Key?.SK).sort(), ["DAY#2026-10-28#SITE#acme-signup", "DAY#2026-10-28#SITE#zen-signup"]);
  // No item names the account, but its day's counter.
  for (const day of days) assert.ok(!JSON.stringify(day).includes(CUSTOMER));

  const full = fakeTable({ limitFull: true });
  assert.equal(await tableSiteOutcomes("t", full.client).record(CUSTOMER, false, additions, 2, NOW), "limit");
  assert.equal(full.sent.length, 1);
});

test("the table reads a partition's days from the first asked for, every page", async () => {
  const table = fakeTable({ items: [{ PK: "SITEOUTCOMES#TEST", SK: "DAY#2026-10-28#SITE#acme-signup", siteId: "acme-signup", day: "2026-10-28", failed: 2, lastAt: "2026-10-28T15:00:00Z" }, { PK: "x", SK: "y" }] });
  const days = await tableSiteOutcomes("t", table.client).days(true, "2026-09-29");
  assert.deepEqual(days.map((day) => [day.siteId, day.failed]), [["acme-signup", 2]]);
  assert.deepEqual((table.sent[0]!.input as QueryCommand["input"]).ExpressionAttributeValues, { ":pk": "SITEOUTCOMES#TEST", ":from": "DAY#2026-09-29" });
});

/** The outcomes in memory: every account's day and each site's days, as the table would add them. */
function memoryOutcomes() {
  const limits = new Map<string, number>();
  const days = new Map<string, OutcomeDay & { test: boolean }>();
  const store: SiteOutcomes = {
    async record(userId, test, additions: OutcomeAddition[], count, at) {
      const key = `${userId}#${at.toISOString().slice(0, 10)}`;
      if ((limits.get(key) ?? 0) + count > OUTCOMES_PER_DAY) return "limit";
      limits.set(key, (limits.get(key) ?? 0) + count);
      const stamp = at.toISOString().replace(/\.\d{3}Z$/, "Z");
      for (const addition of additions) {
        const day = at.toISOString().slice(0, 10);
        const id = `${test}#${day}#${addition.siteId}`;
        const held = days.get(id) ?? { test, siteId: addition.siteId, day, made: 0, exists: 0, ready: 0, skipped: 0, failed: 0, needsYou: 0, categories: {}, samples: [], lastAt: stamp, lastCatalog: null };
        for (const name of ["made", "exists", "skipped", "failed", "needsYou"] as const) held[name] += addition.counts[name];
        for (const [category, n] of Object.entries(addition.categories)) held.categories[category as keyof typeof held.categories] = (held.categories[category as keyof typeof held.categories] ?? 0) + n;
        held.samples.push(...addition.samples.values());
        held.lastAt = stamp;
        held.lastCatalog = addition.lastCatalog ?? held.lastCatalog;
        days.set(id, held);
      }
      return "written";
    },
    async days(test, from) {
      return [...days.values()].filter((day) => day.test === test && day.day >= from).map(({ test: _, ...day }) => structuredClone(day));
    },
  };
  return { store, days, limits };
}

async function setUp() {
  const memory = memoryAccounts();
  for (const userId of [OWNER, CUSTOMER]) {
    await memory.accounts.acceptTerms(userId, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
    memory.put(`USER#${userId}`, `DEVICE#${INSTALLATION}`, { installationId: INSTALLATION, status: "ACTIVE", cognitoDeviceKey: KEY });
    memory.put(`USER#${userId}`, "LEASE", { installationId: INSTALLATION, sessionId: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a", acquiredAt: "2026-10-14T00:00:00Z", renewedAt: "2026-10-14T00:00:00Z", leaseUntil: "2100-01-01T00:00:00Z", expiresAt: 0 });
  }
  memory.put(`USER#${CUSTOMER}`, "SUBSCRIPTION", { status: "ACTIVE", plan: "pro" });
  const outcomes = memoryOutcomes();
  const lines: unknown[] = [];
  const log = logger({ info: (line) => void lines.push(line), warn: (line) => void lines.push(line), error: (line) => void lines.push(line) });
  const options = { now: () => NOW, accounts: () => memory.accounts, outcomes: () => outcomes.store, log };
  const send = outcomesHandler(options);
  const problems = siteProblemsHandler(() => memory.accounts, options);
  const claims = (userId: string, owner = false) => ({ sub: userId, token_use: "access", username: userId, device_key: KEY, ...(owner ? { "cognito:groups": "[owners]" } : {}) });
  const headers = { "x-installation-id": INSTALLATION, "x-app-version": "1.3.7" };
  return {
    memory,
    outcomes,
    lines,
    send: (payload: unknown, userId = CUSTOMER) => send(signedIn("POST /site-outcomes", claims(userId), { body: typeof payload === "string" ? payload : JSON.stringify(payload), headers })),
    unsigned: (payload: unknown) => send(signedIn("POST /site-outcomes", {}, { body: JSON.stringify(payload), headers })),
    problems: (query: Record<string, string>, owner = true) => problems({ ...signedIn("GET /admin/runs", claims(owner ? OWNER : CUSTOMER, owner), { headers }), queryStringParameters: { view: "sites", ...query } }),
  };
}

test("POST /site-outcomes takes a signed-in app's outcomes from any version, counts them a site a day with nothing of the account, and logs no reason", async () => {
  const t = await setUp();
  const reason = 'Couldn\'t find the "Continue as Jordan" button for jordan.lee@example.com at https://acme.example.com/join?zip=94107';
  const response = await t.send({ app, test: false, outcomes: [{ siteId: "acme-signup", catalog: CATALOG, kind: "failed", category: "page-changed", reason }, { siteId: "acme-signup", catalog: CATALOG, kind: "made" }] });
  assert.deepEqual([response.statusCode, body(response)], [202, { accepted: 2 }]);
  const [day] = [...t.outcomes.days.values()];
  assert.deepEqual([day?.siteId, day?.day, day?.failed, day?.made, day?.categories], ["acme-signup", "2026-10-28", 1, 1, { "page-changed": 1 }]);
  assert.equal(day?.samples[0]?.reason, 'Couldn\'t find the "…" button for <email> at https://acme.example.com');
  const kept = JSON.stringify([...t.outcomes.days.values()]);
  for (const personal of ["Jordan", "jordan.lee", "94107", "zip=", CUSTOMER, INSTALLATION]) assert.ok(!kept.includes(personal), personal);
  const logged = JSON.stringify(t.lines);
  assert.ok(logged.includes("site outcomes recorded"));
  for (const word of ["Couldn", "acme.example.com", "acme-signup"]) assert.ok(!logged.includes(word), word);
});

test("POST /site-outcomes refuses a request with no access token, a body that isn't one, one too large, and an account's day past its most", async () => {
  const t = await setUp();
  const one = { app, outcomes: [{ siteId: "acme-signup", catalog: CATALOG, kind: "made" }] };
  assert.deepEqual([(await t.unsigned(one)).statusCode, body(await t.unsigned(one)).error], [401, "access_token_required"]);
  for (const bad of ["not json", { app }, { app, outcomes: [{ siteId: "acme-signup", kind: "failed", category: "error", reason: "x".repeat(1000) }] }]) assert.equal((await t.send(bad)).statusCode, 400, JSON.stringify(bad).slice(0, 60));
  assert.equal((await t.send({ ...one, padding: "x".repeat(70 * 1024) })).statusCode, 413);
  t.outcomes.limits.set(`${CUSTOMER}#2026-10-28`, OUTCOMES_PER_DAY);
  const full = await t.send(one);
  assert.deepEqual([full.statusCode, body(full).error, body(full).nextAt], [429, "site_outcomes_limit", "2026-10-29T00:00:00Z"]);
  // Another account's day isn't this one's.
  assert.equal((await t.send(one, OWNER)).statusCode, 202);
});

test("POST /site-outcomes takes nothing from an account that hasn't accepted the privacy policy that says they are sent (403 site_outcomes_not_agreed)", async () => {
  const t = await setUp();
  const one = { app, outcomes: [{ siteId: "acme-signup", catalog: CATALOG, kind: "made" }] };
  for (const version of ["2026-11", null]) {
    const account = t.memory.item(`USER#${CUSTOMER}`, "ACCOUNT")!;
    if (version) account.termsVersion = version;
    else delete account.termsVersion;
    const refused = await t.send(one);
    assert.deepEqual([refused.statusCode, body(refused).error, body(refused).from], [403, "site_outcomes_not_agreed", SITE_OUTCOMES_TERMS], String(version));
  }
  assert.equal(t.outcomes.days.size, 0, "nothing counted");
  assert.equal(SITE_OUTCOMES_TERMS, "2026-12");
  assert.ok(CURRENT_TERMS >= SITE_OUTCOMES_TERMS, "accepting the current terms agrees to them");
  // Another account, which accepted them, is taken.
  assert.equal((await t.send(one, OWNER)).statusCode, 202);
});

test("a test run's outcomes are kept apart: the owner's panel shows customers' runs, or with test=true the test runs'", async () => {
  const t = await setUp();
  const failed = { siteId: "acme-signup", catalog: CATALOG, kind: "failed", category: "network", reason: "net::ERR_NAME_NOT_RESOLVED" };
  assert.equal((await t.send({ app, test: true, outcomes: [failed, failed] })).statusCode, 202);
  const customers = await t.problems({});
  assert.deepEqual([customers.statusCode, body(customers).test, body(customers).sites], [200, false, []]);
  const tests = await t.problems({ test: "true" });
  assert.deepEqual([tests.statusCode, body(tests).test, body(tests).sites.map((s: { siteId: string; week: { failed: number } }) => [s.siteId, s.week.failed])], [200, true, [["acme-signup", 2]]]);
});

test("only the owner reads the Site problems panel (403 owner_required otherwise)", async () => {
  const t = await setUp();
  const response = await t.problems({}, false);
  assert.deepEqual([response.statusCode, body(response).error], [403, "owner_required"]);
});

/** A site's day, as read: `counts` and what else is given. */
const dayOf = (siteId: string, day: string, counts: Partial<OutcomeDay>): OutcomeDay => ({ siteId, day, made: 0, exists: 0, ready: 0, skipped: 0, failed: 0, needsYou: 0, categories: {}, samples: [], lastAt: `${day}T12:00:00Z`, lastCatalog: CATALOG, ...counts });

test("the panel lists the sites whose recent runs went worse than their usual first, the most first, then those failing most this week; a site going as usual, or with too few runs to tell, isn't changed", () => {
  const days: OutcomeDay[] = [];
  // Usually made: 20 runs over the month before, then the last 3 days mostly failing.
  for (let i = 4; i < 24; i++) days.push(dayOf("broke-signup", `2026-10-${String(28 - i).padStart(2, "0")}`, { made: 1 }));
  days.push(dayOf("broke-signup", "2026-10-28", { failed: 3, made: 1, categories: { "page-changed": 3 }, samples: [{ at: "2026-10-28T12:00:00Z", kind: "failed", category: "page-changed", reason: "Couldn't find the email box", appVersion: "1.3.7", platform: "darwin", catalog: CATALOG }] }));
  // Slipped less: usually 90%, now 60%.
  for (let i = 4; i < 14; i++) days.push(dayOf("slip-signup", `2026-10-${String(28 - i).padStart(2, "0")}`, { made: 9, failed: 1, categories: { timeout: 1 } }));
  days.push(dayOf("slip-signup", "2026-10-27", { made: 3, failed: 2, categories: { timeout: 2 } }));
  // Fails a lot, but always has: as usual.
  for (let i = 0; i < 20; i++) days.push(dayOf("flaky-signup", `2026-10-${String(28 - i).padStart(2, "0")}`, { failed: 2, made: 1, categories: { "bot-check": 2 } }));
  // A new site, its first runs failing: too few usual runs to call it changed, so listed by its failures.
  days.push(dayOf("new-signup", "2026-10-28", { failed: 1, skipped: 1, categories: { "bot-check": 1, error: 1 } }));
  // All well this week: not listed.
  for (let i = 0; i < 20; i++) days.push(dayOf("fine-signup", `2026-10-${String(28 - i).padStart(2, "0")}`, { made: 3 }));
  // Under Needs you only, this week.
  days.push(dayOf("asks-signup", "2026-10-25", { needsYou: 2, made: 1, categories: { question: 2 } }));
  // Older than the 30 days: never read.
  days.push(dayOf("gone-signup", "2026-09-01", { failed: 9 }));

  const panel = siteProblemsOf(days, NOW, false);
  assert.deepEqual([panel.since, panel.days, panel.test], ["2026-09-29", 30, false]);
  assert.deepEqual(panel.sites.map((site) => [site.siteId, site.changed]), [
    ["broke-signup", true],
    ["slip-signup", true],
    ["flaky-signup", false],
    ["new-signup", false],
    ["asks-signup", false],
  ]);
  const broke = panel.sites[0]!;
  assert.deepEqual([broke.usualRate, broke.recentRate, broke.recent, broke.week.failed], [1, 0.25, { made: 1, exists: 0, ready: 0, skipped: 0, failed: 3, needsYou: 0 }, 3]);
  assert.deepEqual(broke.categories, [{ category: "page-changed", count: 3 }]);
  assert.deepEqual([broke.samples.length, broke.lastProblemAt, broke.lastCatalog], [1, "2026-10-28T12:00:00Z", CATALOG]);
  const flaky = panel.sites[2]!;
  // The week's: 7 days of 2 failures, its categories over the week alone.
  assert.deepEqual([flaky.week.failed, flaky.categories], [14, [{ category: "bot-check", count: 14 }]]);
  // The sites run in the 30 days, the one before them left out.
  assert.equal(panel.totals.sites, 6);
  assert.ok(!panel.sites.some((site) => site.siteId === "gone-signup" || site.siteId === "fine-signup"));
});

test("a hard-pull application filled for the user to submit is ready: no category or reason, counted apart, and a run that worked", () => {
  const asked = outcomesOf({ app, outcomes: [{ siteId: "acme-apply", catalog: CATALOG, kind: "ready", reason: "Application filled for Jordan" }] })!;
  assert.deepEqual(asked.outcomes, [{ siteId: "acme-apply", catalog: CATALOG, kind: "ready", category: null, reason: null }]);
  // A ready outcome has no category, as a made account has none.
  assert.equal(outcomesOf({ app, outcomes: [{ siteId: "acme-apply", catalog: CATALOG, kind: "ready", category: "review" }] }), null);
  const [acme] = additionsOf(asked, "2026-10-28T15:30:00Z");
  assert.deepEqual(acme?.counts, { made: 0, exists: 0, ready: 1, skipped: 0, failed: 0, needsYou: 0 });
  const update = additionUpdate("Table", false, "2026-10-28", acme!, "2026-10-28T15:30:00Z");
  assert.match(update.UpdateExpression!, /ADD #k2 :k2/);
  assert.deepEqual([update.ExpressionAttributeNames!["#k2"], update.ExpressionAttributeValues![":k2"]], ["ready", 1]);
  assert.equal(outcomeDayOf({ siteId: "acme-apply", day: "2026-10-28", ready: 2 })?.ready, 2);
  // Usually ready, now failing: changed, as a sign-up that stopped making accounts is.
  const days: OutcomeDay[] = [];
  for (let i = 4; i < 24; i++) days.push(dayOf("acme-apply", `2026-10-${String(28 - i).padStart(2, "0")}`, { ready: 1 }));
  days.push(dayOf("acme-apply", "2026-10-28", { failed: 3, ready: 1, categories: { "page-changed": 3 } }));
  // Always ready: not a problem.
  for (let i = 0; i < 20; i++) days.push(dayOf("fine-apply", `2026-10-${String(28 - i).padStart(2, "0")}`, { ready: 2 }));
  const panel = siteProblemsOf(days, NOW, false);
  assert.deepEqual(panel.sites.map((site) => [site.siteId, site.changed, site.usualRate, site.recentRate]), [["acme-apply", true, 1, 0.25]]);
  assert.equal(panel.totals.ready, 61);
});
