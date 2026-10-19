// The owner's Admin figure panels and Suggest a site (src/main/api/adminService.ts), against a
// local HTTP server standing in for the backend's /admin/overview, /admin/customers,
// /admin/site-requests and /site-requests routes, and the panels' own helpers. Whether the account
// may is the backend's to say.
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, test } from "node:test";
import { AdminService, SiteRequestService, UNKNOWN } from "../src/main/api/adminService";
import { ApiClient } from "../src/main/api/apiClient";
import { LimitsService, limitsViewOf, settingsOf } from "../src/main/api/limitsService";
import { moneyOf } from "../src/renderer/adminOverview";
import { matching, seenOf } from "../src/renderer/customers";
import { limitsLine, lowerNote } from "../src/renderer/limits";
import type { AccountLimitsView, CustomerRow } from "../src/shared/types";

type Handler = (req: IncomingMessage, res: ServerResponse, body: string) => void;
let answers: Handler[] = [];
let seen: Array<{ method: string; url: string; body: string }> = [];
let server: Server;
let base = "";
const json = (status: number, value: unknown): Handler => (_req, res) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(value));
};

beforeEach(async () => {
  answers = [];
  seen = [];
  server = createServer((req, res) => {
    const request = { method: req.method ?? "", url: req.url ?? "", body: "" };
    seen.push(request);
    const answer = answers[Math.min(seen.length - 1, answers.length - 1)] ?? json(500, { error: "no_answer" });
    req.on("data", (chunk: Buffer) => (request.body += chunk.toString()));
    req.on("end", () => answer(req, res, request.body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const api = () => new ApiClient({ baseUrl: base, token: async () => "token", retryDelayMs: 1 });
const admin = (signedIn = true) => new AdminService(api(), () => signedIn);

async function refusal(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
  throw new Error("expected a refusal");
}

test("signed out, or with no backend, nothing is asked: the panels know nothing", async () => {
  assert.deepEqual(await admin(false).overview(), UNKNOWN);
  assert.deepEqual(await new AdminService(null).customers(), UNKNOWN);
  assert.equal(seen.length, 0);
});

test("the overview is the backend's figures, made safe to show: a count that isn't one is 0, every plan and state listed", async () => {
  answers = [
    json(200, {
      accounts: { total: 5, byState: { ACTIVE: 3, TRIAL: -1, NEW: "2" }, byPlan: { pro: 3, trial: 1 } },
      newAccounts: [{ day: "2026-10-14", count: 2 }, { day: "soon", count: 1 }, { day: "2026-10-15", count: 1.5 }],
      revenue: { monthlyCents: 59700, pro: { subscriptions: 3, monthlyCents: 59700 }, business: {}, run: { month: "2026-10", charges: 2, chargedCents: 10000 }, amountsFrom: "backend" },
    }),
  ];
  const view = await admin().overview();
  assert.equal(seen[0]?.url, "/admin/overview");
  assert.equal(view.state, "ready");
  assert.deepEqual(view.data, {
    total: 5,
    byState: { NEW: 0, TRIAL: 0, ACTIVE: 3, PAST_DUE: 0, CANCELLED: 0, INVITED: 0, EXPIRED: 0, DISABLED: 0, TESTER: 0, OWNER: 0 },
    byPlan: { trial: 1, pro: 3, run: 0, business: 0, tester: 0, owner: 0, none: 0 },
    newAccounts: [{ day: "2026-10-14", count: 2 }, { day: "2026-10-15", count: 0 }],
    monthlyCents: 59700,
    pro: { subscriptions: 3, monthlyCents: 59700 },
    business: { subscriptions: 0, monthlyCents: 0 },
    run: { month: "2026-10", charges: 2, chargedCents: 10000 },
    amountsFrom: "backend",
  });
});

test("a refused or unreachable panel says why, in words", async () => {
  answers = [json(403, { error: "owner_required" })];
  assert.deepEqual(await admin().customers(), { state: "offline", data: null, problem: "Only the owner's account can see this." });
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  const view = await admin().siteRequests();
  assert.deepEqual([view.state, view.problem], ["offline", "Can't reach OneProfile's server. Check your internet connection and try again."]);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
});

test("customers the panel can't show are left out, and each one's fields made safe", async () => {
  answers = [
    json(200, {
      customers: [
        {
          userId: "u1",
          email: "a@example.com",
          createdAt: "2026-10-01T00:00:00Z",
          signedIn: true,
          state: "ACTIVE",
          plan: "pro",
          computers: 2,
          lastSeenAt: "nonsense",
          limits: { maxProfiles: 3, maxDevices: 2, set: { maxProfiles: 3, maxDevices: "plan" }, defaults: { maxProfiles: null, maxDevices: 2 }, profiles: 4, computers: 2 },
        },
        // Limits it can't read (a set limit that isn't one): none shown, rather than a wrong one.
        { userId: "u2", email: null, createdAt: null, signedIn: false, state: "NEW", plan: "none", computers: -3, lastSeenAt: null, limits: { maxProfiles: 3, maxDevices: 2, set: { maxProfiles: "lots", maxDevices: "plan" }, defaults: {}, profiles: 1, computers: 0 } },
        { userId: "u3", email: "x@example.com", state: "WHATEVER", plan: "pro" },
        { email: "y@example.com", state: "ACTIVE", plan: "pro" },
      ],
    }),
  ];
  assert.deepEqual((await admin().customers()).data, [
    {
      userId: "u1",
      email: "a@example.com",
      createdAt: "2026-10-01T00:00:00Z",
      signedIn: true,
      state: "ACTIVE",
      plan: "pro",
      computers: 2,
      lastSeenAt: null,
      limits: { maxProfiles: 3, maxDevices: 2, set: { maxProfiles: 3, maxDevices: "plan" }, defaults: { maxProfiles: null, maxDevices: 2 }, profiles: 4, computers: 2 },
    },
    { userId: "u2", email: "", createdAt: null, signedIn: false, state: "NEW", plan: "none", computers: 0, lastSeenAt: null, limits: null },
  ]);
});

test("site requests: a request's address only an http or https one; a status set is posted, and the list asked again", async () => {
  const domain = { domain: "acme.example", name: "Acme", status: "new", count: 1, firstAt: "2026-10-14T00:00:00Z", lastAt: "2026-10-14T00:00:00Z", statusChangedAt: null, requests: [{ userId: "u", email: "a@example.com", name: "Acme", url: "javascript:alert(1)", note: null, at: "2026-10-14T00:00:00Z" }] };
  answers = [json(200, { domains: [domain, { domain: "bad.example", status: "maybe" }] })];
  assert.deepEqual((await admin().siteRequests()).data, [{ domain: "acme.example", name: "Acme", status: "new", count: 1, firstAt: "2026-10-14T00:00:00Z", lastAt: "2026-10-14T00:00:00Z", requests: [{ userId: "u", email: "a@example.com", name: "Acme", url: "", note: "", at: "2026-10-14T00:00:00Z" }] }]);
  answers = [json(200, { domain: { ...domain, status: "planned" } }), json(200, { domains: [domain] })];
  seen = [];
  const after = await admin().setSiteRequestStatus("acme.example", "planned");
  assert.deepEqual(
    seen.map((r) => [r.method, r.url, r.body]),
    [
      ["POST", "/admin/site-requests/acme.example", '{"status":"planned"}'],
      ["GET", "/admin/site-requests", ""],
    ],
  );
  // The answer's status stands over a list read a moment before the change.
  assert.equal(after.data?.[0]?.status, "planned");
  answers = [json(404, { error: "site_request_not_found" })];
  assert.equal(await refusal(admin().setSiteRequestStatus("gone.example", "added")), "Nobody asked for that site any more. Look at the list again.");
});

test("a site suggested is sent with its note, and what the user is told says which domain; a refusal says why", async () => {
  const suggest = new SiteRequestService(api());
  answers = [json(201, { request: { name: "Acme", url: "https://acme.example/", domain: "acme.example", note: "card", at: "2026-10-15T00:00:00Z" }, again: false, left: 4 })];
  assert.equal(await suggest.suggest("  Acme ", " acme.example ", " card "), "Thanks. We'll look at adding acme.example.");
  assert.deepEqual(JSON.parse(seen[0]!.body), { name: "Acme", url: "acme.example", note: "card" });
  answers = [json(201, { request: { domain: "acme.example" }, again: true, left: 3 })];
  assert.equal(await suggest.suggest("Acme", "acme.example", ""), "Thanks. You asked for acme.example before: your note is updated.");
  assert.ok(!("note" in JSON.parse(seen[1]!.body)));
  answers = [json(429, { error: "site_requests_limit", nextRequestAt: "2026-10-16T12:00:00Z" })];
  assert.match(await refusal(suggest.suggest("Acme", "acme.example", "")), /^You've suggested 5 sites today, the most for a day\. You can suggest another .+\.$/);
  answers = [json(400, { error: "bad_request" })];
  assert.match(await refusal(suggest.suggest("Acme", "nope", "")), /^Check the site's address/);
  // Checked before anything is sent.
  const before = seen.length;
  assert.equal(await refusal(suggest.suggest("", "acme.example", "")), "Enter the site's name.");
  assert.equal(await refusal(suggest.suggest("Acme", " ", "")), "Enter the site's address, such as example.com.");
  assert.equal(await refusal(suggest.suggest("Acme", "acme.example", "n".repeat(301))), "Keep the note to 300 characters.");
  assert.equal(seen.length, before);
});

test("the panels' words: money in whole dollars where whole, the customers a search and plan pick, when a computer was seen", () => {
  assert.deepEqual([moneyOf(0), moneyOf(19900), moneyOf(5995), moneyOf(12345600)], ["$0", "$199", "$59.95", "$123,456"]);
  const row = (email: string, plan: CustomerRow["plan"]): CustomerRow => ({ userId: email, email, createdAt: null, signedIn: true, state: "ACTIVE", plan, computers: 1, lastSeenAt: null, limits: null });
  const rows = [row("jordan.lee@example.com", "trial"), row("lee.r@example.com", "pro"), row("ana@shop.example", "pro")];
  assert.deepEqual(matching(rows, " LEE ", "all").map((r) => r.email), ["jordan.lee@example.com", "lee.r@example.com"]);
  assert.deepEqual(matching(rows, "lee example", "pro").map((r) => r.email), ["lee.r@example.com"]);
  assert.deepEqual(matching(rows, "", "pro").length, 2);
  const now = new Date(2026, 9, 15, 18, 0);
  assert.deepEqual([seenOf(new Date(2026, 9, 15, 1).toISOString(), now), seenOf(new Date(2026, 9, 14, 23).toISOString(), now), seenOf(new Date(2026, 9, 3).toISOString(), now), seenOf(new Date(2025, 9, 3).toISOString(), now), seenOf(null, now)], ["today", "yesterday", "Oct 3", "Oct 3, 2025", ""]);
});

/** An account's limits as the backend answers them: a tester's own 2 and 2, the owner's 3 people set, and what it has. */
const LIMITS: AccountLimitsView = { maxProfiles: 3, maxDevices: 2, set: { maxProfiles: 3, maxDevices: "plan" }, defaults: { maxProfiles: 2, maxDevices: 2 }, profiles: 2, computers: 1 };

test("an account's limits are set by POST /admin/accounts/{userId}/limits, the backend's answer made safe; a refusal in words", async () => {
  answers = [json(200, { account: { userId: "u1", email: "tess@example.com", limits: { ...LIMITS, maxProfiles: 5, set: { maxProfiles: 5, maxDevices: "plan" } } } })];
  const limits = new LimitsService(api(), () => true);
  assert.deepEqual(await limits.set("u1", { maxProfiles: 5, maxDevices: "plan" }), { ...LIMITS, maxProfiles: 5, set: { maxProfiles: 5, maxDevices: "plan" } });
  assert.deepEqual([seen[0]?.method, seen[0]?.url, JSON.parse(seen[0]?.body ?? "")], ["POST", "/admin/accounts/u1/limits", { maxProfiles: 5, maxDevices: "plan" }]);
  for (const [error, words] of [
    ["owner_required", "Only the owner's account can change an account's limits."],
    ["account_not_found", "That account isn't in OneProfile's sign-in any more."],
    ["limits_owner", "Your own account has no limits."],
    ["bad_request", "Choose each limit from its list."],
  ] as const) {
    answers = [json(error === "account_not_found" ? 404 : error === "owner_required" ? 403 : 400, { error })];
    assert.equal(await refusal(limits.set("u1", { maxProfiles: 5, maxDevices: "plan" })), words, error);
  }
  seen = [];
  assert.equal(await refusal(new LimitsService(api(), () => false).set("u1", { maxProfiles: 5, maxDevices: "plan" })), "Sign in to the owner's account first.");
  assert.equal(seen.length, 0);
});

test("what the owner may send is each limit a number from 1 to 999, null or \"plan\"; what the backend sends is read only where whole", () => {
  assert.deepEqual(settingsOf({ maxProfiles: 3, maxDevices: null }), { maxProfiles: 3, maxDevices: null });
  assert.deepEqual(settingsOf({ maxProfiles: "plan", maxDevices: 999 }), { maxProfiles: "plan", maxDevices: 999 });
  for (const bad of [{ maxProfiles: 0, maxDevices: 1 }, { maxProfiles: 1000, maxDevices: 1 }, { maxProfiles: "3", maxDevices: 1 }, { maxProfiles: 3 }, null, "x"]) assert.equal(settingsOf(bad), null, JSON.stringify(bad));
  assert.deepEqual(limitsViewOf(LIMITS), LIMITS);
  assert.deepEqual(limitsViewOf({ ...LIMITS, profiles: -1, computers: "two" }), { ...LIMITS, profiles: 0, computers: 0 });
  for (const bad of [null, {}, { ...LIMITS, maxProfiles: "3" }, { ...LIMITS, set: null }, { ...LIMITS, defaults: { maxProfiles: 2 } }]) assert.equal(limitsViewOf(bad), null, JSON.stringify(bad));
});

test("a row's limits line, warned over them; and what a limit at or below what the account has does, in words", () => {
  assert.deepEqual(limitsLine(LIMITS), { text: "Profiles 2 of 3 · Computers 1 of 2", over: false });
  assert.deepEqual(limitsLine({ ...LIMITS, maxProfiles: null, maxDevices: null }), { text: "Profiles 2 · Computers 1", over: false });
  assert.deepEqual(limitsLine({ ...LIMITS, profiles: 4 }), { text: "Profiles 4 of 3 · Computers 1 of 2", over: true }, "lowered below what it has");
  assert.equal(lowerNote(LIMITS, { maxProfiles: 5, maxDevices: "plan" }), null, "raised: room for more");
  assert.equal(lowerNote(LIMITS, { maxProfiles: 1, maxDevices: "plan" }), "It has 2 people now: they all keep working, but it can't add another until it has fewer than 1.");
  assert.equal(lowerNote(LIMITS, { maxProfiles: "plan", maxDevices: 1 }), "It has 2 people now: they all keep working, but it can't add another until it has fewer than 2. It has 1 computer in use: it stays signed in, but it can't add another until it has fewer than 1.", "Plan default: the tester's own 2");
  assert.equal(lowerNote({ ...LIMITS, profiles: 0, computers: 0 }, { maxProfiles: 1, maxDevices: 1 }), null, "nothing yet: room for one");
  assert.equal(lowerNote(LIMITS, { maxProfiles: null, maxDevices: null }), null, "any number");
});
