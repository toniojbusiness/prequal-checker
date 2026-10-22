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
import type { DeviceItem } from "../src/lib/accounts.ts";
import { computerKeyOf } from "../src/lib/computers.ts";
import { activeOn, computerOf, duplicatesOf, standingOf, swapsLeft } from "../src/lib/devices.ts";
import { json, route } from "../src/lib/http.ts";
import { logger } from "../src/lib/log.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { signedIn } from "./events.ts";

// The account's devices (docs/api-contract.md, the devices routes): registering within the plan's
// limit, with the password's sign-in alone, the swaps, removing a device signing it out, and the
// device check every later route makes.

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

/** An account with the current terms accepted and `plan`'s subscription, the routes over it, and the Cognito devices they forgot. */
async function setUp(plan: "run" | "pro" = "run") {
  const memory = memoryAccounts();
  await memory.accounts.acceptTerms(USER, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
  memory.put(`USER#${USER}`, "SUBSCRIPTION", { status: "ACTIVE", plan });
  let clock = new Date("2026-10-14T12:00:00Z");
  const forgotten: Array<{ username: string; deviceKey: string }> = [];
  const options: DeviceRouteOptions = {
    now: () => clock,
    secret: async () => "backend-secret-of-the-tests-0123456789",
    users: { forgetDevice: async (username, deviceKey) => void forgotten.push({ username, deviceKey }) },
    log: quiet,
  };
  const register = registerHandler(() => memory.accounts, options);
  const list = listHandler(() => memory.accounts, () => clock);
  const remove = removeHandler(() => memory.accounts, options);
  const claim = claimHandler(() => memory.accounts, options);
  const lease = leaseHandler(() => memory.accounts, options);
  const me = meHandler(() => memory.accounts, { now: () => clock, computerKey: async () => "k", log: quiet });
  const from = (installation: string | null, deviceKey: string | null, owner = false, machine?: string) => ({
    claims: { sub: USER, token_use: "access", username: USER, ...(deviceKey ? { device_key: deviceKey } : {}), ...(owner ? { "cognito:groups": "[owners]" } : {}) },
    headers: { ...(installation ? { "x-installation-id": installation } : {}), ...(machine ? { "x-machine-key": machine } : {}) } as Record<string, string>,
  });
  /**
   * The routes as `installation` asks them, from the sign-in on `deviceKey`: the owner's account's,
   * if `owner` (its token's group); from the computer whose machine key is `machine`, if given.
   */
  const as = (installation: string | null, deviceKey: string | null, owner = false, machine?: string) => {
    const { claims, headers } = from(installation, deviceKey, owner, machine);
    return {
      register: (more: Record<string, unknown> = {}) => register(signedIn("POST /devices/register", claims, { headers, body: JSON.stringify({ ...DETAILS, ...more }) })),
      list: () => list(signedIn("GET /devices", claims, { headers })),
      remove: (target: string) => remove({ ...signedIn("DELETE /devices/{installationId}", claims, { headers }), pathParameters: { installationId: target } }),
      claim: (fingerprint: string) => claim(signedIn("POST /profiles/claim", claims, { headers, body: JSON.stringify({ fingerprint, profile: "p".repeat(22) }) })),
      lease: () => lease(signedIn("POST /sessions/lease", claims, { headers, body: "{}" })),
      me: () => me(signedIn("GET /me", claims, { headers })),
    };
  };
  /** Registers `installation` from the sign-in on `deviceKey` (on the computer `machine`, if given): an ACTIVE device. */
  const activate = async (installation: string, deviceKey: string, owner = false, machine?: string) => {
    const device = as(installation, deviceKey, owner, machine);
    const registered = await device.register();
    assert.equal(registered.statusCode, 200, registered.body);
    return device;
  };
  return {
    ...memory,
    forgotten,
    as,
    activate,
    advance: (ms: number) => void (clock = new Date(clock.getTime() + ms)),
    now: () => clock,
  };
}

const MINUTE = 60_000;
const DAY = 86_400_000;

test("a new installation registers as ACTIVE at once within the plan's devices, bound to the sign-in that registered it, with no code", async () => {
  const t = await setUp("run");
  const response = await t.as(A, KEY_A).register();
  assert.equal(response.statusCode, 200);
  assert.deepEqual(body(response), { device: { installationId: A, status: "ACTIVE", ...DETAILS, registeredAt: "2026-10-14T12:00:00Z", verifiedAt: "2026-10-14T12:00:00Z", lastSeenAt: "2026-10-14T12:00:00Z" } });
  assert.deepEqual(t.item(`USER#${USER}`, `DEVICE#${A}`), {
    GSI1PK: `INSTALLATION#${A}`,
    GSI1SK: `USER#${USER}`,
    installationId: A,
    status: "ACTIVE",
    ...DETAILS,
    registeredAt: "2026-10-14T12:00:00Z",
    verifiedAt: "2026-10-14T12:00:00Z",
    lastSeenAt: "2026-10-14T12:00:00Z",
    cognitoDeviceKey: KEY_A,
  });
  assert.equal(t.item(`USER#${USER}`, "ACCOUNT")?.activeDevices, 1);
  assert.ok(!t.keys().some((k) => /VERIFY#|TAKEOVER#/.test(k)), "no code is kept, as none is sent");
  // Registered again, it is only seen again: nothing counted.
  t.advance(5 * MINUTE);
  const again = await t.as(A, KEY_A).register({ appVersion: "1.5.0" });
  assert.deepEqual([again.statusCode, body(again).device.status, body(again).device.appVersion, body(again).device.lastSeenAt], [200, "ACTIVE", "1.5.0", "2026-10-14T12:05:00Z"]);
  assert.equal(t.item(`USER#${USER}`, "ACCOUNT")?.activeDevices, 1);
});

test("Run allows 1 device and refuses a second; Pro allows 2 and refuses a third", async () => {
  const run = await setUp("run");
  await run.activate(A, KEY_A);
  const second = await run.as(B, KEY_B).register();
  assert.deepEqual([second.statusCode, body(second)], [409, { error: "device_limit_reached", maxDevices: 1 }]);
  assert.equal(run.item(`USER#${USER}`, `DEVICE#${B}`), undefined);

  const pro = await setUp("pro");
  await pro.activate(A, KEY_A);
  await pro.activate(B, KEY_B);
  const third = await pro.as(C, KEY_C).register();
  assert.deepEqual([third.statusCode, body(third)], [409, { error: "device_limit_reached", maxDevices: 2 }]);
  // An account's own override counts over its plan's.
  pro.put(`USER#${USER}`, "ENTITLEMENTS", { maxDevices: 3, reason: "a third laptop" });
  assert.equal((await pro.as(C, KEY_C).register()).statusCode, 200);
});

test("every later route needs an active device: unregistered, and a request without an installation, are refused", async () => {
  const t = await setUp("pro");
  const fingerprint = "f".repeat(43);
  assert.deepEqual(body(await t.as(null, KEY_A).claim(fingerprint)).error, "device_unregistered");
  assert.deepEqual(body(await t.as(A, KEY_A).claim(fingerprint)).error, "device_unregistered");
  await t.as(A, KEY_A).register();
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
  t.put(`USER#${USER}`, "SUBSCRIPTION", { status: "EXPIRED", plan: "run" });
  const response = await t.as(A, KEY_A).register();
  assert.deepEqual([response.statusCode, body(response)], [403, { error: "account_expired", reason: "subscription_ended" }]);
  assert.equal(t.item(`USER#${USER}`, `DEVICE#${A}`), undefined);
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
  // Signed in anew there (another Cognito device), it may register again, within the plan's.
  const anew = t.as(B, KEY_OTHER);
  assert.deepEqual(body(await anew.me()).device.status, "UNREGISTERED");
  assert.equal((await anew.register()).statusCode, 200);
  assert.equal(t.item(`USER#${USER}`, `DEVICE#${B}`)?.cognitoDeviceKey, KEY_OTHER);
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

test("a PENDING device left from before codes were dropped holds one of the plan's: registering it again activates it, and removing it uses no swap", async () => {
  const t = await setUp("run");
  const left = { installationId: B, status: "PENDING", ...DETAILS, registeredAt: "2026-10-01T00:00:00Z", lastSeenAt: "2026-10-01T00:00:00Z", cognitoDeviceKey: KEY_B };
  t.put(`USER#${USER}`, `DEVICE#${B}`, left);
  t.put(`USER#${USER}`, "ACCOUNT", { activeDevices: 1 });
  // A leftover code item is no part of the record.
  t.put(`USER#${USER}`, `VERIFY#${B}`, { codeHash: "x", attempts: 0, sentAt: "2026-10-01T00:00:00Z", expiresAt: 0 });
  assert.equal(body(await t.as(B, KEY_B).me()).device.status, "UNREGISTERED");
  assert.deepEqual(body(await t.as(B, KEY_B).claim("f".repeat(43))).error, "device_unregistered");
  // Another installation is refused: Run's one is held.
  assert.equal(body(await t.as(A, KEY_A).register()).error, "device_limit_reached");
  const activated = await t.as(B, KEY_B).register();
  assert.deepEqual([activated.statusCode, body(activated).device.status], [200, "ACTIVE"]);
  assert.equal(t.item(`USER#${USER}`, "ACCOUNT")?.activeDevices, 1, "no other of the plan's is taken");
  assert.deepEqual(t.forgotten, [], "the same sign-in: nothing to forget");

  const again = await setUp("pro");
  const a = await again.activate(A, KEY_A);
  again.put(`USER#${USER}`, `DEVICE#${B}`, left);
  again.put(`USER#${USER}`, "ACCOUNT", { activeDevices: 2 });
  const removal = await a.remove(B);
  assert.deepEqual([removal.statusCode, body(removal).swapsLeft], [200, 2]);
  assert.deepEqual(again.forgotten, [{ username: USER, deviceKey: KEY_B }]);
  assert.deepEqual(again.item(`USER#${USER}`, "ACCOUNT")?.recentSwaps, []);
  assert.equal(again.item(`USER#${USER}`, "ACCOUNT")?.activeDevices, 1);
});

test("removing a removed device again changes nothing, and an unknown one is not found", async () => {
  const t = await setUp("pro");
  const a = await t.activate(A, KEY_A);
  await t.activate(B, KEY_B);
  assert.equal((await a.remove(B)).statusCode, 200);
  const again = await a.remove(B);
  assert.deepEqual([again.statusCode, body(again).device.status, body(again).swapsLeft], [200, "REMOVED", 1]);
  assert.deepEqual(t.item(`USER#${USER}`, "ACCOUNT")?.recentSwaps, ["2026-10-14T12:00:00Z"]);
  const missing = await a.remove(C);
  assert.deepEqual([missing.statusCode, body(missing)], [404, { error: "device_not_found" }]);
  assert.deepEqual(body(await a.remove("not-an-installation")), { error: "device_not_found" });
});

test("an installation id copied to another computer is that computer's own sign-in: registering takes the device, and signs the first one out", async () => {
  const t = await setUp("run");
  await t.activate(A, KEY_A);
  await t.as(A, KEY_A).lease();
  const copy = t.as(A, KEY_OTHER);
  assert.deepEqual(body(await copy.claim("f".repeat(43))).error, "device_unregistered");
  assert.deepEqual(body(await copy.me()).device.status, "UNREGISTERED");
  // Until it registers, the first computer goes on.
  assert.equal((await t.as(A, KEY_A).claim("f".repeat(43))).statusCode, 200);
  const taken = await copy.register();
  assert.deepEqual([taken.statusCode, body(taken).device.status], [200, "ACTIVE"]);
  assert.equal(t.item(`USER#${USER}`, "ACCOUNT")?.activeDevices, 1, "the same device: no other of the plan's is taken");
  assert.deepEqual(t.forgotten, [{ username: USER, deviceKey: KEY_A }]);
  assert.deepEqual(body(await t.as(A, KEY_A).claim("e".repeat(43))).error, "device_unregistered");
  assert.equal(t.item(`USER#${USER}`, `DEVICE#${A}`)?.cognitoDeviceKey, KEY_OTHER);
});

test("two installations registering at once on Run: the plan's limit is the write's condition, so only one gets in", async () => {
  const t = await setUp("run");
  let raced = false;
  t.before.write = (name) => {
    // A's registration is about to be written: B's, read at the same moment, is written first.
    if (name !== "registerDevice" || raced) return;
    raced = true;
    t.put(`USER#${USER}`, `DEVICE#${B}`, { installationId: B, status: "ACTIVE", cognitoDeviceKey: KEY_B });
    t.put(`USER#${USER}`, "ACCOUNT", { activeDevices: 1, version: Number(t.item(`USER#${USER}`, "ACCOUNT")?.version) + 1 });
  };
  const response = await t.as(A, KEY_A).register();
  assert.deepEqual([response.statusCode, body(response)], [409, { error: "device_limit_reached", maxDevices: 1 }]);
  assert.equal(t.item(`USER#${USER}`, `DEVICE#${A}`), undefined);
});

test("a registration's body is checked: the platform, version and label it takes", async () => {
  const t = await setUp();
  for (const bad of [{ platform: "Mac OS" }, { appVersion: "" }, { label: 7 }]) {
    const response = await t.as(A, KEY_A).register(bad);
    assert.equal(response.statusCode, 400, JSON.stringify(bad));
  }
  assert.equal((await t.as(A, null).register()).statusCode, 400, "a sign-in without a Cognito device");
  assert.equal((await t.as(null, KEY_A).register()).statusCode, 400, "no installation id");
  const labelled = await t.as(A, KEY_A).register({ label: `  Sam\u0007's\nMac ${"x".repeat(80)}` });
  assert.equal(labelled.statusCode, 200);
  assert.equal(t.item(`USER#${USER}`, `DEVICE#${A}`)?.label, `Sam'sMac ${"x".repeat(55)}`);
});

test("GET /devices lists the account's devices, this one marked, and what the plan allows", async () => {
  const t = await setUp("pro");
  await t.activate(A, KEY_A);
  t.advance(MINUTE);
  await t.as(B, KEY_B).register({ label: "Work PC", platform: "win32" });
  const listed = body(await t.as(B, KEY_B).list());
  assert.deepEqual(
    listed.devices.map((d: Record<string, unknown>) => [d.installationId, d.status, d.label, d.platform, d.current]),
    [
      [A, "ACTIVE", "Sam's MacBook", "darwin", false],
      [B, "ACTIVE", "Work PC", "win32", true],
    ],
  );
  assert.deepEqual(listed.limits, { maxDevices: 2, used: 2, swapsPer30Days: 2, swapsLeft: 2, nextSwapAt: null });
});

test("GET /me says how the installation stands and the swaps left, and makes the account's profile salt once", async () => {
  const t = await setUp("pro");
  const first = body(await t.as(A, KEY_A).me());
  assert.deepEqual(first.device, { status: "UNREGISTERED", swapsLeft: 2 });
  assert.match(first.profiles.salt, /^[A-Za-z0-9_-]{22}$/);
  assert.deepEqual([first.profiles.used, first.profiles.max], [0, null]);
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

test("the helpers: swaps at their boundaries, and how an installation stands", () => {
  const now = new Date("2026-10-14T12:00:00Z");
  assert.deepEqual(swapsLeft({ recentSwaps: ["2026-09-14T12:00:00Z", "2026-09-14T12:00:01Z", "nonsense"] }, 2, now), { left: 1, nextSwapAt: null }, "30 days to the second falls out");
  assert.deepEqual(swapsLeft({ recentSwaps: ["2026-10-01T00:00:00Z", "2026-10-10T00:00:00Z", "2026-10-12T00:00:00Z"] }, 2, now), { left: 0, nextSwapAt: "2026-11-09T00:00:00Z" });
  assert.deepEqual(swapsLeft(null, 0, now), { left: 0, nextSwapAt: null });
  assert.equal(standingOf({ devices: [] }, { installationId: null, deviceKey: KEY_A }), null);
  assert.equal(standingOf({ devices: [{ installationId: A, status: "REMOVED" }] }, { installationId: A, deviceKey: null }), "REMOVED");
  assert.equal(standingOf({ devices: [{ installationId: A, status: "REMOVED" }] }, { installationId: A, deviceKey: KEY_A }), "UNREGISTERED");
  assert.equal(standingOf({ devices: [{ installationId: A, status: "ACTIVE", cognitoDeviceKey: KEY_A }] }, { installationId: A, deviceKey: KEY_A }), "ACTIVE");
  assert.equal(standingOf({ devices: [{ installationId: A, status: "ACTIVE", cognitoDeviceKey: KEY_A }] }, { installationId: A, deviceKey: KEY_B }), "UNREGISTERED");
  assert.equal(standingOf({ devices: [{ installationId: A, status: "PENDING", cognitoDeviceKey: KEY_A }] }, { installationId: A, deviceKey: KEY_A }), "UNREGISTERED");
});

test("the owner's account has no computer, removal or people limits, but each computer must still be registered", async () => {
  const t = await setUp("run");
  const installations = [A, B, C, "3e8d7b0a-6f4a-4b5c-8dbe-af9a8b7c6d5e"];
  const keys = [KEY_A, KEY_B, KEY_C, KEY_OTHER];
  const devices = [];
  for (const [i, installation] of installations.entries()) devices.push(await t.activate(installation, keys[i]!, true));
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
    assert.deepEqual(body(claimed).profiles, { used: i + 1, max: null, swapsLeft: null, swapsPer30Days: null });
  }
  // A token alone is still not enough: a computer of the owner's not registered may do nothing.
  const unregistered = t.as("4f9e8c1b-7a5b-4c6d-9ecf-ba0b9c8d7e6f", "us-east-1_eeeeeeee-0000-4000-8000-000000000005", true);
  assert.equal(body(await unregistered.claim("S".repeat(43))).error, "device_unregistered");
  // The same account without the owner's group is held to its plan again: Run's 1 computer, at once.
  assert.equal(body(await t.as(A, KEY_A).list()).limits.maxDevices, 1);
  assert.equal(body(await t.as("5a0f9d2c-8b6c-4d7e-afd0-cb1c0d9e8f7a", "us-east-1_ffffffff-0000-4000-8000-000000000006").register()).error, "device_limit_reached");
});

// One computer, one of the plan's devices: an installation new to the account on a computer one of
// its active devices is on (the app installed again, or its data deleted) replaces that device.

/** Machine keys, as the app sends them (X-Machine-Key): two computers'. */
const MACHINE = "m".repeat(43);
const OTHER_MACHINE = "n".repeat(43);
const SECRET = "backend-secret-of-the-tests-0123456789";

test("an installation from a computer already registered replaces its device, in one write: no limit, no swap, the old one signed out", async () => {
  const t = await setUp("run");
  const first = await t.activate(A, KEY_A, false, MACHINE);
  assert.equal((await first.lease()).statusCode, 200);
  assert.equal(t.item(`USER#${USER}`, `DEVICE#${A}`)?.computer, computerKeyOf(MACHINE, SECRET), "the device keeps its computer, keyed with the backend's secret");
  // The app's data deleted on the same computer: a new installation, signed in anew.
  t.advance(DAY);
  const writes: string[] = [];
  t.before.write = (name) => void writes.push(name);
  const again = await t.as(B, KEY_B, false, MACHINE).register();
  assert.equal(again.statusCode, 200, again.body);
  assert.deepEqual(writes.filter((name) => name !== "releaseLease"), ["registerDevice"], "one transaction");
  assert.deepEqual([body(again).device.installationId, body(again).device.status], [B, "ACTIVE"]);
  assert.deepEqual(t.item(`USER#${USER}`, `DEVICE#${A}`)?.status, "REMOVED");
  assert.deepEqual([t.item(`USER#${USER}`, `DEVICE#${A}`)?.removedAt, t.item(`USER#${USER}`, `DEVICE#${A}`)?.replacedBy], ["2026-10-15T12:00:00Z", B]);
  const account = t.item(`USER#${USER}`, "ACCOUNT");
  assert.deepEqual([account?.activeDevices, account?.recentSwaps], [1, undefined], "the computer still holds its one device, and no swap was used");
  // The old one is signed out, as a removal signs it out: Cognito forgets it, and its session is free.
  assert.deepEqual(t.forgotten, [{ username: USER, deviceKey: KEY_A }]);
  assert.equal(t.item(`USER#${USER}`, "LEASE"), undefined);
  assert.equal(body(await first.register()).error, "device_removed");
  // One entry for the computer.
  const listed = body(await t.as(B, KEY_B, false, MACHINE).list());
  assert.deepEqual(listed.devices.map((device: { installationId: string; current: boolean }) => [device.installationId, device.current]), [[B, true]]);
  assert.deepEqual([listed.limits.used, listed.limits.swapsLeft], [1, 2]);
});

test("another computer is refused for the limit as before; so is one where either sends no machine key, or the old device's computer isn't known", async () => {
  const t = await setUp("run");
  await t.activate(A, KEY_A, false, MACHINE);
  for (const machine of [OTHER_MACHINE, undefined]) {
    const response = await t.as(B, KEY_B, false, machine).register();
    assert.deepEqual([response.statusCode, body(response).error], [409, "device_limit_reached"], `machine ${machine}`);
  }
  // A device from before devices kept their computer: today's behaviour.
  const before = await setUp("run");
  await before.activate(A, KEY_A);
  assert.equal(before.item(`USER#${USER}`, `DEVICE#${A}`)?.computer, undefined);
  assert.equal((await before.as(B, KEY_B, false, MACHINE).register()).statusCode, 409);
  assert.equal(before.item(`USER#${USER}`, `DEVICE#${A}`)?.status, "ACTIVE");
});

test("an active device learns its computer as it registers again; one from before is known by the trial it started", async () => {
  const t = await setUp("pro");
  await t.activate(A, KEY_A);
  await t.as(A, KEY_A, false, MACHINE).register();
  assert.equal(t.item(`USER#${USER}`, `DEVICE#${A}`)?.computer, computerKeyOf(MACHINE, SECRET));
  // A device from before, which started the account's trial on its computer: the trial says which computer it is on.
  const trial = await setUp("run");
  await trial.activate(A, KEY_A);
  trial.put(`USER#${USER}`, "TRIAL", { plan: "trial", startedAt: "2026-10-14T00:00:00Z", installationId: A, computer: computerKeyOf(MACHINE, SECRET) });
  const replacing = await trial.as(B, KEY_B, false, MACHINE).register();
  assert.equal(replacing.statusCode, 200, replacing.body);
  assert.equal(trial.item(`USER#${USER}`, `DEVICE#${A}`)?.status, "REMOVED");
  assert.equal(trial.item(`USER#${USER}`, "ACCOUNT")?.activeDevices, 1);
  // Not another installation's trial: B's computer isn't A's.
  const other = await setUp("run");
  await other.activate(A, KEY_A);
  other.put(`USER#${USER}`, "TRIAL", { plan: "trial", startedAt: "2026-10-14T00:00:00Z", installationId: C, computer: computerKeyOf(MACHINE, SECRET) });
  assert.equal((await other.as(B, KEY_B, false, MACHINE).register()).statusCode, 409);
});

test("with the plan's computers all in use, one of them installed again still replaces its own device", async () => {
  const t = await setUp("pro");
  await t.activate(A, KEY_A, false, MACHINE);
  await t.activate(B, KEY_B, false, OTHER_MACHINE);
  assert.equal(body(await t.as(C, KEY_C).register()).error, "device_limit_reached");
  const again = await t.as(C, KEY_C, false, OTHER_MACHINE).register();
  assert.equal(again.statusCode, 200, again.body);
  assert.deepEqual([t.item(`USER#${USER}`, `DEVICE#${A}`)?.status, t.item(`USER#${USER}`, `DEVICE#${B}`)?.status, t.item(`USER#${USER}`, `DEVICE#${C}`)?.status], ["ACTIVE", "REMOVED", "ACTIVE"]);
  assert.equal(t.item(`USER#${USER}`, "ACCOUNT")?.activeDevices, 2);
});

test("a removed installation signed in anew on its computer, now another's, replaces that one", async () => {
  const t = await setUp("pro");
  const first = await t.activate(A, KEY_A, false, MACHINE);
  await t.activate(B, KEY_B, false, OTHER_MACHINE);
  assert.equal((await first.remove(B)).statusCode, 200);
  // B's computer installs the app again (C), then B's old data comes back, signed in anew.
  await t.activate(C, KEY_C, false, OTHER_MACHINE);
  const back = await t.as(B, KEY_OTHER, false, OTHER_MACHINE).register();
  assert.equal(back.statusCode, 200, back.body);
  assert.deepEqual([t.item(`USER#${USER}`, `DEVICE#${B}`)?.status, t.item(`USER#${USER}`, `DEVICE#${C}`)?.status], ["ACTIVE", "REMOVED"]);
  assert.equal(t.item(`USER#${USER}`, "ACCOUNT")?.activeDevices, 2);
});

test("active devices on one computer from before are tidied as any installation registers: the asking one kept, or else the one seen last", async () => {
  const known = computerKeyOf(MACHINE, SECRET);
  /** Pro with A and B active on one computer, A seen last, and the account's count at 2, as two registrations before this left them. */
  const duplicated = async () => {
    const t = await setUp("pro");
    await t.activate(A, KEY_A);
    t.advance(MINUTE);
    await t.activate(B, KEY_B);
    t.put(`USER#${USER}`, `DEVICE#${A}`, { computer: known, lastSeenAt: "2026-10-14T12:05:00Z" });
    t.put(`USER#${USER}`, `DEVICE#${B}`, { computer: known, lastSeenAt: "2026-10-14T12:01:00Z" });
    return t;
  };
  // Another computer registers: the one seen last (A) is kept, B removed, and the new computer fits.
  const t = await duplicated();
  t.advance(MINUTE);
  const other = await t.as(C, KEY_C, false, OTHER_MACHINE).register();
  assert.equal(other.statusCode, 200, other.body);
  assert.deepEqual([t.item(`USER#${USER}`, `DEVICE#${A}`)?.status, t.item(`USER#${USER}`, `DEVICE#${B}`)?.status, t.item(`USER#${USER}`, `DEVICE#${B}`)?.replacedBy], ["ACTIVE", "REMOVED", A]);
  assert.deepEqual([t.item(`USER#${USER}`, "ACCOUNT")?.activeDevices, t.item(`USER#${USER}`, "ACCOUNT")?.recentSwaps], [2, undefined]);
  assert.deepEqual(t.forgotten, [{ username: USER, deviceKey: KEY_B }]);
  // The one seen first checks in: it is the one kept, as it is the one in use.
  const asking = await duplicated();
  const checkIn = await asking.as(B, KEY_B).register();
  assert.equal(checkIn.statusCode, 200, checkIn.body);
  assert.deepEqual([asking.item(`USER#${USER}`, `DEVICE#${A}`)?.status, asking.item(`USER#${USER}`, `DEVICE#${B}`)?.status], ["REMOVED", "ACTIVE"]);
  assert.equal(asking.item(`USER#${USER}`, "ACCOUNT")?.activeDevices, 1);
  assert.deepEqual(body(await asking.as(B, KEY_B).list()).devices.map((device: { installationId: string }) => device.installationId), [B]);
  // An active device checking in from the computer of another one, whose computer it hadn't kept: the other is tidied too.
  const unknown = await setUp("pro");
  await unknown.activate(A, KEY_A);
  await unknown.activate(B, KEY_B, false, MACHINE);
  await unknown.as(A, KEY_A, false, MACHINE).register();
  assert.deepEqual([unknown.item(`USER#${USER}`, `DEVICE#${A}`)?.status, unknown.item(`USER#${USER}`, `DEVICE#${B}`)?.status], ["ACTIVE", "REMOVED"]);
});

test("the helpers: a device's computer, the active ones on a computer, and the duplicates to tidy", () => {
  const device = (installationId: string, more: Partial<DeviceItem> = {}): DeviceItem => ({ installationId, status: "ACTIVE", ...more });
  const record = { trial: { plan: "trial", startedAt: "t", installationId: C, computer: "k" }, devices: [device(A, { computer: "k", lastSeenAt: "2" }), device(B, { computer: "k", lastSeenAt: "3" }), device(C, { lastSeenAt: "1" }), device("d", { computer: "k", status: "REMOVED" })] };
  assert.equal(computerOf(record, device(C)), "k", "by the trial it started");
  assert.equal(computerOf(record, device(A, { computer: "j" }), { installationId: A, computer: "x" }), "x", "the asking one's, from its request");
  assert.equal(computerOf({ trial: null }, device(C)), undefined);
  assert.deepEqual(activeOn(record, "k", B).map((d) => d.installationId), [A, C]);
  assert.deepEqual(activeOn(record, null, B), []);
  assert.deepEqual(duplicatesOf(record, { installationId: "e", computer: null }).map(({ device: d, keptBy }) => [d.installationId, keptBy]), [[A, B], [C, B]]);
  assert.deepEqual(duplicatesOf(record, { installationId: C, computer: "k" }).map(({ device: d, keptBy }) => [d.installationId, keptBy]), [[A, C], [B, C]]);
  assert.deepEqual(duplicatesOf({ trial: null, devices: [device(A, { computer: "k" }), device(B)] }, { installationId: B, computer: null }), []);
});
