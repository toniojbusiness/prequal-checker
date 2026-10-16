import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import type { GetCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import assert from "node:assert/strict";
import { test } from "node:test";
import { listHandler } from "../src/handlers/adminSiteRequestsList.ts";
import { statusHandler } from "../src/handlers/adminSiteRequestsStatus.ts";
import { createHandler } from "../src/handlers/siteRequestsCreate.ts";
import { logger } from "../src/lib/log.ts";
import type { People } from "../src/lib/people.ts";
import { type DomainItem, domainOf, domainParameter, nextRequestAt, recentRequests, SITE_REQUESTS_PER_DAY, type SiteRequestItem, siteRequestOf, type SiteRequests, tableSiteRequests } from "../src/lib/siteRequests.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { signedIn } from "./events.ts";
import { reservedIn } from "./reservedWords.ts";

// Site requests (docs/api-contract.md, POST /site-requests and the /admin/site-requests routes):
// an account suggests a site, a few a day; a domain counts each account once; only the owner lists
// them and sets where each domain stands.

const OWNER = "0a000000-0000-4000-8000-00000000000a";
const A = "0c000000-0000-4000-8000-00000000000c";
const B = "0d000000-0000-4000-8000-00000000000d";
const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const KEY = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });

/** The site requests in memory, over the accounts' items, each write checking the conditions tableSiteRequests gives DynamoDB. */
function memoryRequests(memory: ReturnType<typeof memoryAccounts>): SiteRequests {
  const domains = new Map<string, DomainItem>();
  const requests = new Map<string, SiteRequestItem>();
  return {
    async request(domain, userId) {
      return structuredClone(requests.get(`${domain}#${userId}`) ?? null);
    },
    async suggest(userId, { asked, at, seen, version, recent }) {
      const account = memory.item(`USER#${userId}`, "ACCOUNT");
      const key = `${asked.domain}#${userId}`;
      const held = requests.get(key);
      if (!account || Number(account.version ?? 0) !== version || (seen ? held?.at !== seen.at : !!held)) return "conflict";
      memory.put(`USER#${userId}`, "ACCOUNT", { recentSiteRequests: recent, version: version + 1 });
      requests.set(key, { ...asked, userId, at, firstAt: seen?.firstAt ?? at });
      const domain = domains.get(asked.domain);
      domains.set(asked.domain, { domain: asked.domain, name: domain?.name ?? asked.name, status: domain?.status ?? "new", count: (domain?.count ?? 0) + (seen ? 0 : 1), firstAt: domain?.firstAt ?? at, lastAt: at, ...(domain?.statusChangedAt ? { statusChangedAt: domain.statusChangedAt, statusBy: domain.statusBy } : {}) });
      return "written";
    },
    async list() {
      return structuredClone({ domains: [...domains.values()], requests: [...requests.values()] });
    },
    async setStatus(domain, { status, at, by }) {
      const found = domains.get(domain);
      if (!found) return null;
      const changed = { ...found, status, statusChangedAt: at, statusBy: by };
      domains.set(domain, changed);
      return structuredClone(changed);
    },
  };
}

async function setUp() {
  const memory = memoryAccounts();
  for (const userId of [OWNER, A, B]) {
    await memory.accounts.acceptTerms(userId, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
    memory.put(`USER#${userId}`, `DEVICE#${INSTALLATION}`, { installationId: INSTALLATION, status: "ACTIVE", cognitoDeviceKey: KEY });
    memory.put(`USER#${userId}`, "LEASE", { installationId: INSTALLATION, sessionId: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a", acquiredAt: "2026-10-14T00:00:00Z", renewedAt: "2026-10-14T00:00:00Z", leaseUntil: "2100-01-01T00:00:00Z", expiresAt: 0 });
  }
  for (const userId of [A, B]) memory.put(`USER#${userId}`, "SUBSCRIPTION", { status: "ACTIVE", plan: "pro" });
  const requests = memoryRequests(memory);
  let clock = new Date("2026-10-15T12:00:00Z");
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
  const options = { now: () => clock, requests: () => requests, people: () => people, log: quiet };
  const create = createHandler(() => memory.accounts, options);
  const list = listHandler(() => memory.accounts, options);
  const status = statusHandler(() => memory.accounts, options);
  const as = (userId: string, owner = false) => {
    const claims = { sub: userId, token_use: "access", username: userId, device_key: KEY, ...(owner ? { "cognito:groups": "[owners]" } : {}) };
    const headers = { "x-installation-id": INSTALLATION };
    return {
      suggest: (payload: unknown) => create(signedIn("POST /site-requests", claims, { headers, body: JSON.stringify(payload) })),
      list: () => list(signedIn("GET /admin/site-requests", claims, { headers })),
      status: (domain: string, payload: unknown) => status({ ...signedIn("POST /admin/site-requests/{domain}", claims, { headers, body: JSON.stringify(payload) }), pathParameters: { domain } }),
    };
  };
  return { ...memory, requests, as, owner: as(OWNER, true), advance: (ms: number) => void (clock = new Date(clock.getTime() + ms)) };
}

test("a request is a site's name and its address: http or https with a site's host, its domain the host without www.", () => {
  assert.deepEqual(siteRequestOf({ name: "  Acme   Outdoor ", url: "https://www.Acme-Outdoor.com/account/sign-up?ref=1", note: "Their card\u0000 has 0% APR " }), { name: "Acme Outdoor", url: "https://www.acme-outdoor.com/account/sign-up?ref=1", domain: "acme-outdoor.com", note: "Their card has 0% APR" });
  // Typed without its scheme: https.
  assert.deepEqual(siteRequestOf({ name: "Shop", url: "shop.example.co.uk" }), { name: "Shop", url: "https://shop.example.co.uk/", domain: "shop.example.co.uk", note: null });
  // An international domain is its punycode, as the URL parser makes it.
  assert.equal(siteRequestOf({ name: "Café", url: "https://café.example" })?.domain, "xn--caf-dma.example");
  for (const bad of [
    undefined,
    {},
    { name: "", url: "https://example.com" },
    { name: "x".repeat(81), url: "https://example.com" },
    { name: "Shop", url: "" },
    { name: "Shop", url: "ftp://example.com" },
    { name: "Shop", url: "javascript:alert(1)" },
    { name: "Shop", url: "https://localhost/" },
    { name: "Shop", url: "https://192.168.1.10/" },
    { name: "Shop", url: "https://user:pass@example.com/" },
    { name: "Shop", url: "https://exa mple.com" },
    { name: "Shop", url: `https://example.com/${"a".repeat(300)}` },
    { name: "Shop", url: "https://example.com", note: "n".repeat(301) },
    { name: "Shop", url: "https://example.com", note: 3 },
    { name: 3, url: "https://example.com" },
  ]) {
    assert.equal(siteRequestOf(bad as Record<string, unknown> | undefined), null, JSON.stringify(bad));
  }
  assert.equal(domainOf(new URL("https://WWW.Example.COM./")), "example.com");
  assert.equal(domainParameter("Example.com"), "example.com");
  for (const bad of [undefined, "", "localhost", "a/b.com", "-a.com", "..", "example.com%2Fx"]) assert.equal(domainParameter(bad), null, String(bad));
});

test("an account's day of requests is the last 24 hours', and it may ask again a day after the oldest of the day's last 5", () => {
  const now = new Date("2026-10-15T12:00:00Z");
  assert.deepEqual(recentRequests(["2026-10-14T11:59:59Z", "2026-10-14T12:00:01Z", "2026-10-15T13:00:00Z", 4, "nonsense", "2026-10-15T11:00:00Z"], now), ["2026-10-14T12:00:01Z", "2026-10-15T11:00:00Z"]);
  const day = ["2026-10-15T01:00:00Z", "2026-10-15T02:00:00Z", "2026-10-15T03:00:00Z", "2026-10-15T04:00:00Z"];
  assert.equal(nextRequestAt(day), null);
  assert.equal(nextRequestAt([...day, "2026-10-15T05:00:00Z"]), "2026-10-16T01:00:00Z");
});

test("an account suggests a site: kept with the account and when, its domain counted once an account however often it asks", async () => {
  const t = await setUp();
  const first = await t.as(A).suggest({ name: "Acme Outdoor", url: "https://www.acme-outdoor.com/signup", note: "Has a store card" });
  assert.equal(first.statusCode, 201);
  assert.deepEqual(body(first), { request: { name: "Acme Outdoor", url: "https://www.acme-outdoor.com/signup", domain: "acme-outdoor.com", note: "Has a store card", at: "2026-10-15T12:00:00Z" }, again: false, left: 4 });
  t.advance(60_000);
  // The same account again: its request changes, the domain's count doesn't.
  const again = await t.as(A).suggest({ name: "Acme", url: "acme-outdoor.com" });
  assert.deepEqual([again.statusCode, body(again).again, body(again).left], [201, true, 3]);
  t.advance(60_000);
  await t.as(B).suggest({ name: "ACME outdoor", url: "https://acme-outdoor.com" });
  await t.as(B).suggest({ name: "Bolt Bikes", url: "https://boltbikes.example" });
  const { domains, requests } = await t.requests.list();
  assert.deepEqual(
    domains.map((d) => [d.domain, d.name, d.count, d.status]),
    [
      ["acme-outdoor.com", "Acme Outdoor", 2, "new"],
      ["boltbikes.example", "Bolt Bikes", 1, "new"],
    ],
  );
  const mine = requests.find((r) => r.userId === A)!;
  assert.deepEqual([mine.name, mine.note, mine.firstAt, mine.at], ["Acme", null, "2026-10-15T12:00:00Z", "2026-10-15T12:01:00Z"]);
  // The day's requests are on the account, as its removals are.
  assert.deepEqual(t.item(`USER#${A}`, "ACCOUNT")?.recentSiteRequests, ["2026-10-15T12:00:00Z", "2026-10-15T12:01:00Z"]);
});

test("past 5 requests a day the account is refused (429) until a day after the oldest of them, writing nothing", async () => {
  const t = await setUp();
  for (let i = 0; i < SITE_REQUESTS_PER_DAY; i++) {
    assert.equal((await t.as(A).suggest({ name: `Site ${i}`, url: `https://site${i}.example` })).statusCode, 201);
    t.advance(3_600_000);
  }
  const refused = await t.as(A).suggest({ name: "One more", url: "https://more.example" });
  assert.deepEqual([refused.statusCode, body(refused).error, body(refused).perDay, body(refused).nextRequestAt], [429, "site_requests_limit", 5, "2026-10-16T12:00:00Z"]);
  assert.equal((await t.requests.list()).domains.length, 5);
  // Another account isn't held by it.
  assert.equal((await t.as(B).suggest({ name: "One more", url: "https://more.example" })).statusCode, 201);
  t.advance(19 * 3_600_000);
  assert.equal((await t.as(A).suggest({ name: "One more", url: "https://more.example" })).statusCode, 201);
});

test("a request that loses a race to another of the account's is made again from what is there, within the day's", async () => {
  const t = await setUp();
  let raced = false;
  const suggest = t.requests.suggest.bind(t.requests);
  t.requests.suggest = async (userId, suggestion) => {
    if (!raced) {
      raced = true;
      // Another request of the account's lands between the read and the write.
      t.put(`USER#${userId}`, "ACCOUNT", { recentSiteRequests: ["2026-10-15T11:59:00Z"], version: Number(t.item(`USER#${userId}`, "ACCOUNT")?.version ?? 0) + 1 });
    }
    return suggest(userId, suggestion);
  };
  const answer = await t.as(A).suggest({ name: "Acme", url: "https://acme.example" });
  assert.deepEqual([answer.statusCode, body(answer).left], [201, 3]);
  assert.deepEqual(t.item(`USER#${A}`, "ACCOUNT")?.recentSiteRequests, ["2026-10-15T11:59:00Z", "2026-10-15T12:00:00Z"]);
});

test("a body that isn't a request is refused (400), writing nothing", async () => {
  const t = await setUp();
  for (const bad of [{}, { name: "Shop" }, { name: "Shop", url: "nope" }]) assert.deepEqual([(await t.as(A).suggest(bad)).statusCode], [400]);
  assert.equal(t.item(`USER#${A}`, "ACCOUNT")?.recentSiteRequests, undefined);
});

test("only the owner lists the requests (403 owner_required otherwise): by domain, most asked first, each with its requests and their emails", async () => {
  const t = await setUp();
  for (const response of [await t.as(A).list(), await t.as(A).status("acme.example", { status: "planned" })]) assert.deepEqual([response.statusCode, body(response).error], [403, "owner_required"]);
  // The owner's own account, signed in without the group in its token, is an account with no plan.
  assert.equal((await t.as(OWNER).list()).statusCode, 403);
  assert.deepEqual(body(await t.owner.list()), { domains: [] });
  await t.as(A).suggest({ name: "Bolt Bikes", url: "https://boltbikes.example" });
  t.advance(60_000);
  await t.as(A).suggest({ name: "Acme", url: "https://acme.example", note: "please" });
  t.advance(60_000);
  await t.as(B).suggest({ name: "Acme Outdoor", url: "https://www.acme.example/join" });
  const listed = await t.owner.list();
  assert.equal(listed.statusCode, 200);
  assert.deepEqual(body(listed), {
    domains: [
      {
        domain: "acme.example",
        name: "Acme",
        status: "new",
        count: 2,
        firstAt: "2026-10-15T12:01:00Z",
        lastAt: "2026-10-15T12:02:00Z",
        statusChangedAt: null,
        requests: [
          // B isn't in the user pool's listing: its email is unknown.
          { userId: B, email: null, name: "Acme Outdoor", url: "https://www.acme.example/join", note: null, at: "2026-10-15T12:02:00Z" },
          { userId: A, email: "a@example.com", name: "Acme", url: "https://acme.example/", note: "please", at: "2026-10-15T12:01:00Z" },
        ],
      },
      { domain: "boltbikes.example", name: "Bolt Bikes", status: "new", count: 1, firstAt: "2026-10-15T12:00:00Z", lastAt: "2026-10-15T12:00:00Z", statusChangedAt: null, requests: [{ userId: A, email: "a@example.com", name: "Bolt Bikes", url: "https://boltbikes.example/", note: null, at: "2026-10-15T12:00:00Z" }] },
    ],
  });
});

test("the owner sets a domain's status: new, planned, added or declined; a domain nobody asked for is 404", async () => {
  const t = await setUp();
  await t.as(A).suggest({ name: "Acme", url: "https://acme.example" });
  t.advance(60_000);
  const planned = await t.owner.status("ACME.example", { status: "planned" });
  assert.equal(planned.statusCode, 200);
  assert.deepEqual(body(planned).domain, { domain: "acme.example", name: "Acme", status: "planned", count: 1, firstAt: "2026-10-15T12:00:00Z", lastAt: "2026-10-15T12:00:00Z", statusChangedAt: "2026-10-15T12:01:00Z" });
  assert.equal(body(await t.owner.list()).domains[0].status, "planned");
  // Another request keeps the owner's status.
  await t.as(B).suggest({ name: "Acme", url: "https://acme.example" });
  assert.deepEqual([body(await t.owner.list()).domains[0].status, body(await t.owner.list()).domains[0].count], ["planned", 2]);
  for (const bad of [{}, { status: "done" }, { status: "PLANNED" }]) assert.equal((await t.owner.status("acme.example", bad)).statusCode, 400);
  assert.deepEqual([(await t.owner.status("other.example", { status: "added" })).statusCode, body(await t.owner.status("other.example", { status: "added" })).error], [404, "site_request_not_found"]);
  assert.equal((await t.owner.status("not a domain", { status: "added" })).statusCode, 404);
});

type Command = GetCommand | QueryCommand | TransactWriteCommand | UpdateCommand;

/** A table that answers each command with `answer`'s value, keeping what it was sent. */
function table(answer: (command: Command) => unknown = () => ({})) {
  const sent: Command[] = [];
  return { sent, requests: tableSiteRequests("prequal-checker-test", { send: async (command: Command) => (sent.push(command), answer(command)) }) };
}

test("a request is one transaction: the account's day on its version, the request put (made, or as read), and its domain counted the first time", async () => {
  const asked = { name: "Acme", url: "https://acme.example/", domain: "acme.example", note: null };
  const { sent, requests } = table();
  assert.equal(await requests.suggest("u", { asked, at: "2026-10-15T12:00:00Z", seen: null, version: 3, recent: ["2026-10-15T12:00:00Z"] }), "written");
  const [first] = sent.map((command) => command.input as TransactWriteCommand["input"]);
  assert.deepEqual(first?.TransactItems, [
    {
      Update: {
        TableName: "prequal-checker-test",
        Key: { PK: "USER#u", SK: "ACCOUNT" },
        UpdateExpression: "SET recentSiteRequests = :recent, #version = :next",
        ConditionExpression: "attribute_exists(PK) AND #version = :version",
        ExpressionAttributeNames: { "#version": "version" },
        ExpressionAttributeValues: { ":version": 3, ":recent": ["2026-10-15T12:00:00Z"], ":next": 4 },
      },
    },
    { Put: { TableName: "prequal-checker-test", Item: { PK: "SITEREQUESTS", SK: "REQUEST#acme.example#u", ...asked, userId: "u", at: "2026-10-15T12:00:00Z", firstAt: "2026-10-15T12:00:00Z" }, ConditionExpression: "attribute_not_exists(PK)" } },
    {
      Update: {
        TableName: "prequal-checker-test",
        Key: { PK: "SITEREQUESTS", SK: "DOMAIN#acme.example" },
        UpdateExpression: "SET #domain = :domain, #name = if_not_exists(#name, :name), #status = if_not_exists(#status, :new), firstAt = if_not_exists(firstAt, :at), lastAt = :at ADD #count :one",
        ExpressionAttributeNames: { "#domain": "domain", "#name": "name", "#status": "status", "#count": "count" },
        ExpressionAttributeValues: { ":domain": "acme.example", ":name": "Acme", ":new": "new", ":at": "2026-10-15T12:00:00Z", ":one": 1 },
      },
    },
  ]);
  // Asked again: the request as read, and the domain not counted again.
  const seen = { ...asked, userId: "u", at: "2026-10-15T12:00:00Z", firstAt: "2026-10-15T12:00:00Z" };
  await requests.suggest("u", { asked, at: "2026-10-15T13:00:00Z", seen, version: 0, recent: [] });
  const items = (sent[1]?.input as TransactWriteCommand["input"]).TransactItems!;
  assert.equal(items[0]?.Update?.ConditionExpression, "attribute_exists(PK) AND attribute_not_exists(#version)");
  assert.deepEqual([items[1]?.Put?.ConditionExpression, items[1]?.Put?.ExpressionAttributeValues, items[1]?.Put?.Item?.firstAt], ["#at = :seen", { ":seen": "2026-10-15T12:00:00Z" }, "2026-10-15T12:00:00Z"]);
  assert.ok(!items[2]?.Update?.UpdateExpression?.includes("ADD"));
  // Every name DynamoDB reserves is aliased.
  for (const command of sent) for (const item of (command.input as TransactWriteCommand["input"]).TransactItems ?? []) assert.deepEqual(reservedIn(item.Update?.UpdateExpression ?? item.Put?.ConditionExpression ?? ""), []);
  // A condition that failed, or another transaction on the same items, is a conflict; anything else throws.
  const lost = table(() => {
    throw new TransactionCanceledException({ message: "cancelled", $metadata: {}, CancellationReasons: [{ Code: "None" }, { Code: "ConditionalCheckFailed" }] });
  });
  assert.equal(await lost.requests.suggest("u", { asked, at: "2026-10-15T12:00:00Z", seen: null, version: 0, recent: [] }), "conflict");
  await assert.rejects(table(() => Promise.reject(new Error("throttled"))).requests.suggest("u", { asked, at: "2026-10-15T12:00:00Z", seen: null, version: 0, recent: [] }), /throttled/);
});

test("the list is every page of one consistent query on the requests' partition; a status is an update of a domain there", async () => {
  const pages = [
    { Items: [{ PK: "SITEREQUESTS", SK: "DOMAIN#a.example", domain: "a.example", count: 1 }], LastEvaluatedKey: { PK: "SITEREQUESTS", SK: "DOMAIN#a.example" } },
    { Items: [{ PK: "SITEREQUESTS", SK: "REQUEST#a.example#u", domain: "a.example", userId: "u" }] },
  ];
  const { sent, requests } = table((command) => ("KeyConditionExpression" in command.input ? pages.shift() : { Attributes: { PK: "SITEREQUESTS", SK: "DOMAIN#a.example", domain: "a.example", status: "added" } }));
  assert.deepEqual(await requests.list(), { domains: [{ domain: "a.example", count: 1 }], requests: [{ domain: "a.example", userId: "u" }] });
  assert.deepEqual(sent[1]?.input, { TableName: "prequal-checker-test", KeyConditionExpression: "PK = :pk", ExpressionAttributeValues: { ":pk": "SITEREQUESTS" }, ConsistentRead: true, ExclusiveStartKey: { PK: "SITEREQUESTS", SK: "DOMAIN#a.example" } });
  assert.deepEqual(await requests.setStatus("a.example", { status: "added", at: "t", by: "o" }), { domain: "a.example", status: "added" });
  assert.deepEqual(sent[2]?.input, {
    TableName: "prequal-checker-test",
    Key: { PK: "SITEREQUESTS", SK: "DOMAIN#a.example" },
    UpdateExpression: "SET #status = :status, statusChangedAt = :at, statusBy = :by",
    ConditionExpression: "attribute_exists(PK)",
    ExpressionAttributeNames: { "#status": "status" },
    ExpressionAttributeValues: { ":status": "added", ":at": "t", ":by": "o" },
    ReturnValues: "ALL_NEW",
  });
  const none = table(() => Promise.reject(Object.assign(new Error("no"), { name: "ConditionalCheckFailedException" })));
  assert.equal(await none.requests.setStatus("a.example", { status: "added", at: "t", by: "o" }), null);
});
