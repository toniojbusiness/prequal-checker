import assert from "node:assert/strict";
import { test } from "node:test";
import { claimHandler } from "../src/handlers/profilesClaim.ts";
import { logger } from "../src/lib/log.ts";
import { profileKeyOf } from "../src/lib/profiles.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { signedIn } from "./events.ts";

// POST /profiles/claim: the plan's people (docs/aws-architecture.md, measure 7).

const SECRET = "backend-secret-of-the-tests-0123456789";
const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const KEY = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
const SAM = "S".repeat(43);
const JR = "J".repeat(43);
const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });

/** An account on `plan` whose installation is an active device, and its claims. */
async function account(plan: "run" | "pro", userId = "user-123") {
  const memory = memoryAccounts();
  await memory.accounts.acceptTerms(userId, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
  memory.put(`USER#${userId}`, "SUBSCRIPTION", { status: "ACTIVE", plan });
  memory.put(`USER#${userId}`, `DEVICE#${INSTALLATION}`, { status: "ACTIVE", cognitoDeviceKey: KEY });
  // It holds the account's session, which a claim needs.
  memory.put(`USER#${userId}`, "LEASE", { installationId: INSTALLATION, sessionId: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a", acquiredAt: "2026-10-14T11:58:00Z", renewedAt: "2026-10-14T11:58:00Z", leaseUntil: "2026-10-14T12:03:00Z", expiresAt: 0 });
  const claim = claimHandler(() => memory.accounts, { now: () => new Date("2026-10-14T12:00:00Z"), secret: async () => SECRET, log: quiet });
  return { ...memory, claim: (fingerprint: unknown) => claim(signedIn("POST /profiles/claim", { sub: userId, token_use: "access", device_key: KEY }, { headers: { "x-installation-id": INSTALLATION }, body: JSON.stringify({ fingerprint }) })) };
}

test("Pro claims 2 people and refuses a third; the same one again uses nothing", async () => {
  const t = await account("pro");
  const first = await t.claim(SAM);
  assert.deepEqual([first.statusCode, body(first)], [200, { profile: { new: true }, profiles: { used: 1, max: 2 } }]);
  assert.deepEqual(body(await t.claim(JR)), { profile: { new: true }, profiles: { used: 2, max: 2 } });
  const third = await t.claim("X".repeat(43));
  assert.deepEqual([third.statusCode, body(third)], [409, { error: "profile_limit_reached", max: 2 }]);
  const again = await t.claim(SAM);
  assert.deepEqual([again.statusCode, body(again)], [200, { profile: { new: false }, profiles: { used: 2, max: 2 } }]);
  assert.equal(t.item("USER#user-123", "ACCOUNT")?.activeProfiles, 2);
});

test("Run claims any number of people, each of whose runs is charged", async () => {
  const t = await account("run");
  for (const [n, fingerprint] of [SAM, JR, "X".repeat(43), "Y".repeat(43)].entries()) assert.deepEqual(body(await t.claim(fingerprint)), { profile: { new: true }, profiles: { used: n + 1, max: null } });
});

test("what is kept is the backend's HMAC of the fingerprint, never the fingerprint", async () => {
  const t = await account("pro");
  await t.claim(SAM);
  const key = profileKeyOf(SAM, SECRET);
  assert.deepEqual(t.item("USER#user-123", `PROFILE#${key}`), { claimedAt: "2026-10-14T12:00:00Z", installationId: INSTALLATION });
  assert.ok(!t.keys().some((k) => k.includes(SAM)));
  assert.notEqual(profileKeyOf(SAM, "another-secret-0123456789-0123456789"), key);
  assert.match(key, /^[A-Za-z0-9_-]{43}$/);
});

test("a fingerprint that isn't one is refused", async () => {
  const t = await account("pro");
  for (const bad of [undefined, "short", 42, `${"a".repeat(42)}=`]) assert.equal((await t.claim(bad)).statusCode, 400, String(bad));
});

/** A claim with a body of its own: a partial fingerprint, or what it replaces. */
async function claimWith(t: Awaited<ReturnType<typeof account>>, payload: Record<string, unknown>) {
  const claim = claimHandler(() => t.accounts, { now: () => new Date("2026-10-14T12:00:00Z"), secret: async () => SECRET, log: quiet });
  return claim(signedIn("POST /profiles/claim", { sub: "user-123", token_use: "access", device_key: KEY }, { headers: { "x-installation-id": INSTALLATION }, body: JSON.stringify(payload) }));
}

const SAM_PARTIAL = "s".repeat(43);
const SAM_WITH_DOB = "d".repeat(43);

test("a profile without its SSN or date of birth is claimed by its partial fingerprint, and counts against the plan's", async () => {
  const t = await account("pro");
  assert.deepEqual(body(await claimWith(t, { fingerprint: SAM_PARTIAL, partial: true })), { profile: { new: true }, profiles: { used: 1, max: 2 } });
  assert.equal(t.item("USER#user-123", `PROFILE#${profileKeyOf(SAM_PARTIAL, SECRET)}`)?.partial, true);
  await t.claim(JR);
  // Pro's 2 people taken: a third, partial or not, is refused.
  assert.equal((await claimWith(t, { fingerprint: "X".repeat(43), partial: true })).statusCode, 409);
});

test("adding the date of birth, then the SSN, re-keys the partial claim: still one person", async () => {
  const t = await account("pro");
  await claimWith(t, { fingerprint: SAM_PARTIAL, partial: true });
  await t.claim(JR);
  // At the plan's limit, so a new claim would be refused: the re-key isn't one.
  assert.deepEqual(body(await claimWith(t, { fingerprint: SAM_WITH_DOB, partial: true, replaces: [SAM_PARTIAL] })), { profile: { new: false }, profiles: { used: 2, max: 2 } });
  assert.deepEqual(body(await claimWith(t, { fingerprint: SAM, replaces: [SAM_PARTIAL, SAM_WITH_DOB, "Z".repeat(43)] })), { profile: { new: false }, profiles: { used: 2, max: 2 } });
  const claims = t.keys().filter((k) => k.includes("PROFILE#"));
  assert.equal(claims.length, 2);
  assert.ok(claims.some((k) => k.endsWith(profileKeyOf(SAM, SECRET))));
  assert.equal(t.item("USER#user-123", `PROFILE#${profileKeyOf(SAM, SECRET)}`)?.partial, undefined);
  assert.equal(t.item("USER#user-123", "ACCOUNT")?.activeProfiles, 2);
  // Asked again, nothing changes.
  assert.deepEqual(body(await claimWith(t, { fingerprint: SAM, replaces: [SAM_PARTIAL, SAM_WITH_DOB] })), { profile: { new: false }, profiles: { used: 2, max: 2 } });
});

test("a partial claim of a person already claimed in full is given back", async () => {
  const t = await account("pro");
  await t.claim(SAM);
  // Another computer's copy of the profile, still without its SSN.
  await claimWith(t, { fingerprint: SAM_PARTIAL, partial: true });
  assert.equal(t.item("USER#user-123", "ACCOUNT")?.activeProfiles, 2);
  assert.deepEqual(body(await claimWith(t, { fingerprint: SAM, replaces: [SAM_PARTIAL] })), { profile: { new: false }, profiles: { used: 1, max: 2 } });
  assert.equal(t.item("USER#user-123", `PROFILE#${profileKeyOf(SAM_PARTIAL, SECRET)}`), undefined);
});

test("only a partial claim is re-keyed: a full one named in replaces is left, and the claim is new", async () => {
  const t = await account("run");
  await t.claim(JR);
  assert.deepEqual(body(await claimWith(t, { fingerprint: SAM, replaces: [JR] })), { profile: { new: true }, profiles: { used: 2, max: null } });
  assert.ok(t.item("USER#user-123", `PROFILE#${profileKeyOf(JR, SECRET)}`));
});

test("a partial flag or replaces list that isn't one is refused", async () => {
  const t = await account("pro");
  for (const bad of [{ partial: "yes" }, { replaces: "S".repeat(43) }, { replaces: ["short"] }, { replaces: ["a", "b", "c", "d"].map((c) => c.repeat(43)) }]) {
    assert.equal((await claimWith(t, { fingerprint: SAM, ...bad })).statusCode, 400, JSON.stringify(bad));
  }
});
