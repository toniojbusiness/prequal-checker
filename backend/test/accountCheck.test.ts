import assert from "node:assert/strict";
import { test } from "node:test";
import { accountRefusal, checkedAccount } from "../src/lib/accountCheck.ts";
import { networkOf } from "../src/lib/caller.ts";
import { json, route } from "../src/lib/http.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { signedIn } from "./events.ts";

const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const claims = { sub: "user-123", token_use: "access" };

test("a route that does something answers 403 terms_required until the current terms are accepted", async () => {
  const { accounts } = memoryAccounts();
  let ran = 0;
  const handler = route(checkedAccount(() => accounts, () => (ran++, json(200, { ok: true }))));
  const refused = await handler(signedIn("POST /devices/register", claims));
  assert.equal(refused.statusCode, 403);
  assert.deepEqual(body(refused), { error: "terms_required", current: CURRENT_TERMS });
  // An older version accepted is asked again, as a new one is at the next sign-in.
  await accounts.acceptTerms("user-123", { version: "2025-01", at: "2025-01-01T00:00:00Z", installationId: null, network: null });
  assert.equal((await handler(signedIn("POST /devices/register", claims))).statusCode, 403);
  assert.equal(ran, 0);
  await accounts.acceptTerms("user-123", { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
  const allowed = await handler(signedIn("POST /devices/register", claims));
  assert.equal(allowed.statusCode, 200);
  assert.equal(ran, 1);
});

test("the account checks come after the token's: an ID token is turned away without reading the account", async () => {
  let read = 0;
  const { accounts } = memoryAccounts();
  const handler = route(checkedAccount(() => ({ ...accounts, account: async () => (read++, null) }), () => json(200, {})));
  assert.equal((await handler(signedIn("GET /devices", { sub: "user-123", token_use: "id" }))).statusCode, 401);
  assert.equal(read, 0);
});

test("a route's work is given the caller and the account it was checked with", async () => {
  const { accounts } = memoryAccounts();
  await accounts.acceptTerms("user-123", { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
  const handler = route(checkedAccount(() => accounts, ({ caller, account }) => json(200, { userId: caller.userId, accepted: account.termsAcceptedAt })));
  assert.deepEqual(body(await handler(signedIn("GET /devices", claims))), { userId: "user-123", accepted: "2026-10-14T00:00:00Z" });
});

test("no account, or one without terms, is refused", () => {
  assert.equal(accountRefusal(null)?.statusCode, 403);
  assert.equal(accountRefusal({ createdAt: "2026-10-14T00:00:00Z" })?.statusCode, 403);
  assert.equal(accountRefusal({ termsVersion: CURRENT_TERMS }), null);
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
