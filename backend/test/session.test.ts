import assert from "node:assert/strict";
import { test } from "node:test";
import { listHandler } from "../src/handlers/devicesList.ts";
import { registerHandler } from "../src/handlers/devicesRegister.ts";
import { removeHandler } from "../src/handlers/devicesRemove.ts";
import { meHandler } from "../src/handlers/me.ts";
import { claimHandler } from "../src/handlers/profilesClaim.ts";
import { leaseHandler } from "../src/handlers/sessionsLease.ts";
import { releaseHandler } from "../src/handlers/sessionsRelease.ts";
import { checkedAccount } from "../src/lib/accountCheck.ts";
import type { DeviceRouteOptions } from "../src/lib/deviceRoutes.ts";
import { codeHash } from "../src/lib/devices.ts";
import { takeoverCodeEmail } from "../src/lib/email.ts";
import { json, route } from "../src/lib/http.ts";
import { logger } from "../src/lib/log.ts";
import { LEASE_SECONDS, sessionRefusal, sessionState } from "../src/lib/session.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { signedIn } from "./events.ts";

// The account's one session at a time (docs/api-contract.md, POST and DELETE /sessions/lease): the
// lease taken, renewed and given up, another computer refused, the emailed code that moves it, the
// computer that lost it told, and the session check every later route makes.

const SECRET = "backend-secret-of-the-tests-0123456789";
const USER = "user-123";
const A = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const B = "1c6b5f8e-4d2e-4f3a-8b9c-8d7e6f5a4b3c";
const C = "2d7c6a9f-5e3f-4a4b-9cad-9e8f7a6b5c4d";
const KEY_A = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
const KEY_B = "us-east-1_bbbbbbbb-0000-4000-8000-000000000002";
const KEY_C = "us-east-1_cccccccc-0000-4000-8000-000000000003";
const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });
const MINUTE = 60_000;
const FINGERPRINT = "f".repeat(43);

/** A Pro account whose installations A and B (and C) are active devices, each its own computer, and the routes over it. */
async function setUp() {
  const memory = memoryAccounts();
  await memory.accounts.acceptTerms(USER, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
  memory.put(`USER#${USER}`, "SUBSCRIPTION", { status: "ACTIVE", plan: "pro" });
  memory.put(`USER#${USER}`, "ENTITLEMENTS", { maxDevices: 3 });
  const computers = { [A]: ["Sam's MacBook Pro", "darwin", KEY_A], [B]: ["SAMS-WORK-PC", "win32", KEY_B], [C]: ["Den iMac", "darwin", KEY_C] } as const;
  for (const [installationId, [label, platform, key]] of Object.entries(computers)) {
    memory.put(`USER#${USER}`, `DEVICE#${installationId}`, { installationId, status: "ACTIVE", label, platform, cognitoDeviceKey: key, registeredAt: "2026-10-14T00:00:00Z" });
  }
  memory.put(`USER#${USER}`, "ACCOUNT", { activeDevices: 3 });
  let clock = new Date("2026-10-14T12:00:00Z");
  const sent: Array<{ kind: "device" | "takeover"; to: string; code: string; platform: string | undefined }> = [];
  let failMail = false;
  const options: DeviceRouteOptions = {
    now: () => clock,
    secret: async () => SECRET,
    mailer: {
      async sendDeviceCode(to, code, platform) {
        sent.push({ kind: "device", to, code, platform });
      },
      async sendTakeoverCode(to, code, platform) {
        if (failMail) throw Object.assign(new Error("Email address is not verified. The following identities failed the check in region US-EAST-1: sam@example.com"), { name: "MessageRejected" });
        sent.push({ kind: "takeover", to, code, platform });
      },
    },
    users: { verifiedEmail: async () => "sam@example.com", forgetDevice: async () => undefined },
    log: quiet,
  };
  const lease = leaseHandler(() => memory.accounts, options);
  const release = releaseHandler(() => memory.accounts, { now: () => clock, log: quiet });
  const claim = claimHandler(() => memory.accounts, options);
  const register = registerHandler(() => memory.accounts, options);
  const list = listHandler(() => memory.accounts, () => clock);
  const remove = removeHandler(() => memory.accounts, options);
  const me = meHandler(() => memory.accounts, { now: () => clock, computerKey: async () => "k", log: quiet });
  const as = (installation: string, deviceKey: string = computers[installation as keyof typeof computers]?.[2] ?? KEY_A) => {
    const claims = { sub: USER, token_use: "access", username: USER, device_key: deviceKey };
    const headers = { "x-installation-id": installation };
    return {
      lease: (request: Record<string, unknown> = {}) => lease(signedIn("POST /sessions/lease", claims, { headers, body: JSON.stringify(request) })),
      release: () => release(signedIn("DELETE /sessions/lease", claims, { headers })),
      claim: () => claim(signedIn("POST /profiles/claim", claims, { headers, body: JSON.stringify({ fingerprint: FINGERPRINT }) })),
      register: () => register(signedIn("POST /devices/register", claims, { headers, body: JSON.stringify({ platform: "darwin", appVersion: "1.4.0" }) })),
      list: () => list(signedIn("GET /devices", claims, { headers })),
      remove: (target: string) => remove({ ...signedIn("DELETE /devices/{installationId}", claims, { headers }), pathParameters: { installationId: target } }),
      me: () => me(signedIn("GET /me", claims, { headers })),
    };
  };
  return {
    ...memory,
    sent,
    as,
    failMail: (fail: boolean) => void (failMail = fail),
    advance: (ms: number) => void (clock = new Date(clock.getTime() + ms)),
    now: () => clock,
  };
}

test("the session is taken when none holds it, for 5 minutes, renewed every 2; a renewal keeps the holding and moves its end", async () => {
  const t = await setUp();
  const taken = await t.as(A).lease();
  assert.equal(taken.statusCode, 200);
  const { session } = body(taken);
  assert.match(session.sessionId, /^[0-9a-f-]{36}$/);
  assert.deepEqual([session.leaseUntil, session.renewEverySeconds], ["2026-10-14T12:05:00Z", 120]);
  assert.deepEqual(t.item(`USER#${USER}`, "LEASE"), {
    installationId: A,
    sessionId: session.sessionId,
    acquiredAt: "2026-10-14T12:00:00Z",
    renewedAt: "2026-10-14T12:00:00Z",
    leaseUntil: "2026-10-14T12:05:00Z",
    expiresAt: Date.parse("2026-10-15T12:05:00Z") / 1000,
  });
  t.advance(2 * MINUTE);
  const renewed = body(await t.as(A).lease({ sessionId: session.sessionId }));
  assert.deepEqual(renewed.session, { sessionId: session.sessionId, leaseUntil: "2026-10-14T12:07:00Z", renewEverySeconds: 120 });
  assert.equal(t.item(`USER#${USER}`, "LEASE")?.acquiredAt, "2026-10-14T12:00:00Z");
  assert.equal(LEASE_SECONDS, 300);
});

test("held by one computer, another is refused with which computer has it and when it was last seen", async () => {
  const t = await setUp();
  const { session } = body(await t.as(A).lease());
  t.advance(MINUTE);
  await t.as(A).lease({ sessionId: session.sessionId });
  const refused = await t.as(B).lease();
  assert.deepEqual([refused.statusCode, body(refused).error], [409, "session_in_use"]);
  assert.deepEqual(body(refused).heldBy, { label: "Sam's MacBook Pro", platform: "darwin", since: "2026-10-14T12:00:00Z", lastSeenAt: "2026-10-14T12:01:00Z" });
  // Renewing a holding of its own it doesn't have: lost, not taken.
  const lost = await t.as(B).lease({ sessionId: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a" });
  assert.deepEqual([lost.statusCode, body(lost).error, body(lost).heldBy.label], [410, "session_lost", "Sam's MacBook Pro"]);
  assert.equal(t.item(`USER#${USER}`, "LEASE")?.installationId, A);
  // GET /me says the same, to each.
  assert.deepEqual(body(await t.as(A).me()).session, { state: "HELD", leaseUntil: "2026-10-14T12:06:00Z" });
  assert.deepEqual(body(await t.as(B).me()).session, { state: "HELD_ELSEWHERE", heldBy: { label: "Sam's MacBook Pro", platform: "darwin", since: "2026-10-14T12:00:00Z", lastSeenAt: "2026-10-14T12:01:00Z" } });
});

test("a lease not renewed runs out by itself: a crashed app's session is free 5 minutes on, and the crashed one renewing finds it lost", async () => {
  const t = await setUp();
  const { session } = body(await t.as(A).lease());
  t.advance(5 * MINUTE - 1000);
  assert.equal((await t.as(B).lease()).statusCode, 409, "a second before its end, still A's");
  t.advance(1000);
  assert.deepEqual(body(await t.as(B).me()).session, { state: "NONE" });
  const taken = await t.as(B).lease();
  assert.equal(taken.statusCode, 200);
  assert.notEqual(body(taken).session.sessionId, session.sessionId, "a new holding");
  const late = await t.as(A).lease({ sessionId: session.sessionId });
  assert.deepEqual([late.statusCode, body(late).error, body(late).heldBy.label], [410, "session_lost", "SAMS-WORK-PC"]);
  // A run-out lease of its own, with none taking it meanwhile, is simply taken again.
  const t2 = await setUp();
  const first = body(await t2.as(A).lease()).session;
  t2.advance(30 * MINUTE);
  const again = await t2.as(A).lease({ sessionId: first.sessionId });
  assert.equal(again.statusCode, 200);
});

test("one installation's processes all renew the same lease at once, and none conflicts with another", async () => {
  const t = await setUp();
  const answers = await Promise.all(Array.from({ length: 12 }, (_, i) => t.as(A).lease(i % 3 === 0 ? {} : { sessionId: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a" })));
  assert.deepEqual(new Set(answers.map((answer) => answer.statusCode)), new Set([200]));
  // Each process that took it without a holding of its own, or with another's id, is given the one there is.
  const ids = new Set(answers.map((answer) => body(answer).session.sessionId));
  t.advance(2 * MINUTE);
  const held = String(t.item(`USER#${USER}`, "LEASE")?.sessionId);
  assert.ok(ids.has(held));
  const later = await Promise.all([...ids].map((sessionId) => t.as(A).lease({ sessionId })));
  assert.deepEqual(later.map((answer) => [answer.statusCode, body(answer).session.sessionId]), [...ids].map(() => [200, held]));
});

test("another computer's write between the read and the put is seen: the lease is read again and the answer is theirs", async () => {
  const t = await setUp();
  let raced = false;
  t.before.write = (name) => {
    if (name !== "putLease" || raced) return;
    raced = true;
    t.put(`USER#${USER}`, "LEASE", { installationId: B, sessionId: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a", acquiredAt: "2026-10-14T12:00:00Z", renewedAt: "2026-10-14T12:00:00Z", leaseUntil: "2026-10-14T12:05:00Z", expiresAt: 0 });
  };
  const answer = await t.as(A).lease();
  assert.deepEqual([answer.statusCode, body(answer).error, body(answer).heldBy.label], [409, "session_in_use", "SAMS-WORK-PC"]);
});

test("the session is given up as the app quits: another computer takes it at once; one that doesn't hold it gives up nothing", async () => {
  const t = await setUp();
  await t.as(A).lease();
  const other = await t.as(B).release();
  assert.equal(other.statusCode, 204);
  assert.equal(t.item(`USER#${USER}`, "LEASE")?.installationId, A, "B's release leaves A's session");
  // The same installation id from another sign-in (a copy on another computer) gives up nothing either.
  assert.equal((await t.as(A, KEY_C).release()).statusCode, 204);
  assert.equal(t.item(`USER#${USER}`, "LEASE")?.installationId, A);
  const released = await t.as(A).release();
  assert.deepEqual([released.statusCode, released.body], [204, undefined]);
  assert.equal(t.item(`USER#${USER}`, "LEASE"), undefined);
  assert.equal((await t.as(B).lease()).statusCode, 200);
  assert.equal((await t.as(A).release()).statusCode, 204, "also when it holds nothing");
});

test("another computer takes the session over with a code emailed to the account; the one that had it is told at its next request", async () => {
  const t = await setUp();
  const { session } = body(await t.as(A).lease());
  assert.equal((await t.as(A).claim()).statusCode, 200);
  t.advance(MINUTE);
  const asked = await t.as(B).lease({ takeOver: true });
  assert.equal(asked.statusCode, 202);
  assert.deepEqual(body(asked), { takeOver: { codeSentTo: "s•••@example.com", codeExpiresAt: "2026-10-14T12:11:00Z" }, heldBy: { label: "Sam's MacBook Pro", platform: "darwin", since: "2026-10-14T12:00:00Z", lastSeenAt: "2026-10-14T12:00:00Z" } });
  const [mail] = t.sent as [(typeof t.sent)[0]];
  assert.deepEqual([t.sent.length, mail.kind, mail.to, mail.platform], [1, "takeover", "sam@example.com", "win32"]);
  // Kept only as its HMAC, for this purpose alone.
  const kept = t.item(`USER#${USER}`, `TAKEOVER#${B}`);
  assert.equal(kept?.codeHash, codeHash(SECRET, USER, B, mail.code, "takeover"));
  assert.notEqual(kept?.codeHash, codeHash(SECRET, USER, B, mail.code));
  assert.deepEqual(t.item(`USER#${USER}`, "ACCOUNT")?.recentCodes, ["2026-10-14T12:01:00Z"]);
  // Until the code is entered, A goes on.
  assert.equal((await t.as(A).lease({ sessionId: session.sessionId })).statusCode, 200);
  const wrong = await t.as(B).lease({ takeOver: true, code: mail.code === "000000" ? "000001" : "000000" });
  assert.deepEqual([wrong.statusCode, body(wrong)], [400, { error: "code_invalid", attemptsLeft: 4 }]);
  const moved = await t.as(B).lease({ takeOver: true, code: mail.code });
  assert.equal(moved.statusCode, 200);
  assert.notEqual(body(moved).session.sessionId, session.sessionId);
  assert.deepEqual(t.item(`USER#${USER}`, "LEASE")?.takenOverFrom, A);
  assert.equal(t.item(`USER#${USER}`, `TAKEOVER#${B}`), undefined, "the code goes once entered");
  // A is told at its next renewal, or its next request on any route that needs the session.
  const takenBy = { label: "SAMS-WORK-PC", platform: "win32", at: "2026-10-14T12:01:00Z" };
  for (const answer of [await t.as(A).lease({ sessionId: session.sessionId }), await t.as(A).claim(), await t.as(A).lease()]) {
    assert.deepEqual([answer.statusCode, body(answer).error, body(answer).takenBy], [409, "session_taken_over", takenBy]);
  }
  assert.deepEqual(body(await t.as(A).me()).session.takenOver, true);
  // B has it, and its renewals keep whom it took it from, so A is told until it ends.
  assert.equal((await t.as(B).claim()).statusCode, 200);
  t.advance(2 * MINUTE);
  await t.as(B).lease({ sessionId: body(moved).session.sessionId });
  assert.deepEqual(body(await t.as(A).claim()).error, "session_taken_over");
  // Another computer that never had it is only told it is in use.
  assert.deepEqual(body(await t.as(C).lease()).error, "session_in_use");
  assert.deepEqual(body(await t.as(C).claim()).error, "session_required");
});

test("the computer the session was taken from can take it back the same way, and what had it is told in turn", async () => {
  const t = await setUp();
  await t.as(A).lease();
  await t.as(B).lease({ takeOver: true });
  await t.as(B).lease({ takeOver: true, code: t.sent.at(-1)?.code });
  t.advance(MINUTE);
  assert.equal((await t.as(A).lease({ takeOver: true })).statusCode, 202);
  assert.equal((await t.as(A).lease({ takeOver: true, code: t.sent.at(-1)?.code })).statusCode, 200);
  assert.deepEqual(body(await t.as(B).claim()).error, "session_taken_over");
  assert.equal((await t.as(A).claim()).statusCode, 200);
});

test("taking over when none holds the session just takes it, with no code; asked again, an open code stands", async () => {
  const t = await setUp();
  assert.equal((await t.as(B).lease({ takeOver: true })).statusCode, 200);
  assert.equal(t.sent.length, 0);
  const t2 = await setUp();
  await t2.as(A).lease();
  await t2.as(B).lease({ takeOver: true });
  t2.advance(2 * MINUTE);
  const again = await t2.as(B).lease({ takeOver: true });
  assert.deepEqual([again.statusCode, body(again).takeOver.codeExpiresAt, t2.sent.length], [202, "2026-10-14T12:10:00Z", 1]);
  const resent = await t2.as(B).lease({ takeOver: true, resend: true });
  assert.deepEqual([resent.statusCode, body(resent).takeOver.codeExpiresAt, t2.sent.length], [202, "2026-10-14T12:12:00Z", 2]);
  // The session ran out meanwhile: the code isn't needed to take it.
  t2.advance(10 * MINUTE);
  assert.equal((await t2.as(B).lease({ takeOver: true, code: t2.sent.at(-1)?.code })).statusCode, 200);
});

test("takeover codes are the device codes' limits: 10 minutes, 5 wrong tries, once a minute an installation, 10 a day an account between them", async () => {
  const t = await setUp();
  await t.as(A).lease();
  await t.as(B).lease({ takeOver: true });
  const code = t.sent.at(-1)?.code ?? "";
  assert.deepEqual(body(await t.as(B).lease({ takeOver: true, resend: true })).error, "code_rate_limited");
  const wrong = code === "000000" ? "000001" : "000000";
  for (let i = 0; i < 5; i++) await t.as(B).lease({ takeOver: true, code: wrong });
  const exhausted = await t.as(B).lease({ takeOver: true, code });
  assert.deepEqual([exhausted.statusCode, body(exhausted).error], [429, "code_attempts_exceeded"]);
  // Asked again, without resend, an exhausted code is replaced.
  t.advance(MINUTE);
  for (let i = 0; i < 2; i++) await t.as(A).lease();
  assert.equal((await t.as(B).lease({ takeOver: true })).statusCode, 202);
  const fresh = t.sent.at(-1)?.code ?? "";
  t.advance(10 * MINUTE);
  await t.as(A).lease();
  const expired = await t.as(B).lease({ takeOver: true, code: fresh });
  assert.deepEqual([expired.statusCode, body(expired).error], [410, "code_expired"]);
  // The account's day: device codes and takeover codes count together.
  t.put(`USER#${USER}`, "ACCOUNT", { recentCodes: Array.from({ length: 10 }, (_, i) => new Date(t.now().getTime() - (i + 1) * MINUTE).toISOString()) });
  const limited = await t.as(C).lease({ takeOver: true });
  assert.deepEqual([limited.statusCode, body(limited).error], [429, "code_rate_limited"]);
  assert.match(body(limited).retryAt, /^2026-10-15T/);
});

test("a takeover code that couldn't be emailed answers 503 code_not_sent with why, and counts against no limit: asked again at once, it is sent", async () => {
  const t = await setUp();
  await t.as(A).lease();
  t.failMail(true);
  const answer = await t.as(B).lease({ takeOver: true });
  assert.deepEqual([answer.statusCode, body(answer).error, body(answer).reason], [503, "code_not_sent", "address_unverified"]);
  const record = await t.accounts.record(USER);
  assert.deepEqual([record.takeovers, record.account?.recentCodes ?? []], [[], []]);
  for (let tries = 0; tries < 12; tries++) assert.equal((await t.as(B).lease({ takeOver: true, resend: true })).statusCode, 503, `try ${tries}`);
  t.failMail(false);
  const sent = await t.as(B).lease({ takeOver: true, resend: true });
  assert.equal(sent.statusCode, 202, sent.body);
  assert.equal((await t.as(B).lease({ takeOver: true, code: t.sent.at(-1)?.code })).statusCode, 200);
});

test("every route that does something needs the session; GET /me, the device routes and the lease's own don't", async () => {
  const t = await setUp();
  const refused = await t.as(A).claim();
  assert.deepEqual([refused.statusCode, body(refused).error], [403, "session_required"]);
  for (const answer of [await t.as(A).me(), await t.as(A).list(), await t.as(A).register(), await t.as(A).remove(C)]) assert.equal(answer.statusCode, 200, answer.body);
  await t.as(A).lease();
  assert.equal((await t.as(A).claim()).statusCode, 200);
  // A later route made with checkedAccount needs it by default; one that says so doesn't.
  let ran = 0;
  const later = route(checkedAccount(() => t.accounts, () => (ran++, json(200, {})), { now: t.now }));
  const free = route(checkedAccount(() => t.accounts, () => (ran++, json(200, {})), { now: t.now, session: false }));
  const from = (installation: string, key: string) => signedIn("GET /sites", { sub: USER, token_use: "access", device_key: key }, { headers: { "x-installation-id": installation } });
  assert.equal((await later(from(A, KEY_A))).statusCode, 200);
  assert.deepEqual(body(await later(from(B, KEY_B))).error, "session_required");
  assert.equal((await free(from(B, KEY_B))).statusCode, 200);
  assert.equal(ran, 2);
});

test("the session is a check after the account's and the device's: an expired account or a pending device is refused as such", async () => {
  const t = await setUp();
  await t.as(A).lease();
  t.put(`USER#${USER}`, "SUBSCRIPTION", { status: "EXPIRED", plan: "pro" });
  assert.deepEqual(body(await t.as(A).claim()).error, "account_expired");
  assert.deepEqual(body(await t.as(A).lease()).error, "account_expired");
  const t2 = await setUp();
  assert.deepEqual(body(await t2.as(A, "us-east-1_dddddddd-0000-4000-8000-000000000004").lease()).error, "device_pending");
});

test("removing the computer that holds the session frees it at once, and its sign-in can't release or renew it", async () => {
  const t = await setUp();
  await t.as(B).lease();
  assert.equal((await t.as(A).remove(B)).statusCode, 200);
  assert.equal(t.item(`USER#${USER}`, "LEASE"), undefined);
  assert.equal((await t.as(A).lease()).statusCode, 200);
  for (const answer of [await t.as(B).lease(), await t.as(B).release()]) assert.deepEqual([answer.statusCode, body(answer).error], [403, "device_removed"]);
});

test("a lease request's body is checked", async () => {
  const t = await setUp();
  for (const bad of [{ sessionId: "not-a-session" }, { takeOver: "yes" }, { code: "123456" }, { takeOver: true, code: "12345" }, { resend: true }, []]) {
    const answer = await t.as(A).lease(bad as Record<string, unknown>);
    assert.deepEqual([answer.statusCode, body(answer).error], [400, "bad_request"], JSON.stringify(bad));
  }
});

test("the session helpers at their boundaries", () => {
  const now = new Date("2026-10-14T12:00:00Z");
  const lease = { installationId: A, sessionId: "s", acquiredAt: "a", renewedAt: "r", leaseUntil: "2026-10-14T12:00:00Z", expiresAt: 0 };
  assert.equal(sessionState({ lease }, { installationId: A }, now), "NONE", "a lease is over at its end itself");
  assert.equal(sessionState({ lease: { ...lease, leaseUntil: "2026-10-14T12:00:01Z" } }, { installationId: A }, now), "HELD");
  assert.equal(sessionState({ lease: { ...lease, leaseUntil: "nonsense" } }, { installationId: A }, now), "NONE");
  assert.equal(sessionState({ lease: { ...lease, leaseUntil: "2026-10-14T12:00:01Z" } }, { installationId: null }, now), "HELD_ELSEWHERE");
  assert.deepEqual(body(sessionRefusal({ lease: null, devices: [] }, { installationId: A }, now) ?? {}).error, "session_required");
});

test("the takeover's email names the code, how long it lasts and the platform asking, and nothing the app sent", () => {
  const { subject, text } = takeoverCodeEmail("481503", "darwin");
  assert.equal(subject, "Your OneProfile code: 481503");
  assert.match(text, /\(macOS\) is 481503\./);
  assert.match(text, /within 10 minutes/);
  assert.match(text, /one computer at a time/);
  assert.match(text, /change it/);
});
