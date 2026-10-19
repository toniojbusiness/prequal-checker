import assert from "node:assert/strict";
import { test } from "node:test";
import { cancelHandler } from "../src/handlers/adminTestersCancel.ts";
import { createHandler } from "../src/handlers/adminTestersCreate.ts";
import { listHandler } from "../src/handlers/adminTestersList.ts";
import { listHandler as devicesList } from "../src/handlers/devicesList.ts";
import { meHandler } from "../src/handlers/me.ts";
import { logger } from "../src/lib/log.ts";
import { groupsIn } from "../src/lib/roles.ts";
import { temporaryPassword } from "../src/lib/temporaryPassword.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { type Directory, type DirectorySender, directoryFromEnvironment } from "../src/lib/testers.ts";
import { memoryAccounts } from "./accounts.ts";
import { signedIn } from "./events.ts";

// The owner's testers (docs/api-contract.md, the /admin/testers routes): only the owner's account
// may use them, from a verified computer; each change is recorded; a tester has Pro until its end
// or its cancelling, and nothing after.

const OWNER = "0a000000-0000-4000-8000-00000000000a";
const CUSTOMER = "0c000000-0000-4000-8000-00000000000c";
const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const KEY = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });

/** The user pool's accounts, by email: their ids and whether they signed in (chose their own password); and each temporary password made. */
function pool() {
  const users = new Map<string, { userId: string; signedIn: boolean }>();
  const invites: string[] = [];
  const passwords: string[] = [];
  let next = 1;
  const made = () => {
    const password = `Temp-${passwords.length + 1}-Aa9!xxxxxxxx`;
    passwords.push(password);
    return password;
  };
  const directory: Directory = {
    async invite(email) {
      const found = users.get(email);
      if (found) {
        invites.push(`again ${email}`);
        return { userId: found.userId, created: false, temporaryPassword: null, signedIn: found.signedIn };
      }
      if (email.endsWith("@invalid.example")) throw Object.assign(new Error("Invalid email address format."), { name: "InvalidParameterException" });
      const userId = `7e57e700-0000-4000-8000-${String(next++).padStart(12, "0")}`;
      users.set(email, { userId, signedIn: false });
      invites.push(email);
      return { userId, created: true, temporaryPassword: made(), signedIn: false };
    },
    async describe(userId) {
      for (const [email, user] of users) if (user.userId === userId) return { email, signedIn: user.signedIn };
      return null;
    },
  };
  return { users, invites, passwords, directory };
}

async function setUp() {
  const memory = memoryAccounts();
  const { users, invites, passwords, directory } = pool();
  users.set("owner@example.com", { userId: OWNER, signedIn: true });
  users.set("customer@example.com", { userId: CUSTOMER, signedIn: true });
  for (const userId of [OWNER, CUSTOMER]) {
    await memory.accounts.acceptTerms(userId, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
    memory.put(`USER#${userId}`, `DEVICE#${INSTALLATION}`, { installationId: INSTALLATION, status: "ACTIVE", cognitoDeviceKey: KEY });
    // Holding its session, which every route that does something needs, the owner's routes too.
    memory.put(`USER#${userId}`, "LEASE", { installationId: INSTALLATION, sessionId: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a", acquiredAt: "2026-10-14T00:00:00Z", renewedAt: "2026-10-14T00:00:00Z", leaseUntil: "2100-01-01T00:00:00Z", expiresAt: 0 });
  }
  memory.put(`USER#${CUSTOMER}`, "SUBSCRIPTION", { status: "ACTIVE", plan: "pro" });
  let clock = new Date("2026-10-14T12:00:00Z");
  /** Every line the routes logged, to check no temporary password is among them. */
  const lines: unknown[] = [];
  const log = logger({ info: (line) => void lines.push(line), warn: (line) => void lines.push(line), error: (line) => void lines.push(line) });
  const options = { now: () => clock, directory, log };
  const create = createHandler(() => memory.accounts, options);
  const list = listHandler(() => memory.accounts, options);
  const cancel = cancelHandler(() => memory.accounts, options);
  const me = meHandler(() => memory.accounts, { now: () => clock, computerKey: async () => "k", log: quiet });
  const devices = devicesList(() => memory.accounts, () => clock);
  /** Who asks: their user id, the owner's group or not, and from which computer (the account's verified one, by default). */
  const as = (userId: string, request: { owner?: boolean; installation?: string | null; deviceKey?: string; groups?: string } = {}) => {
    const claims = { sub: userId, token_use: "access", username: userId, device_key: request.deviceKey ?? KEY, ...(request.owner || request.groups ? { "cognito:groups": request.groups ?? "[owners]" } : {}) };
    const headers: Record<string, string> = request.installation === null ? {} : { "x-installation-id": request.installation ?? INSTALLATION };
    return {
      create: (payload: unknown) => create(signedIn("POST /admin/testers", claims, { headers, body: JSON.stringify(payload) })),
      list: () => list(signedIn("GET /admin/testers", claims, { headers })),
      cancel: (target: string) => cancel({ ...signedIn("DELETE /admin/testers/{userId}", claims, { headers }), pathParameters: { userId: target } }),
      me: () => me(signedIn("GET /me", claims, { headers })),
      devices: () => devices(signedIn("GET /devices", claims, { headers })),
    };
  };
  return {
    ...memory,
    users,
    invites,
    passwords,
    lines,
    as,
    owner: as(OWNER, { owner: true }),
    advance: (ms: number) => void (clock = new Date(clock.getTime() + ms)),
  };
}

test("the owner's group is read from the token's claim, as API Gateway hands a list to the function", () => {
  assert.deepEqual(groupsIn("[owners]"), ["owners"]);
  assert.deepEqual(groupsIn("[testers owners]"), ["testers", "owners"]);
  assert.deepEqual(groupsIn(["owners"]), ["owners"]);
  assert.deepEqual(groupsIn('["owners","testers"]'), ["owners", "testers"]);
  assert.deepEqual(groupsIn("owners"), ["owners"]);
  for (const none of [undefined, null, 1, "", "[]", '["owners"', {}]) assert.ok(!groupsIn(none).includes("owners"), String(none));
});

test("every owner route refuses any account but the owner's (403 owner_required), writing and sending nothing", async () => {
  const t = await setUp();
  // A tester has access, as a customer does, and is no owner either.
  const TESTER = "7e57e700-0000-4000-8000-0000000000ff";
  await t.accounts.acceptTerms(TESTER, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
  t.put(`USER#${TESTER}`, `DEVICE#${INSTALLATION}`, { installationId: INSTALLATION, status: "ACTIVE", cognitoDeviceKey: KEY });
  t.put(`USER#${TESTER}`, "TESTER", { grantedBy: OWNER, grantedAt: "2026-10-14T00:00:00Z" });
  t.put(`USER#${TESTER}`, "LEASE", { installationId: INSTALLATION, sessionId: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a", acquiredAt: "2026-10-14T00:00:00Z", renewedAt: "2026-10-14T00:00:00Z", leaseUntil: "2100-01-01T00:00:00Z", expiresAt: 0 });
  const before = t.keys().length;
  for (const asker of [t.as(CUSTOMER), t.as(CUSTOMER, { groups: "[testers admins]" }), t.as(TESTER)]) {
    for (const response of [await asker.create({ email: "new@example.com" }), await asker.list(), await asker.cancel(TESTER)]) {
      assert.deepEqual([response.statusCode, body(response).error], [403, "owner_required"]);
    }
  }
  // The owner's own account, signed in without the group in its token, is an account with no plan.
  for (const response of [await t.as(OWNER).create({ email: "new@example.com" }), await t.as(OWNER).list(), await t.as(OWNER).cancel(TESTER)]) assert.equal(response.statusCode, 403);
  assert.deepEqual(t.invites, []);
  assert.equal(t.keys().length, before);
  assert.deepEqual(t.audits, []);
  assert.equal(t.item(`USER#${TESTER}`, "TESTER")?.cancelledAt, undefined);
});

test("the owner's routes need the account's session too, as anyone's", async () => {
  const t = await setUp();
  t.remove(`USER#${OWNER}`, "LEASE");
  assert.equal(body(await t.owner.list()).error, "session_required");
  assert.equal(body(await t.owner.create({ email: "new@example.com" })).error, "session_required");
  assert.deepEqual(t.invites, []);
});

test("the owner's account still needs the terms, a registered computer and not to be disabled", async () => {
  const t = await setUp();
  const unregistered = t.as(OWNER, { owner: true, installation: "1c6b5f8e-4d2e-4f3a-8b9c-8d7e6f5a4b3c" });
  assert.equal(body(await unregistered.list()).error, "device_unregistered");
  t.put(`USER#${OWNER}`, `DEVICE#${INSTALLATION}`, { status: "PENDING" });
  assert.equal(body(await t.owner.create({ email: "new@example.com" })).error, "device_unregistered");
  t.put(`USER#${OWNER}`, `DEVICE#${INSTALLATION}`, { status: "ACTIVE" });
  assert.equal(body(await t.as(OWNER, { owner: true, deviceKey: "us-east-1_bbbbbbbb-0000-4000-8000-000000000002" }).list()).error, "device_unregistered", "the same installation from another sign-in");
  t.put(`USER#${OWNER}`, "ACCOUNT", { disabledAt: "2026-10-14T00:00:00Z" });
  assert.equal(body(await t.owner.list()).error, "account_disabled");
  t.put(`USER#${OWNER}`, "ACCOUNT", { disabledAt: undefined, termsVersion: "2025-01" });
  assert.equal(body(await t.owner.list()).error, "terms_required");
  assert.deepEqual(t.invites, []);
});

test("the owner invites a tester by email: the account is made with a temporary password, answered once for the owner to hand on, and the grant and its record are written", async () => {
  const t = await setUp();
  const response = await t.owner.create({ email: "  Tess.Tester@Example.com ", endsAt: "2026-11-30T00:00:00Z" });
  assert.equal(response.statusCode, 200, response.body);
  const { tester, invited, temporaryPassword: password } = body(response);
  assert.equal(invited, true);
  assert.equal(password, t.passwords[0]);
  assert.deepEqual(t.invites, ["tess.tester@example.com"]);
  assert.deepEqual(tester, {
    userId: tester.userId,
    email: "tess.tester@example.com",
    state: "ACTIVE",
    signedIn: false,
    grantedAt: "2026-10-14T12:00:00Z",
    endsAt: "2026-11-30T00:00:00Z",
    cancelledAt: null,
    // A tester's own, none set: 2 people and 2 computers.
    limits: { maxProfiles: 2, maxDevices: 2, set: { maxProfiles: "plan", maxDevices: "plan" }, defaults: { maxProfiles: 2, maxDevices: 2 }, profiles: 0, computers: 0 },
  });
  assert.deepEqual(t.item(`USER#${tester.userId}`, "TESTER"), { GSI1PK: "TESTERS", GSI1SK: `USER#${tester.userId}`, grantedBy: OWNER, grantedAt: "2026-10-14T12:00:00Z", endsAt: "2026-11-30T00:00:00Z" });
  assert.deepEqual(t.audits, [{ at: "2026-10-14T12:00:00Z", actor: OWNER, action: "tester.invite", target: tester.userId, endsAt: "2026-11-30T00:00:00Z", invited: true }]);
  const kept = JSON.stringify([t.keys().map((k) => t.item(...(k.split("|") as [string, string]))), t.audits]);
  assert.ok(!kept.includes("tess.tester"), "the email is kept in Cognito alone");
  assert.ok(password && !kept.includes(password) && !JSON.stringify(t.lines).includes(password), "the password is kept nowhere, nor logged");

  // The tester, once signed in with a password of their own and the terms accepted, has Pro.
  await t.accounts.acceptTerms(tester.userId, { version: CURRENT_TERMS, at: "2026-10-14T12:05:00Z", installationId: null, network: null });
  const me = body(await t.as(tester.userId).me());
  assert.deepEqual([me.account.state, me.account.plan, me.account.role, me.entitlements.maxDevices, me.entitlements.maxProfiles], ["TESTER", "pro", "tester", 2, 2]);
  assert.equal(t.item(`USER#${tester.userId}`, "TRIAL"), undefined, "no trial: a tester's access isn't one");
  assert.equal((await t.as(tester.userId).devices()).statusCode, 200, "routes take it, as any account with access");
  // Past its end, it is refused at its next request.
  t.advance(Date.parse("2026-11-30T00:00:00Z") - Date.parse("2026-10-14T12:00:00Z"));
  assert.deepEqual(body(await t.as(tester.userId).devices()), { error: "account_expired", reason: "tester_ended" });
  assert.deepEqual(body(await t.as(tester.userId).me()).account.access, { allowed: false, reason: "tester_ended" });
});

test("a tester with no end has access until cancelled; inviting again one who never signed in grants again with no new password; an account in use is made a tester as it is", async () => {
  const t = await setUp();
  const first = body(await t.owner.create({ email: "never@example.com" }));
  assert.equal(first.tester.endsAt, null);
  assert.equal(t.item(`USER#${first.tester.userId}`, "TESTER")?.endsAt, undefined);
  assert.equal(t.audits[0]?.endsAt, "none");
  t.advance(60_000);
  const again = body(await t.owner.create({ email: "never@example.com", endsAt: "2027-01-01T00:00:00.000Z" }));
  assert.deepEqual([again.invited, again.tester.userId, again.tester.signedIn, again.tester.endsAt, again.tester.grantedAt], [false, first.tester.userId, false, "2027-01-01T00:00:00Z", "2026-10-14T12:01:00Z"]);
  assert.deepEqual([first.temporaryPassword, again.temporaryPassword], [t.passwords[0], undefined], "the first one stands: only the operator can make another");
  assert.deepEqual(t.invites, ["never@example.com", "again never@example.com"]);
  assert.deepEqual([t.audits[1]?.action, t.audits[1]?.invited], ["tester.grant", false]);
  // An existing customer's account: no invite, as it has its own password.
  const customer = body(await t.owner.create({ email: "customer@example.com" }));
  assert.deepEqual([customer.invited, customer.tester.userId, customer.tester.signedIn, customer.temporaryPassword], [false, CUSTOMER, true, undefined]);
  assert.equal(t.passwords.length, 1);
  assert.deepEqual(body(await t.as(CUSTOMER).me()).account.state, "TESTER", "over its own subscription, which isn't billed meanwhile");
});

test("what the owner can't make a tester: no email, a bad one, the owner's own, an end that is past or isn't a time", async () => {
  const t = await setUp();
  for (const [payload, error] of [
    [{}, "bad_request"],
    [{ email: "not an email" }, "bad_request"],
    [{ email: "a@b" }, "bad_request"],
    [{ email: "x@example.com", endsAt: "next week" }, "bad_request"],
    [{ email: "x@example.com", endsAt: "2026-11-30" }, "bad_request"],
    [{ email: "x@example.com", endsAt: 1_800_000_000 }, "bad_request"],
    [{ email: "x@example.com", endsAt: "2026-10-14T12:00:00Z" }, "tester_end_past"],
    [{ email: "x@example.com", endsAt: "2026-10-01T00:00:00Z" }, "tester_end_past"],
    [{ email: "x@invalid.example" }, "tester_email_invalid"],
    [{ email: "OWNER@example.com" }, "tester_is_owner"],
  ] as const) {
    const response = await t.owner.create(payload);
    assert.deepEqual([response.statusCode, body(response).error], [400, error], JSON.stringify(payload));
  }
  assert.deepEqual(t.audits, []);
  assert.equal(t.keys().filter((k) => k.endsWith("|TESTER")).length, 0);
});

test("the owner lists every tester, newest first, with its email from the user pool and how its grant stands", async () => {
  const t = await setUp();
  const a = body(await t.owner.create({ email: "a@example.com", endsAt: "2026-10-15T00:00:00Z" })).tester;
  t.advance(60_000);
  const b = body(await t.owner.create({ email: "b@example.com" })).tester;
  t.advance(60_000);
  const c = body(await t.owner.create({ email: "c@example.com" })).tester;
  await t.owner.cancel(c.userId);
  t.users.set("b@example.com", { userId: b.userId, signedIn: true });
  t.users.delete("a@example.com");
  t.advance(86_400_000);
  const listed = body(await t.owner.list()).testers;
  assert.deepEqual(
    listed.map((row: { userId: string; email: string | null; state: string; signedIn: boolean }) => [row.userId, row.email, row.state, row.signedIn]),
    [
      [c.userId, "c@example.com", "CANCELLED", false],
      [b.userId, "b@example.com", "ACTIVE", true],
      [a.userId, null, "ENDED", false],
    ],
  );
});

test("the owner cancels a tester: its access ends at its next request, the cancelling is recorded once, and a new grant gives it back", async () => {
  const t = await setUp();
  const { tester } = body(await t.owner.create({ email: "tess@example.com" }));
  await t.accounts.acceptTerms(tester.userId, { version: CURRENT_TERMS, at: "2026-10-14T12:00:00Z", installationId: null, network: null });
  assert.equal((await t.as(tester.userId).devices()).statusCode, 200);
  t.advance(1000);
  const cancelled = await t.owner.cancel(tester.userId.toUpperCase());
  assert.equal(cancelled.statusCode, 200, cancelled.body);
  assert.deepEqual([body(cancelled).tester.state, body(cancelled).tester.cancelledAt], ["CANCELLED", "2026-10-14T12:00:01Z"]);
  assert.deepEqual(t.item(`USER#${tester.userId}`, "TESTER")?.cancelledBy, OWNER);
  assert.deepEqual(t.audits.at(-1), { at: "2026-10-14T12:00:01Z", actor: OWNER, action: "tester.cancel", target: tester.userId });
  assert.deepEqual(body(await t.as(tester.userId).devices()), { error: "account_expired", reason: "tester_ended" });
  // Again: the same answer, nothing more recorded.
  t.advance(1000);
  const twice = await t.owner.cancel(tester.userId);
  assert.deepEqual([twice.statusCode, body(twice).tester.cancelledAt, t.audits.length], [200, "2026-10-14T12:00:01Z", 2]);
  // None such.
  for (const target of ["0d000000-0000-4000-8000-00000000000d", CUSTOMER, "not-an-id", "../USER#x"]) assert.deepEqual([(await t.owner.cancel(target)).statusCode, body(await t.owner.cancel(target)).error], [404, "tester_not_found"], target);
  // Given again.
  await t.owner.create({ email: "tess@example.com" });
  assert.equal((await t.as(tester.userId).devices()).statusCode, 200);
});

test("the user pool's side of an invite: a new account made with a temporary password and no email; one there already left as it is, whether or not it signed in", async () => {
  const calls: Array<{ name: string; input: Record<string, unknown> }> = [];
  const status: Record<string, string> = { "used@example.com": "CONFIRMED", "waiting@example.com": "FORCE_CHANGE_PASSWORD" };
  const client: DirectorySender = {
    async send(command) {
      calls.push({ name: command.constructor.name, input: command.input as unknown as Record<string, unknown> });
      const username = String((command.input as { Username?: string }).Username);
      if (command.constructor.name === "AdminCreateUserCommand") {
        if (status[username]) throw Object.assign(new Error("exists"), { name: "UsernameExistsException" });
        return { User: { Username: "u-new", Attributes: [{ Name: "sub", Value: "sub-new" }] } };
      }
      if (command.constructor.name === "AdminGetUserCommand") return { Username: `u-${username}`, UserStatus: status[username], UserAttributes: [{ Name: "sub", Value: `sub-${username}` }] };
      return {};
    },
  };
  const directory = directoryFromEnvironment({ USER_POOL_ID: "us-east-1_pool" }, client);
  const made = await directory.invite("new@example.com");
  assert.deepEqual([made.userId, made.created], ["sub-new", true]);
  const create = calls[0]?.input ?? {};
  assert.deepEqual([create.MessageAction, create.TemporaryPassword, create.DesiredDeliveryMediums], ["SUPPRESS", made.temporaryPassword, undefined], "no email: the owner is shown it");
  assert.deepEqual(create.UserAttributes, [{ Name: "email", Value: "new@example.com" }, { Name: "email_verified", Value: "true" }]);

  calls.splice(0);
  assert.deepEqual(await directory.invite("waiting@example.com"), { userId: "sub-waiting@example.com", created: false, temporaryPassword: null, signedIn: false });
  assert.deepEqual(await directory.invite("used@example.com"), { userId: "sub-used@example.com", created: false, temporaryPassword: null, signedIn: true });
  assert.deepEqual(calls.map((call) => call.name), ["AdminCreateUserCommand", "AdminGetUserCommand", "AdminCreateUserCommand", "AdminGetUserCommand"], "no password is set: no function may");
});

test("a temporary password meets the user pool's policy, is never the same twice, and has no characters easily mistaken for another", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 500; i++) {
    const password = temporaryPassword();
    assert.equal(password.length, 20);
    for (const kind of [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/]) assert.match(password, kind);
    assert.doesNotMatch(password, /[0O1lI\s]/);
    seen.add(password);
  }
  assert.equal(seen.size, 500);
});
