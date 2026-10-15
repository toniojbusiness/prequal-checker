import assert from "node:assert/strict";
import { test } from "node:test";
import { accountRefusal, checkedAccount } from "../src/lib/accountCheck.ts";
import { networkOf } from "../src/lib/caller.ts";
import { json, route } from "../src/lib/http.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { signedIn } from "./events.ts";

const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const NOW = () => new Date("2026-10-14T12:00:00Z");
const claims = { sub: "user-123", token_use: "access" };

test("a route that does something answers 403 terms_required until the current terms are accepted", async () => {
  const { accounts, put } = memoryAccounts();
  let ran = 0;
  const handler = route(checkedAccount(() => accounts, () => (ran++, json(200, { ok: true })), { now: NOW, device: "any" }));
  const refused = await handler(signedIn("POST /devices/register", claims));
  assert.equal(refused.statusCode, 403);
  assert.deepEqual(body(refused), { error: "terms_required", current: CURRENT_TERMS });
  // An older version accepted is asked again, as a new one is at the next sign-in.
  await accounts.acceptTerms("user-123", { version: "2025-01", at: "2025-01-01T00:00:00Z", installationId: null, network: null });
  assert.equal((await handler(signedIn("POST /devices/register", claims))).statusCode, 403);
  assert.equal(ran, 0);
  await accounts.acceptTerms("user-123", { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
  put("USER#user-123", "TRIAL", { plan: "pro", startedAt: "2026-10-14T00:00:00Z", endsAt: "2026-10-15T00:00:00Z" });
  const allowed = await handler(signedIn("POST /devices/register", claims));
  assert.equal(allowed.statusCode, 200);
  assert.equal(ran, 1);
});

test("the account checks come after the token's: an ID token is turned away without reading the account", async () => {
  let read = 0;
  const { accounts } = memoryAccounts();
  const handler = route(checkedAccount(() => ({ ...accounts, record: async (id) => (read++, accounts.record(id)) }), () => json(200, {})));
  assert.equal((await handler(signedIn("GET /devices", { sub: "user-123", token_use: "id" }))).statusCode, 401);
  assert.equal(read, 0);
});

test("a route's work is given the caller, the account it was checked with and its state", async () => {
  const { accounts, put } = memoryAccounts();
  await accounts.acceptTerms("user-123", { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
  put("USER#user-123", "SUBSCRIPTION", { status: "ACTIVE", plan: "run" });
  const handler = route(checkedAccount(() => accounts, ({ caller, account, status }) => json(200, { userId: caller.userId, accepted: account.termsAcceptedAt, state: status.state, plan: status.plan }), { now: NOW, device: "any" }));
  assert.deepEqual(body(await handler(signedIn("GET /devices", claims))), { userId: "user-123", accepted: "2026-10-14T00:00:00Z", state: "ACTIVE", plan: "run" });
});

test("every later route refuses a disabled account (403 account_disabled) and an expired one (403 account_expired, and why)", async () => {
  const accepted = { termsVersion: CURRENT_TERMS };
  const cases: Array<[string, Parameters<typeof accountRefusal>[0], number | null, Record<string, unknown> | null]> = [
    ["no account", { account: null, trial: null, subscription: null }, 403, { error: "terms_required", current: CURRENT_TERMS }],
    ["an account without the terms", { account: { createdAt: "2026-10-14T00:00:00Z" }, trial: null, subscription: null }, 403, { error: "terms_required", current: CURRENT_TERMS }],
    ["the terms, and nothing else", { account: accepted, trial: null, subscription: null }, 403, { error: "account_expired", reason: "no_trial_or_subscription" }],
    ["a trial under way", { account: accepted, trial: { plan: "pro", startedAt: "2026-10-14T00:00:00Z", endsAt: "2026-10-15T00:00:00Z" }, subscription: null }, null, null],
    ["a trial's sign-ups used", { account: accepted, trial: { plan: "pro", startedAt: "2026-10-13T00:00:00Z", signups: 30, signupsUsed: 30, usedUpAt: "2026-10-14T00:00:00Z" }, subscription: null }, 403, { error: "account_expired", reason: "trial_ended" }],
    ["disabled", { account: { ...accepted, disabledAt: "2026-10-14T00:00:00Z" }, trial: null, subscription: { status: "ACTIVE", plan: "pro" } }, 403, { error: "account_disabled" }],
    ["disabled, and without the terms", { account: { disabledAt: "2026-10-14T00:00:00Z" }, trial: null, subscription: null }, 403, { error: "terms_required", current: CURRENT_TERMS }],
    ["active", { account: accepted, trial: null, subscription: { status: "ACTIVE", plan: "pro" } }, null, null],
    ["past due, within its grace", { account: accepted, trial: null, subscription: { status: "PAST_DUE", plan: "pro", pastDueSince: "2026-10-12T00:00:00Z" } }, null, null],
    ["past due, after its grace", { account: accepted, trial: null, subscription: { status: "PAST_DUE", plan: "pro", pastDueSince: "2026-10-10T00:00:00Z" } }, 403, { error: "account_expired", reason: "payment_past_due" }],
    ["cancelled, its period still running", { account: accepted, trial: null, subscription: { status: "CANCELLED", plan: "pro", currentPeriodEnd: "2026-10-20T00:00:00Z" } }, null, null],
    ["cancelled, its period over", { account: accepted, trial: null, subscription: { status: "CANCELLED", plan: "pro", currentPeriodEnd: "2026-10-13T00:00:00Z" } }, 403, { error: "account_expired", reason: "subscription_ended" }],
  ];
  for (const [name, record, status, refusal] of cases) {
    const refused = accountRefusal(record, NOW());
    assert.equal(refused?.statusCode ?? null, status, name);
    assert.deepEqual(refused ? body(refused) : null, refusal, name);
  }
  // And through a route: its work never runs for a refused account.
  const { accounts, put } = memoryAccounts();
  await accounts.acceptTerms("user-123", { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
  put("USER#user-123", "ACCOUNT", { disabledAt: "2026-10-14T01:00:00Z" });
  let ran = 0;
  const response = await route(checkedAccount(() => accounts, () => (ran++, json(200, {})), { now: NOW }))(signedIn("GET /devices", claims));
  assert.deepEqual([response.statusCode, body(response), ran], [403, { error: "account_disabled" }, 0]);
});

test("a network is its /24 or /48, hashed: the same for addresses in it, never the address", () => {
  assert.equal(networkOf("203.0.113.7"), networkOf("203.0.113.250"));
  assert.notEqual(networkOf("203.0.113.7"), networkOf("203.0.114.7"));
  assert.equal(networkOf("::ffff:203.0.113.9"), networkOf("203.0.113.7"));
  assert.equal(networkOf("2001:db8:abcd:12::1"), networkOf("2001:0db8:abcd:ffff:1:2:3:4"));
  assert.notEqual(networkOf("2001:db8:abcd::1"), networkOf("2001:db8:abce::1"));
  assert.equal(networkOf("2001:db8::1"), networkOf("2001:db8:0:1::1"));
  for (const hash of [networkOf("203.0.113.7"), networkOf("2001:db8::1")]) {
    assert.match(hash ?? "", /^[A-Za-z0-9_-]{22}$/);
    assert.ok(!hash?.includes("203"));
  }
  assert.equal(networkOf(undefined), null);
  assert.equal(networkOf("not an address"), null);
});
