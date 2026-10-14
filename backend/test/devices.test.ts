import assert from "node:assert/strict";
import { test } from "node:test";
import { listHandler } from "../src/handlers/devicesList.ts";
import { registerHandler } from "../src/handlers/devicesRegister.ts";
import { removeHandler } from "../src/handlers/devicesRemove.ts";
import { meHandler } from "../src/handlers/me.ts";
import { claimHandler } from "../src/handlers/profilesClaim.ts";
import { leaseHandler } from "../src/handlers/sessionsLease.ts";
import { checkedAccount } from "../src/lib/accountCheck.ts";
import type { DeviceRouteOptions } from "../src/lib/deviceRoutes.ts";
import { codeHash, maskedEmail, nextCodeAt, standingOf, swapsLeft } from "../src/lib/devices.ts";
import { deviceCodeEmail, sendFailure } from "../src/lib/email.ts";
import { json, route } from "../src/lib/http.ts";
import { logger } from "../src/lib/log.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { signedIn } from "./events.ts";

// The account's devices (docs/api-contract.md, the devices routes): registering within the plan's
// limit, the emailed code, the swaps, removing a device signing it out, and the device check every
// later route makes.

const SECRET = "backend-secret-of-the-tests-0123456789";
const USER = "user-123";
const A = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const B = "1c6b5f8e-4d2e-4f3a-8b9c-8d7e6f5a4b3c";
const C = "2d7c6a9f-5e3f-4a4b-9cad-9e8f7a6b5c4d";
/** Cognito device keys, as the access token's device_key has them. */
const KEY_A = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
const KEY_B = "us-east-1_bbbbbbbb-0000-4000-8000-000000000002";
const KEY_C = "us-east-1_cccccccc-0000-4000-8000-000000000003";
const KEY_OTHER = "us-east-1_dddddddd-0000-4000-8000-000000000004";
const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });
const DETAILS = { platform: "darwin", appVersion: "1.4.0", label: "Sam's MacBook" };

/** An account with the current terms accepted and `plan`'s subscription, the routes over it, and what they emailed and forgot. */
async function setUp(plan: "starter" | "pro" = "starter") {
  const memory = memoryAccounts();
  await memory.accounts.acceptTerms(USER, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
  memory.put(`USER#${USER}`, "SUBSCRIPTION", { status: "ACTIVE", plan });
  let clock = new Date("2026-10-14T12:00:00Z");
  const sent: Array<{ to: string; code: string; platform: string | undefined }> = [];
  const forgotten: Array<{ username: string; deviceKey: string }> = [];
  let failMail = false;
  const options: DeviceRouteOptions = {
    now: () => clock,
    secret: async () => SECRET,
    mailer: {
      async sendDeviceCode(to, code, platform) {
        if (failMail) throw Object.assign(new Error("Email address is not verified. The following identities failed the check in region US-EAST-1: sam@example.com"), { name: "MessageRejected" });
        sent.push({ to, code, platform });
      },
      async sendTakeoverCode() {
        throw new Error("the device routes send no takeover code");
      },
    },
    users: { verifiedEmail: async () => "sam@example.com", forgetDevice: async (username, deviceKey) => void forgotten.push({ username, deviceKey }) },
    log: quiet,
  };
  const register = registerHandler(() => memory.accounts, options);
  const list = listHandler(() => memory.accounts, () => clock);
  const remove = removeHandler(() => memory.accounts, options);
  const claim = claimHandler(() => memory.accounts, options);
  const lease = leaseHandler(() => memory.accounts, options);
  const me = meHandler(() => memory.accounts, { now: () => clock, computerKey: async () => "k", log: quiet });
  const from = (installation: string | null, deviceKey: string | null, owner = false) => ({
    claims: { sub: USER, token_use: "access", username: USER, ...(deviceKey ? { device_key: deviceKey } : {}), ...(owner ? { "cognito:groups": "[owners]" } : {}) },
    headers: (installation ? { "x-installation-id": installation } : {}) as Record<string, string>,
  });
  /** The routes as `installation` asks them, from the sign-in on `deviceKey`: the owner's account's, if `owner` (its token's group). */
  const as = (installation: string | null, deviceKey: string | null, owner = false) => {
    const { claims, headers } = from(installation, deviceKey, owner);
    return {
      register: (more: Record<string, unknown> = {}) => register(signedIn("POST /devices/register", claims, { headers, body: JSON.stringify({ ...DETAILS, ...more }) })),
      list: () => list(signedIn("GET /devices", claims, { headers })),
      remove: (target: string) => remove({ ...signedIn("DELETE /devices/{installationId}", claims, { headers }), pathParameters: { installationId: target } }),
      claim: (fingerprint: string) => claim(signedIn("POST /profiles/claim", claims, { headers, body: JSON.stringify({ fingerprint }) })),
      lease: () => lease(signedIn("POST /sessions/lease", claims, { headers, body: "{}" })),
      me: () => me(signedIn("GET /me", claims, { headers })),
    };
  };
  /** Registers `installation` from the sign-in on `deviceKey` and enters its emailed code: an ACTIVE device. */
  const activate = async (installation: string, deviceKey: string, owner = false) => {
    const device = as(installation, deviceKey, owner);
    const first = await device.register();
    assert.equal(first.statusCode, 202, first.body);
    const verified = await device.register({ code: sent.at(-1)?.code });
    assert.equal(verified.statusCode, 200, verified.body);
    return device;
  };
  return {
    ...memory,
    sent,
    forgotten,
    as,
    activate,
    failMail: (fail: boolean) => void (failMail = fail),
    advance: (ms: number) => void (clock = new Date(clock.getTime() + ms)),
    now: () => clock,
  };
}

const MINUTE = 60_000;
const DAY = 86_400_000;

test("a new installation registers as PENDING within the plan's devices, and the account is emailed a code, kept only as its hash", async () => {
  const t = await setUp("starter");
  const response = await t.as(A, KEY_A).register();
  assert.equal(response.statusCode, 202);
  assert.deepEqual(body(response), { device: { installationId: A, status: "PENDING" }, codeSentTo: "s•••@example.com", codeExpiresAt: "2026-10-14T12:10:00Z" });
  assert.equal(t.sent.length, 1);
  const [{ to, code, platform }] = t.sent as [(typeof t.sent)[0]];
  assert.deepEqual([to, platform], ["sam@example.com", "darwin"]);
  assert.match(code, /^\d{6}$/);
  const device = t.item(`USER#${USER}`, `DEVICE#${A}`);
  assert.deepEqual(device, {
    GSI1PK: `INSTALLATION#${A}`,
    GSI1SK: `USER#${USER}`,
    installationId: A,
    status: "PENDING",
    ...DETAILS,
    registeredAt: "2026-10-14T12:00:00Z",
    lastSeenAt: "2026-10-14T12:00:00Z",
    cognitoDeviceKey: KEY_A,
  });
  const kept = t.item(`USER#${USER}`, `VERIFY#${A}`);
  assert.deepEqual(kept, { installationId: A, codeHash: codeHash(SECRET, USER, A, code), attempts: 0, sentAt: "2026-10-14T12:00:00Z", sentTo: "s•••@example.com", expiresAt: Date.parse("2026-10-14T12:10:00Z") / 1000 });
  assert.ok(!JSON.stringify(t.keys().map((k) => t.item(...(k.split("|") as [string, string])))).includes(code), "the code itself is kept nowhere");
  const account = t.item(`USER#${USER}`, "ACCOUNT");
  assert.equal(account?.activeDevices, 1);
  assert.deepEqual(account?.recentCodes, ["2026-10-14T12:00:00Z"]);
});

test("the emailed code makes the device ACTIVE, bound to the sign-in that entered it; a wrong one counts against its 5 tries", async () => {
  const t = await setUp();
  const device = t.as(A, KEY_A);
  await device.register();
  const code = t.sent[0]?.code ?? "";
  const wrong = code === "000000" ? "000001" : "000000";
  const refused = await device.register({ code: wrong });
  assert.deepEqual([refused.statusCode, body(refused)], [400, { error: "code_invalid", attemptsLeft: 4 }]);
  assert.equal(t.item(`USER#${USER}`, `VERIFY#${A}`)?.attempts, 1);
  const verified = await device.register({ code });
  assert.equal(verified.statusCode, 200);
  assert.deepEqual(body(verified).device, { installationId: A, status: "ACTIVE", ...DETAILS, registeredAt: "2026-10-14T12:00:00Z", verifiedAt: "2026-10-14T12:00:00Z", lastSeenAt: "2026-10-14T12:00:00Z" });
  assert.equal(t.item(`USER#${USER}`, `DEVICE#${A}`)?.cognitoDeviceKey, KEY_A);
  assert.equal(t.item(`USER#${USER}`, `VERIFY#${A}`), undefined, "the code goes once entered");
  // Registered again, it is only seen again: no code, nothing counted.
  t.advance(5 * MINUTE);
  const again = await device.register({ appVersion: "1.5.0" });
  assert.deepEqual([again.statusCode, body(again).device.status, body(again).device.appVersion, body(again).device.lastSeenAt], [200, "ACTIVE", "1.5.0", "2026-10-14T12:05:00Z"]);
  assert.equal(t.sent.length, 1);
  assert.equal(t.item(`USER#${USER}`, "ACCOUNT")?.activeDevices, 1);
});

test("Starter allows 1 device and refuses a second; Pro allows 2 and refuses a third", async () => {
  const starter = await setUp("starter");
  await starter.activate(A, KEY_A);
  const second = await starter.as(B, KEY_B).register();
  assert.deepEqual([second.statusCode, body(second)], [409, { error: "device_limit_reached", maxDevices: 1 }]);
  assert.equal(starter.sent.length, 1, "no code is sent for a device that can't be one");
  assert.equal(starter.item(`USER#${USER}`, `DEVICE#${B}`), undefined);

  const pro = await setUp("pro");
  await pro.activate(A, KEY_A);
  await pro.activate(B, KEY_B);
  const third = await pro.as(C, KEY_C).register();
  assert.deepEqual([third.statusCode, body(third)], [409, { error: "device_limit_reached", maxDevices: 2 }]);
  // An account's own override counts over its plan's.
  pro.put(`USER#${USER}`, "ENTITLEMENTS", { maxDevices: 3, reason: "a third laptop" });
  assert.equal((await pro.as(C, KEY_C).register()).statusCode, 202);
});

test("a device waiting on its code counts against the plan's, and its open code stands until another is asked for", async () => {
  const t = await setUp("starter");
  await t.as(A, KEY_A).register();
  assert.equal((await t.as(B, KEY_B).register()).statusCode, 409, "the pending device holds Starter's one");
  t.advance(2 * MINUTE);
  const again = await t.as(A, KEY_A).register();
  assert.deepEqual([again.statusCode, body(again).codeExpiresAt], [202, "2026-10-14T12:10:00Z"]);
  assert.equal(t.sent.length, 1, "registering again keeps the open code: the app asks at every start");
  const resent = await t.as(A, KEY_A).register({ resend: true });
  assert.deepEqual([resent.statusCode, body(resent).codeExpiresAt], [202, "2026-10-14T12:12:00Z"]);
  assert.equal(t.sent.length, 2);
  // The first code is over: the new one replaced it.
  assert.equal((await t.as(A, KEY_A).register({ code: t.sent[0]?.code === t.sent[1]?.code ? "999999" : t.sent[0]?.code })).statusCode, 400);
  assert.equal((await t.as(A, KEY_A).register({ code: t.sent[1]?.code })).statusCode, 200);
});

test("a code lasts 10 minutes and takes 5 wrong tries; then a new one is sent", async () => {
  const t = await setUp();
  const device = t.as(A, KEY_A);
  await device.register();
  const code = t.sent[0]?.code ?? "";
  t.advance(10 * MINUTE);
  const expired = await device.register({ code });
  assert.deepEqual([expired.statusCode, body(expired).error], [410, "code_expired"]);
  // Without a code, an expired one is replaced by a new one.
  const fresh = await device.register();
  assert.equal(fresh.statusCode, 202);
  assert.equal(t.sent.length, 2);
  const wrong = t.sent[1]?.code === "123456" ? "654321" : "123456";
  for (let left = 4; left >= 0; left--) assert.deepEqual(body(await device.register({ code: wrong })), { error: "code_invalid", attemptsLeft: left });
  const exhausted = await device.register({ code: t.sent[1]?.code });
  assert.deepEqual([exhausted.statusCode, body(exhausted).error], [429, "code_attempts_exceeded"], "even the right code, after 5 wrong");
  t.advance(MINUTE);
  assert.equal((await device.register()).statusCode, 202);
  assert.equal((await device.register({ code: t.sent[2]?.code })).statusCode, 200);
  // A code for an installation that was never sent one.
  assert.equal((await t.as(B, KEY_B).register({ code: "123456" })).statusCode, 410);
});

test("codes are sent again at most once a minute an installation, and 10 a day an account", async () => {
  const t = await setUp("pro");
  await t.as(A, KEY_A).register();
  const soon = await t.as(A, KEY_A).register({ resend: true });
  assert.deepEqual([soon.statusCode, body(soon)], [429, { error: "code_rate_limited", retryAt: "2026-10-14T12:01:00Z" }]);
  for (let sent = 2; sent <= 10; sent++) {
    t.advance(MINUTE);
    assert.equal((await t.as(A, KEY_A).register({ resend: true })).statusCode, 202, `code ${sent}`);
  }
  t.advance(MINUTE);
  const day = await t.as(A, KEY_A).register({ resend: true });
  assert.deepEqual([day.statusCode, body(day)], [429, { error: "code_rate_limited", retryAt: "2026-10-15T12:00:00Z" }]);
  // Another installation is held to the account's day as well.
  assert.equal((await t.as(B, KEY_B).register()).statusCode, 429);
  assert.equal(t.sent.length, 10);
  t.advance(DAY - 10 * MINUTE);
  assert.equal((await t.as(A, KEY_A).register({ resend: true })).statusCode, 202);
});

test("a code that couldn't be emailed answers 503 code_not_sent with why, and counts against no limit: asked again at once, it is sent", async () => {
  const t = await setUp();
  t.failMail(true);
  const failed = await t.as(A, KEY_A).register();
  assert.equal(failed.statusCode, 503);
  assert.deepEqual([body(failed).error, body(failed).reason], ["code_not_sent", "address_unverified"]);
  // The device waits on a code, with none kept for it, and the account's sends are as they were.
  const record = await t.accounts.record(USER);
  assert.deepEqual([record.devices.map((device) => device.status), record.codes, record.account?.recentCodes], [["PENDING"], [], []]);
  // A day of failed sends holds back none.
  for (let tries = 0; tries < 12; tries++) assert.equal((await t.as(A, KEY_A).register({ resend: true })).statusCode, 503, `try ${tries}`);
  t.failMail(false);
  const sent = await t.as(A, KEY_A).register({ resend: true });
  assert.equal(sent.statusCode, 202, sent.body);
  assert.equal((await t.as(A, KEY_A).register({ code: t.sent[0]?.code })).statusCode, 200);
  assert.deepEqual((await t.accounts.record(USER)).account?.recentCodes, ["2026-10-14T12:00:00Z"]);
});

test("a code not sent for an active device's new sign-in is taken back too, and one sent after it is the one that works", async () => {
  const t = await setUp("pro");
  await t.activate(A, KEY_A);
  t.advance(MINUTE);
  t.failMail(true);
  assert.equal((await t.as(A, KEY_OTHER).register()).statusCode, 503);
  assert.deepEqual((await t.accounts.record(USER)).codes, []);
  t.failMail(false);
  assert.equal((await t.as(A, KEY_OTHER).register()).statusCode, 202);
  assert.equal((await t.as(A, KEY_OTHER).register({ code: t.sent.at(-1)?.code })).statusCode, 200);
});

test("why a send failed, as code_not_sent's reason says it: SES's sandbox refusing the address, SES busy, or anything else", () => {
  assert.equal(sendFailure(Object.assign(new Error("Email address is not verified. The following identities failed the check in region US-EAST-1: sam@example.com"), { name: "MessageRejected" })), "address_unverified");
  assert.equal(sendFailure(Object.assign(new Error("Maximum sending rate exceeded."), { name: "TooManyRequestsException" })), "busy");
  assert.equal(sendFailure(Object.assign(new Error("Daily message quota exceeded"), { name: "LimitExceededException" })), "busy");
  assert.equal(sendFailure(Object.assign(new Error("Email sending is paused"), { name: "SendingPausedException" })), "unavailable");
  assert.equal(sendFailure(Object.assign(new Error("rejected"), { name: "MessageRejected" })), "unavailable");
  assert.equal(sendFailure(new Error("socket hang up")), "unavailable");
  assert.equal(sendFailure(undefined), "unavailable");
});

test("every later route needs an active device: unregistered, pending, and a request without an installation are refused", async () => {
  const t = await setUp("pro");
  const fingerprint = "f".repeat(43);
  assert.deepEqual(body(await t.as(null, KEY_A).claim(fingerprint)).error, "device_unregistered");
  assert.deepEqual(body(await t.as(A, KEY_A).claim(fingerprint)).error, "device_unregistered");
  await t.as(A, KEY_A).register();
  const pending = await t.as(A, KEY_A).claim(fingerprint);
  assert.deepEqual([pending.statusCode, body(pending).error], [403, "device_pending"]);
  await t.as(A, KEY_A).register({ code: t.sent[0]?.code });
  // Active, it needs the session too, which it takes.
  assert.deepEqual(body(await t.as(A, KEY_A).claim(fingerprint)).error, "session_required");
  assert.equal((await t.as(A, KEY_A).lease()).statusCode, 200);
  assert.equal((await t.as(A, KEY_A).claim(fingerprint)).statusCode, 200);
  // And a route made with checkedAccount needs one by default, and the session.
  let ran = 0;
  const later = route(checkedAccount(() => t.accounts, () => (ran++, json(200, {})), { now: t.now }));
  assert.equal((await later(signedIn("GET /sites", { sub: USER, token_use: "access", device_key: KEY_B }, { headers: { "x-installation-id": B } }))).statusCode, 403);
  assert.equal((await later(signedIn("GET /sites", { sub: USER, token_use: "access", device_key: KEY_A }, { headers: { "x-installation-id": A } }))).statusCode, 200);
  assert.equal(ran, 1);
});

test("the device routes come after the account's checks: an expired account registers nothing", async () => {
  const t = await setUp();
  t.put(`USER#${USER}`, "SUBSCRIPTION", { status: "EXPIRED", plan: "starter" });
  const response = await t.as(A, KEY_A).register();
  assert.deepEqual([response.statusCode, body(response)], [403, { error: "account_expired", reason: "subscription_ended" }]);
  assert.equal(t.sent.length, 0);
});

test("removing a device signs it out: every route refuses its sign-in, GET /me says REMOVED, and Cognito forgets its device", async () => {
  const t = await setUp("pro");
  const a = await t.activate(A, KEY_A);
  const b = await t.activate(B, KEY_B);
  const removal = await a.remove(B);
  assert.equal(removal.statusCode, 200);
  assert.deepEqual(body(removal), { device: { installationId: B, status: "REMOVED", ...DETAILS, registeredAt: "2026-10-14T12:00:00Z", verifiedAt: "2026-10-14T12:00:00Z", lastSeenAt: "2026-10-14T12:00:00Z", removedAt: "2026-10-14T12:00:00Z" }, swapsLeft: 1 });
  assert.deepEqual(t.forgotten, [{ username: USER, deviceKey: KEY_B }]);
  const account = t.item(`USER#${USER}`, "ACCOUNT");
  assert.deepEqual([account?.activeDevices, account?.recentSwaps], [1, ["2026-10-14T12:00:00Z"]]);
  // B's next request, whichever it is.
  for (const refused of [await b.claim("f".repeat(43)), await b.list(), await b.register(), await b.remove(A)]) assert.deepEqual([refused.statusCode, body(refused).error], [403, "device_removed"]);
  assert.deepEqual(body(await b.me()).device, { status: "REMOVED", swapsLeft: 1 });
  // GET /devices no longer lists it.
  assert.deepEqual(body(await a.list()).devices.map((d: { installationId: string }) => d.installationId), [A]);
  // Signed in anew there (another Cognito device), it may register again, with a code of its own.
  const anew = t.as(B, KEY_OTHER);
  assert.deepEqual(body(await anew.me()).device.status, "UNREGISTERED");
  assert.equal((await anew.register()).statusCode, 202);
  assert.equal((await anew.register({ code: t.sent.at(-1)?.code })).statusCode, 200);
  assert.equal(t.item(`USER#${USER}`, "ACCOUNT")?.activeDevices, 2);
});

test("an active device's removals are the plan's swaps: the third in 30 days is refused, with when the next frees up", async () => {
  const t = await setUp("pro");
  const a = await t.activate(A, KEY_A);
  await t.activate(B, KEY_B);
  assert.equal((await a.remove(B)).statusCode, 200);
  t.advance(DAY);
  await t.activate(C, KEY_C);
  const second = await a.remove(C);
  assert.deepEqual([second.statusCode, body(second).swapsLeft], [200, 0]);
  t.advance(DAY);
  await t.activate(B, KEY_OTHER);
  const third = await a.remove(B);
  assert.deepEqual([third.statusCode, body(third)], [409, { error: "swap_limit_reached", nextSwapAt: "2026-11-13T12:00:00Z" }]);
  assert.equal(t.item(`USER#${USER}`, `DEVICE#${B}`)?.status, "ACTIVE");
  assert.deepEqual(body(await a.list()).limits, { maxDevices: 2, used: 2, swapsPer30Days: 2, swapsLeft: 0, nextSwapAt: "2026-11-13T12:00:00Z" });
  t.advance(28 * DAY);
  assert.equal((await a.remove(B)).statusCode, 200, "30 days after the first");
});

test("removing a pending device uses no swap, and signs out the sign-in that registered it; a removed one again changes nothing", async () => {
  const t = await setUp("pro");
  const a = await t.activate(A, KEY_A);
  const b = t.as(B, KEY_B);
  await b.register();
  const removal = await a.remove(B);
  assert.deepEqual([removal.statusCode, body(removal).swapsLeft], [200, 2]);
  assert.deepEqual(t.forgotten, [{ username: USER, deviceKey: KEY_B }]);
  assert.equal(t.item(`USER#${USER}`, `VERIFY#${B}`), undefined, "its code goes too");
  assert.deepEqual(body(await b.register({ code: t.sent.at(-1)?.code })).error, "device_removed");
  const again = await a.remove(B);
  assert.deepEqual([again.statusCode, body(again).device.status, body(again).swapsLeft], [200, "REMOVED", 2]);
  assert.deepEqual(t.item(`USER#${USER}`, "ACCOUNT")?.recentSwaps, []);
  assert.equal(t.item(`USER#${USER}`, "ACCOUNT")?.activeDevices, 1);
  const missing = await a.remove(C);
  assert.deepEqual([missing.statusCode, body(missing)], [404, { error: "device_not_found" }]);
  assert.deepEqual(body(await a.remove("not-an-installation")), { error: "device_not_found" });
});

test("an installation id copied to another computer is that computer's own sign-in: it must enter a code, which signs the first one out", async () => {
  const t = await setUp("starter");
  await t.activate(A, KEY_A);
  await t.as(A, KEY_A).lease();
  const copy = t.as(A, KEY_OTHER);
  assert.deepEqual(body(await copy.claim("f".repeat(43))).error, "device_pending");
  assert.deepEqual(body(await copy.me()).device.status, "PENDING");
  const asked = await copy.register();
  assert.equal(asked.statusCode, 202);
  assert.equal(t.item(`USER#${USER}`, "ACCOUNT")?.activeDevices, 1, "the same device: no other of the plan's is taken");
  // Until the code is entered, the first computer goes on.
  assert.equal((await t.as(A, KEY_A).claim("f".repeat(43))).statusCode, 200);
  assert.equal((await copy.register({ code: t.sent.at(-1)?.code })).statusCode, 200);
  assert.deepEqual(t.forgotten, [{ username: USER, deviceKey: KEY_A }]);
  assert.deepEqual(body(await t.as(A, KEY_A).claim("e".repeat(43))).error, "device_pending");
  assert.equal(t.item(`USER#${USER}`, `DEVICE#${A}`)?.cognitoDeviceKey, KEY_OTHER);
});

test("two installations registering at once on Starter: the plan's limit is the write's condition, so only one gets in", async () => {
  const t = await setUp("starter");
  let raced = false;
  t.before.write = (name) => {
    // A's registration is about to be written: B's, read at the same moment, is written first.
    if (name !== "registerDevice" || raced) return;
    raced = true;
    t.put(`USER#${USER}`, `DEVICE#${B}`, { installationId: B, status: "PENDING", cognitoDeviceKey: KEY_B });
    t.put(`USER#${USER}`, "ACCOUNT", { activeDevices: 1, version: Number(t.item(`USER#${USER}`, "ACCOUNT")?.version) + 1 });
  };
  const response = await t.as(A, KEY_A).register();
  assert.deepEqual([response.statusCode, body(response)], [409, { error: "device_limit_reached", maxDevices: 1 }]);
  assert.equal(t.item(`USER#${USER}`, `DEVICE#${A}`), undefined);
  assert.equal(t.sent.length, 0);
});

test("a registration's body is checked: the platform, version and label it takes, and a code of 6 digits", async () => {
  const t = await setUp();
  for (const bad of [{ platform: "Mac OS" }, { appVersion: "" }, { label: 7 }, { code: "12345" }, { code: 123456 }, { resend: "yes" }]) {
    const response = await t.as(A, KEY_A).register(bad);
    assert.equal(response.statusCode, 400, JSON.stringify(bad));
  }
  assert.equal((await t.as(A, null).register()).statusCode, 400, "a sign-in without a Cognito device");
  assert.equal((await t.as(null, KEY_A).register()).statusCode, 400, "no installation id");
  const labelled = await t.as(A, KEY_A).register({ label: `  Sam\u0007's\nMac ${"x".repeat(80)}` });
  assert.equal(labelled.statusCode, 202);
  assert.equal(t.item(`USER#${USER}`, `DEVICE#${A}`)?.label, `Sam'sMac ${"x".repeat(55)}`);
});

test("GET /devices lists the account's devices in use or waiting, this one marked, and what the plan allows", async () => {
  const t = await setUp("pro");
  await t.activate(A, KEY_A);
  t.advance(MINUTE);
  await t.as(B, KEY_B).register({ label: "Work PC", platform: "win32" });
  const listed = body(await t.as(B, KEY_B).list());
  assert.deepEqual(
    listed.devices.map((d: Record<string, unknown>) => [d.installationId, d.status, d.label, d.platform, d.current]),
    [
      [A, "ACTIVE", "Sam's MacBook", "darwin", false],
      [B, "PENDING", "Work PC", "win32", true],
    ],
  );
  assert.deepEqual(listed.limits, { maxDevices: 2, used: 2, swapsPer30Days: 2, swapsLeft: 2, nextSwapAt: null });
});

test("GET /me says how the installation stands and the swaps left, and makes the account's profile salt once", async () => {
  const t = await setUp("pro");
  const first = body(await t.as(A, KEY_A).me());
  assert.deepEqual(first.device, { status: "UNREGISTERED", swapsLeft: 2 });
  assert.match(first.profiles.salt, /^[A-Za-z0-9_-]{22}$/);
  assert.deepEqual([first.profiles.used, first.profiles.max], [0, 2]);
  await t.activate(A, KEY_A);
  const second = body(await t.as(A, KEY_A).me());
  assert.deepEqual(second.device, { status: "ACTIVE", swapsLeft: 2 });
  assert.equal(second.profiles.salt, first.profiles.salt, "the same salt every time");
  assert.equal(t.item(`USER#${USER}`, "ACCOUNT")?.profileSalt, first.profiles.salt);
  assert.equal(body(await t.as(null, KEY_A).me()).device, undefined, "without an installation, no device");
  // Before the terms are accepted, no salt is made.
  const fresh = memoryAccounts();
  const before = body(await meHandler(() => fresh.accounts, { computerKey: async () => "k", log: quiet })(signedIn("GET /me", { sub: "new", token_use: "access" })));
  assert.equal(before.profiles, undefined);
  assert.deepEqual(fresh.keys(), []);
});

test("the helpers: masked emails, swaps and code times at their boundaries", () => {
  assert.equal(maskedEmail("sam@example.com"), "s•••@example.com");
  assert.equal(maskedEmail("x"), "•••");
  const now = new Date("2026-10-14T12:00:00Z");
  assert.deepEqual(swapsLeft({ recentSwaps: ["2026-09-14T12:00:00Z", "2026-09-14T12:00:01Z", "nonsense"] }, 2, now), { left: 1, nextSwapAt: null }, "30 days to the second falls out");
  assert.deepEqual(swapsLeft({ recentSwaps: ["2026-10-01T00:00:00Z", "2026-10-10T00:00:00Z", "2026-10-12T00:00:00Z"] }, 2, now), { left: 0, nextSwapAt: "2026-11-09T00:00:00Z" });
  assert.deepEqual(swapsLeft(null, 0, now), { left: 0, nextSwapAt: null });
  assert.equal(nextCodeAt({ account: null, codes: [] }, A, now), null);
  assert.equal(standingOf({ devices: [] }, { installationId: null, deviceKey: KEY_A }), null);
  assert.equal(standingOf({ devices: [{ installationId: A, status: "REMOVED" }] }, { installationId: A, deviceKey: null }), "REMOVED");
  assert.equal(standingOf({ devices: [{ installationId: A, status: "REMOVED" }] }, { installationId: A, deviceKey: KEY_A }), "UNREGISTERED");
});

test("the code's email names the code, how long it lasts and the platform, and nothing the app sent", () => {
  const { subject, text } = deviceCodeEmail("481503", "win32");
  assert.equal(subject, "Your OneProfile code: 481503");
  assert.match(text, /\(Windows\) is 481503\./);
  assert.match(text, /within 10 minutes/);
  assert.match(deviceCodeEmail("481503", "<a href=x>").text, /\(a computer\)/);
});

test("the owner's account has no computer, removal or people limits, but each computer still needs its emailed code", async () => {
  const t = await setUp("starter");
  const installations = [A, B, C, "3e8d7b0a-6f4a-4b5c-8dbe-af9a8b7c6d5e"];
  const keys = [KEY_A, KEY_B, KEY_C, KEY_OTHER];
  const devices = [];
  for (const [i, installation] of installations.entries()) devices.push(await t.activate(installation, keys[i]!, true));
  assert.equal(t.sent.length, 4, "a code for each, as for anyone");
  assert.equal(t.item(`USER#${USER}`, "ACCOUNT")?.activeDevices, 4, "still counted");
  const listed = body(await devices[0]!.list());
  assert.equal(listed.devices.length, 4);
  assert.deepEqual(listed.limits, { maxDevices: null, used: 4, swapsPer30Days: null, swapsLeft: null, nextSwapAt: null });
  // Removing three in a row, more than any plan's month of removals.
  for (const target of [B, C, installations[3]!]) {
    const removed = await devices[0]!.remove(target);
    assert.deepEqual([removed.statusCode, body(removed).swapsLeft], [200, null], removed.body);
  }
  // Three people, more than any plan's, from the computer holding the session, as anyone's.
  assert.equal((await devices[0]!.lease()).statusCode, 200);
  for (const [i, fingerprint] of ["P".repeat(43), "Q".repeat(43), "R".repeat(43)].entries()) {
    const claimed = await devices[0]!.claim(fingerprint);
    assert.equal(claimed.statusCode, 200, claimed.body);
    assert.deepEqual(body(claimed).profiles, { used: i + 1, max: null });
  }
  // A password alone is still not enough: a computer of the owner's waiting on its code may do nothing.
  const waiting = t.as("4f9e8c1b-7a5b-4c6d-9ecf-ba0b9c8d7e6f", "us-east-1_eeeeeeee-0000-4000-8000-000000000005", true);
  assert.equal((await waiting.register()).statusCode, 202);
  assert.equal(body(await waiting.claim("S".repeat(43))).error, "device_pending");
  // The same account without the owner's group is held to its plan again: Starter's 1 computer, at once.
  assert.equal(body(await t.as(A, KEY_A).list()).limits.maxDevices, 1);
  assert.equal(body(await t.as("5a0f9d2c-8b6c-4d7e-afd0-cb1c0d9e8f7a", "us-east-1_ffffffff-0000-4000-8000-000000000006").register()).error, "device_limit_reached");
});
