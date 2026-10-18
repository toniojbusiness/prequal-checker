import type { DeleteCommand, PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { adminCommand, type AdminDeps, timeOf, UsageError } from "../scripts/adminCommands.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";

// The administrator's script's commands, against a table that keeps what it is sent: what each
// writes, what it refuses, and what it shows.

const NOW = new Date("2026-10-14T12:00:00.000Z");
const USER = { userId: "8f1c2d3e-0000-4000-8000-000000000001", email: "sam@example.com" };

function deps(env: AdminDeps["env"] = "dev", items: Record<string, Record<string, unknown>> = {}, groups: string[] = [], feeds: { feed: string; version: string }[] = [{ feed: "latest.yml", version: "1.3.0" }, { feed: "latest-mac.yml", version: "1.3.0" }]) {
  /** The environment's minimum app version, as its SSM parameter holds it. */
  const minimum: { version: string | null } = { version: null };
  const sent: Array<{ name: string; input: Record<string, unknown> }> = [];
  /** What the user pool was asked to change: a group joined or left, an account made. */
  const pool: string[] = [];
  const made = new Map<string, string>();
  const passwords: string[] = [];
  /** Each account's backup versions, newest first. */
  const backups = new Map<string, Array<{ versionId: string; etag: string; size: number; updatedAt: string }>>();
  const value: AdminDeps = {
    env,
    tableName: `prequal-checker-${env}`,
    table: {
      async send(command: { constructor: { name: string }; input: object }) {
        const input = command.input as Record<string, unknown>;
        sent.push({ name: command.constructor.name, input });
        if (command.constructor.name === "QueryCommand" && input.ExpressionAttributeValues && (input.ExpressionAttributeValues as Record<string, unknown>)[":audit"]) return { Items: [{ PK: "AUDIT", SK: "2026-10-14T11:00:00Z#a", at: "2026-10-14T11:00:00Z", actor: "owner-id", action: "tester.cancel", target: "t-1" }] };
        if (command.constructor.name === "QueryCommand") return { Items: Object.entries(items).map(([SK, item]) => ({ PK: `USER#${USER.userId}`, SK, ...item })) };
        if (command.constructor.name === "GetCommand") return { Item: { PK: "PLAN#pro", SK: "ENTITLEMENTS", maxDevices: 2, maxProfiles: null, swapsPer30Days: 2, trialHours: 24 } };
        return {};
      },
    } as AdminDeps["table"],
    async findUser(emailOrId) {
      if (made.has(emailOrId)) return { userId: made.get(emailOrId)!, email: emailOrId };
      if (emailOrId !== USER.email && emailOrId !== USER.userId) throw new UsageError(`No account ${emailOrId}`);
      return USER;
    },
    async groups() {
      return [...groups];
    },
    async setGroup(userId, group, member) {
      pool.push(`${member ? "add" : "remove"} ${userId} ${group}`);
      if (member && !groups.includes(group)) groups.push(group);
      if (!member && groups.includes(group)) groups.splice(groups.indexOf(group), 1);
    },
    async setTemporaryPassword(userId, temporaryPassword) {
      if (userId === USER.userId) return "signed_in";
      pool.push(`temporary ${userId}`);
      passwords.push(temporaryPassword);
      return "set";
    },
    async createUser(email, temporaryPassword) {
      pool.push(`create ${email}`);
      passwords.push(temporaryPassword);
      made.set(email, "9a0b1c2d-0000-4000-8000-000000000009");
      return { userId: "9a0b1c2d-0000-4000-8000-000000000009", email };
    },
    operator: async () => "arn:aws:sts::000000000000:assumed-role/Admin/operator",
    now: () => NOW,
    minimumVersion: {
      get: async () => (minimum.version ? { version: minimum.version, setAt: "2026-10-14T11:00:00.000Z" } : null),
      set: async (version) => void (minimum.version = version),
      clear: async () => void (minimum.version = null),
    },
    publishedVersions: async () => feeds,
    backups: async () => ({
      latest: async () => null,
      version: async () => null,
      versions: async (userId: string) => (backups.get(userId) ?? []).map((v, i) => ({ ...v, latest: i === 0 })),
      downloadUrl: async () => "",
      uploadUrl: async () => ({ url: "", headers: {} }),
      deleteAll: async (userId: string) => {
        const count = backups.get(userId)?.length ?? 0;
        backups.delete(userId);
        return count;
      },
    }),
  };
  const writes = () => sent.filter((call) => !["QueryCommand", "GetCommand"].includes(call.name));
  return { deps: value, sent, writes, pool, passwords, minimum, backups };
}

const run = (argv: string, context = deps()) => adminCommand(argv.match(/"[^"]*"|\S+/g)!.map((arg) => arg.replace(/^"|"$/g, "")), context.deps);

test("show prints the account's state, access, plan and entitlements, and its items", async () => {
  const context = deps("dev", { ACCOUNT: { termsVersion: CURRENT_TERMS }, TRIAL: { plan: "pro", startedAt: "2026-10-14T00:00:00Z", signups: 30, signupsUsed: 4 } });
  const shown = JSON.parse(await run(`--env dev show ${USER.email}`, context));
  assert.deepEqual({ ...shown, items: undefined }, { environment: "dev", userId: USER.userId, email: USER.email, state: "TRIAL", access: { allowed: true, reason: "trial" }, role: null, groups: [], plan: "pro", entitlements: { maxDevices: 2, maxProfiles: null, swapsPer30Days: 2 }, items: undefined });
  assert.deepEqual(shown.items.trial, { plan: "pro", startedAt: "2026-10-14T00:00:00Z", signups: 30, signupsUsed: 4 });
  assert.deepEqual(context.writes(), []);
});

test("show lists the account's devices, its profile claims and its session, and none of the codes left from before codes were dropped", async () => {
  const installation = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
  const context = deps("dev", {
    ACCOUNT: { termsVersion: CURRENT_TERMS, activeDevices: 1 },
    [`DEVICE#${installation}`]: { status: "PENDING", label: "Mac" },
    [`VERIFY#${installation}`]: { codeHash: "secret-hash", attempts: 1, sentAt: "2026-10-14T11:59:00Z", expiresAt: 1_791_993_540 },
    "PROFILE#k1": { claimedAt: "2026-10-14T11:00:00Z" },
    LEASE: { installationId: installation, sessionId: "s1", leaseUntil: "2026-10-14T12:05:00Z" },
    [`TAKEOVER#${installation}`]: { codeHash: "takeover-hash", attempts: 0, sentAt: "2026-10-14T11:58:00Z", expiresAt: 1_791_993_480 },
  });
  const shown = JSON.parse(await run(`--env dev show ${USER.email}`, context));
  assert.deepEqual(shown.items.lease, { installationId: installation, sessionId: "s1", leaseUntil: "2026-10-14T12:05:00Z" });
  assert.deepEqual(shown.items.devices, [{ status: "PENDING", label: "Mac", installationId: installation }]);
  assert.deepEqual(shown.items.profiles, [{ claimedAt: "2026-10-14T11:00:00Z", key: "k1" }]);
  assert.deepEqual([shown.items.codes, shown.items.takeoverCodes], [undefined, undefined]);
  assert.ok(!JSON.stringify(shown).includes("secret-hash") && !JSON.stringify(shown).includes("takeover-hash"));
});

test("disable keeps why, when and by whom on the account; enable clears it", async () => {
  const context = deps();
  await run(`--env dev disable ${USER.userId} --reason "chargeback on 2026-10-13"`, context);
  const disable = { input: context.writes()[0]?.input as UpdateCommand["input"] };
  assert.deepEqual(disable.input.Key, { PK: `USER#${USER.userId}`, SK: "ACCOUNT" });
  assert.match(disable.input.UpdateExpression ?? "", /^SET disabledAt = :at, disabledReason = :reason, disabledBy = :by/);
  assert.deepEqual(disable.input.ExpressionAttributeValues, { ":at": "2026-10-14T12:00:00Z", ":reason": "chargeback on 2026-10-13", ":by": "arn:aws:sts::000000000000:assumed-role/Admin/operator", ":one": 1 });
  await run(`--env dev enable ${USER.email}`, context);
  const enable = context.writes()[1]?.input as UpdateCommand["input"];
  assert.match(enable.UpdateExpression ?? "", /^REMOVE disabledAt, disabledReason, disabledBy /);
  assert.equal(enable.ConditionExpression, "attribute_exists(PK)");
  await assert.rejects(run(`--env dev disable ${USER.email}`), /needs --reason/);
});

test("grant overrides the named limits on the account, with why and by whom; --clear removes the overrides", async () => {
  const context = deps();
  await run(`--env dev grant ${USER.email} --max-devices 3 --reason "a second laptop"`, context);
  const grant = context.writes()[0]?.input as UpdateCommand["input"];
  assert.deepEqual(grant.Key, { PK: `USER#${USER.userId}`, SK: "ENTITLEMENTS" });
  assert.deepEqual(grant.ExpressionAttributeValues, { ":maxDevices": 3, ":grantedBy": "arn:aws:sts::000000000000:assumed-role/Admin/operator", ":grantedAt": "2026-10-14T12:00:00Z", ":reason": "a second laptop" });
  await run(`--env dev grant ${USER.email} --clear`, context);
  assert.deepEqual(context.writes()[1], { name: "DeleteCommand", input: { TableName: "prequal-checker-dev", Key: { PK: `USER#${USER.userId}`, SK: "ENTITLEMENTS" } } satisfies DeleteCommand["input"] });
  await assert.rejects(run(`--env dev grant ${USER.email} --reason why`), /at least one of --max-devices/);
  await assert.rejects(run(`--env dev grant ${USER.email} --max-devices two --reason why`), /whole number/);
  await assert.rejects(run(`--env dev grant ${USER.email} --max-devices 3`), /needs --reason/);
});

test("plan shows what a plan allows, and changes the limits named, leaving the others or seeding them from the defaults", async () => {
  const context = deps();
  assert.match(await run("--env dev plan pro", context), /^pro: \{"maxDevices":2,"maxProfiles":null,"swapsPer30Days":2\}$/);
  assert.deepEqual(context.writes(), []);
  await run("--env dev plan run --max-devices 2", context);
  const change = context.writes()[0]?.input as UpdateCommand["input"];
  assert.deepEqual(change.Key, { PK: "PLAN#run", SK: "ENTITLEMENTS" });
  assert.match(change.UpdateExpression ?? "", /^SET #maxDevices = :maxDevices, #maxProfiles = if_not_exists\(#maxProfiles, :maxProfiles\)/);
  assert.equal((change.ExpressionAttributeValues as Record<string, unknown>)[":maxProfiles"], null, "Run's default: any number");
  // none: no limit, as a PLAN#pro item seeded with Pro's 2 people before is set to.
  await run("--env dev plan pro --max-profiles none", context);
  const none = context.writes()[1]?.input as UpdateCommand["input"];
  assert.deepEqual([none.Key, (none.ExpressionAttributeValues as Record<string, unknown>)[":maxProfiles"], (none.ExpressionAttributeValues as Record<string, unknown>)[":maxDevices"]], [{ PK: "PLAN#pro", SK: "ENTITLEMENTS" }, null, 2]);
  assert.match(none.UpdateExpression ?? "", /^SET #maxProfiles = :maxProfiles, #maxDevices = if_not_exists/);
  await assert.rejects(run("--env dev plan pro --max-profiles lots"), /takes a whole number, or none/);
  await assert.rejects(run(`--env dev grant ${USER.email} --max-profiles none --reason "x"`), /takes a whole number, not "none"/);
  await assert.rejects(run("--env dev plan gold"), /pro or run/);
});

test("subscription sets a test subscription in dev and staging, with times given or relative to now", async () => {
  const context = deps("staging");
  await run(`--env staging subscription ${USER.email} --status PAST_DUE --plan run --past-due-since now-73h`, context);
  assert.deepEqual((context.writes()[0]?.input as PutCommand["input"]).Item, {
    PK: `USER#${USER.userId}`,
    SK: "SUBSCRIPTION",
    provider: "admin",
    status: "PAST_DUE",
    plan: "run",
    currentPeriodEnd: "2026-11-13T12:00:00Z",
    cancelAtPeriodEnd: false,
    pastDueSince: "2026-10-11T11:00:00Z",
    lastEventAt: "2026-10-14T12:00:00Z",
    setBy: "arn:aws:sts::000000000000:assumed-role/Admin/operator",
  });
  await run(`--env staging subscription ${USER.email} --status PAST_DUE --plan pro`, context);
  assert.equal((context.writes()[1]?.input as PutCommand["input"]).Item?.pastDueSince, "2026-10-14T12:00:00Z", "past due from now, unless told");
  await run(`--env staging subscription ${USER.email} --status CANCELLED --plan pro --period-end 2026-10-01T00:00:00Z`, context);
  assert.deepEqual([(context.writes()[2]?.input as PutCommand["input"]).Item?.currentPeriodEnd, (context.writes()[2]?.input as PutCommand["input"]).Item?.cancelAtPeriodEnd], ["2026-10-01T00:00:00Z", true]);
  await run(`--env staging subscription ${USER.email} --delete`, context);
  assert.equal(context.writes()[3]?.name, "DeleteCommand");
  await assert.rejects(run(`--env dev subscription ${USER.email} --status CANCELLED --plan pro`), /needs --period-end/);
  await assert.rejects(run(`--env dev subscription ${USER.email} --status PAID --plan pro`), /ACTIVE, PAST_DUE, CANCELLED, EXPIRED/);
  await assert.rejects(run(`--env dev subscription ${USER.email} --status ACTIVE --plan gold`), /pro or run/);
});

test("in prod, subscriptions are the payment provider's alone, and every change needs --yes", async () => {
  const context = deps("prod");
  await assert.rejects(run(`--env prod subscription ${USER.email} --status ACTIVE --plan pro --yes`, context), /webhook alone/);
  await assert.rejects(run(`--env prod disable ${USER.email} --reason abuse`, context), /add --yes/);
  await assert.rejects(run(`--env prod grant ${USER.email} --max-devices 3 --reason why`, context), /add --yes/);
  await assert.rejects(run("--env prod plan pro --max-devices 3", context), /add --yes/);
  assert.deepEqual(context.writes(), []);
  await run(`--env prod disable ${USER.email} --reason abuse --yes`, context);
  assert.equal(context.writes().length, 1);
  await run(`--env prod show ${USER.email}`, context);
});

test("a command needs an account the user pool has, and nothing unknown", async () => {
  await assert.rejects(run("--env dev show nobody@example.com"), /No account nobody@example.com/);
  await assert.rejects(run("--env dev show"), /needs the account's email or user id/);
  await assert.rejects(run("--env dev remove sam@example.com"), /No command "remove"/);
  await assert.rejects(run("--env dev show sam@example.com --colour red"), UsageError);
  assert.match(await run("--env dev help"), /^Usage:/);
});

test("owner puts the account in the owners group, records who did it, and shows it as the owner's, with no limits; --remove takes it back", async () => {
  const context = deps("dev", { ACCOUNT: { termsVersion: CURRENT_TERMS }, TRIAL: { plan: "pro", startedAt: "2026-10-14T00:00:00Z", endsAt: "2026-10-15T00:00:00Z" } });
  const shown = await run(`--env dev owner ${USER.email}`, context);
  assert.deepEqual(context.pool, [`add ${USER.userId} owners`]);
  const record = context.writes()[0];
  assert.equal(record?.name, "PutCommand");
  const item = (record?.input as PutCommand["input"]).Item!;
  assert.equal(item.PK, "AUDIT");
  assert.match(String(item.SK), /^2026-10-14T12:00:00Z#[0-9a-f-]{36}$/);
  assert.deepEqual({ ...item, PK: undefined, SK: undefined }, { PK: undefined, SK: undefined, at: "2026-10-14T12:00:00Z", actor: "arn:aws:sts::000000000000:assumed-role/Admin/operator", action: "owner.add", target: USER.userId });
  assert.equal((record?.input as PutCommand["input"]).ConditionExpression, "attribute_not_exists(PK)");
  const after = JSON.parse(shown.slice(shown.indexOf("\n") + 1));
  assert.deepEqual([after.state, after.access, after.role, after.groups, after.plan], ["OWNER", { allowed: true, reason: "owner" }, "owner", ["owners"], null]);
  assert.deepEqual(after.entitlements, { maxDevices: null, maxProfiles: null, swapsPer30Days: null });
  await run(`--env dev owner ${USER.email} --remove`, context);
  assert.deepEqual(context.pool.at(-1), `remove ${USER.userId} owners`);
  assert.equal(((context.writes()[1]?.input as PutCommand["input"]).Item as Record<string, unknown>).action, "owner.remove");
});

test("owner makes no account unless told: --invite makes one for an email that has none, and shows its temporary password once", async () => {
  const context = deps();
  await assert.rejects(run("--env dev owner new.owner@example.com", context), /No account new.owner@example.com/);
  await assert.rejects(run("--env dev owner not-an-email --invite", context), /isn't one/);
  assert.deepEqual(context.pool, []);
  const output = await run("--env dev owner New.Owner@Example.com --invite", context);
  assert.deepEqual(context.pool, ["create new.owner@example.com", "add 9a0b1c2d-0000-4000-8000-000000000009 owners"]);
  const [password] = context.passwords;
  assert.match(password ?? "", /^.{20}$/);
  assert.ok(output.startsWith(`Made the account. Its temporary password, shown this once: ${password}\n`), output);
  assert.deepEqual(context.writes().length, 1, "the record of it");
  assert.ok(!JSON.stringify(context.writes()).includes(password ?? "-"), "the password is kept nowhere");
  // An account there already: no password made or shown.
  assert.doesNotMatch(await run(`--env dev owner ${USER.email}`, context), /temporary password/);
  // In prod, as every change, only with --yes.
  const prod = deps("prod");
  await assert.rejects(run(`--env prod owner ${USER.email}`, prod), /add --yes/);
  assert.deepEqual(prod.pool, []);
  await run(`--env prod owner ${USER.email} --yes`, prod);
  assert.deepEqual(prod.pool, [`add ${USER.userId} owners`]);
});

test("temporary-password gives an account never signed in a new temporary password, shown once; one that signed in keeps its own", async () => {
  const context = deps();
  context.deps.findUser = async (emailOrId) => (emailOrId === USER.email ? USER : { userId: "7e57e700-0000-4000-8000-000000000001", email: emailOrId });
  const output = await run("--env dev temporary-password tess@example.com", context);
  const [password] = context.passwords;
  assert.deepEqual(context.pool, ["temporary 7e57e700-0000-4000-8000-000000000001"]);
  assert.ok(password && output.includes(`shown this once: ${password}\n`), output);
  assert.ok(!JSON.stringify(context.writes()).includes(password ?? "-"), "kept nowhere");
  await assert.rejects(run(`--env dev temporary-password ${USER.email}`, context), /chose its own password/);
  await assert.rejects(run("--env prod temporary-password tess@example.com", deps("prod")), /add --yes/);
});

test("audit lists the latest records of who changed an account's role, newest first", async () => {
  const context = deps();
  assert.deepEqual(JSON.parse(await run("--env dev audit --limit 5", context)), [{ at: "2026-10-14T11:00:00Z", actor: "owner-id", action: "tester.cancel", target: "t-1" }]);
  const query = context.sent.find((call) => call.name === "QueryCommand")?.input;
  assert.deepEqual([query?.KeyConditionExpression, query?.ScanIndexForward, query?.Limit], ["PK = :audit", false, 5]);
  await assert.rejects(run("--env dev audit --limit none", context), /whole number/);
});

test("show says a tester's grant, and its state", async () => {
  const running = deps("dev", { ACCOUNT: { termsVersion: CURRENT_TERMS }, TESTER: { grantedBy: "owner-id", grantedAt: "2026-10-14T00:00:00Z", endsAt: "2026-11-01T00:00:00Z" } });
  const shown = JSON.parse(await run(`--env dev show ${USER.email}`, running));
  assert.deepEqual([shown.state, shown.role, shown.plan, shown.entitlements.maxDevices], ["TESTER", "tester", "pro", 2]);
  assert.deepEqual(shown.items.tester, { grantedBy: "owner-id", grantedAt: "2026-10-14T00:00:00Z", endsAt: "2026-11-01T00:00:00Z" });
  const ended = JSON.parse(await run(`--env dev show ${USER.email}`, deps("dev", { ACCOUNT: { termsVersion: CURRENT_TERMS }, TESTER: { grantedBy: "owner-id", grantedAt: "2026-10-01T00:00:00Z", endsAt: "2026-10-14T00:00:00Z" } })));
  assert.deepEqual([ended.state, ended.access, ended.role], ["EXPIRED", { allowed: false, reason: "tester_ended" }, null]);
});

test("min-version sets, shows and clears the oldest app version the environment serves", async () => {
  const context = deps();
  assert.match(await run("--env dev min-version", context), /dev has no minimum app version/);
  assert.match(await run("--env dev min-version 1.3.0", context), /Set dev's minimum app version to 1\.3\.0: older apps are refused \(426 update_required\) within 1 minute/);
  assert.equal(context.minimum.version, "1.3.0");
  assert.match(await run("--env dev min-version", context), /dev's minimum app version: 1\.3\.0 \(set 2026-10-14T11:00:00\.000Z\)/);
  assert.match(await run("--env dev min-version --clear", context), /Cleared dev's minimum app version/);
  assert.equal(context.minimum.version, null);
  // Nothing of an account's is written.
  assert.deepEqual(context.writes(), []);
});

test("min-version refuses a version no update feed offers yet, or no version, unless --force", async () => {
  const behind = deps("dev", {}, [], [{ feed: "latest.yml", version: "1.3.0" }, { feed: "latest-mac.yml", version: "1.2.2" }]);
  await assert.rejects(run("--env dev min-version 1.3.0", behind), /latest-mac\.yml offers 1\.2\.2.*nothing to update to\. Publish 1\.3\.0 first/);
  assert.equal(behind.minimum.version, null);
  await assert.rejects(run("--env dev min-version 1.2", behind), /takes a version such as 1\.3\.0, not "1\.2"/);
  await assert.rejects(run("--env dev min-version v1.3.0", behind), UsageError);
  const none = deps("dev", {}, [], []);
  await assert.rejects(run("--env dev min-version 1.0.0", none), /no update feed is published/);
  await run("--env dev min-version 9.0.0 --force", none);
  assert.equal(none.minimum.version, "9.0.0");
});

test("min-version in prod needs --yes to change, and shows without it", async () => {
  const context = deps("prod");
  await assert.rejects(run("--env prod min-version 1.3.0", context), /add --yes/);
  await assert.rejects(run("--env prod min-version --clear", context), /add --yes/);
  assert.equal(context.minimum.version, null);
  assert.match(await run("--env prod min-version", context), /prod has no minimum/);
  await run("--env prod min-version 1.3.0 --yes", context);
  assert.equal(context.minimum.version, "1.3.0");
});

test("a time is ISO 8601 in UTC, now, or a span from now", () => {
  assert.equal(timeOf("now", NOW), "2026-10-14T12:00:00Z");
  assert.equal(timeOf("now+30d", NOW), "2026-11-13T12:00:00Z");
  assert.equal(timeOf("now-73h", NOW), "2026-10-11T11:00:00Z");
  assert.equal(timeOf("now+90m", NOW), "2026-10-14T13:30:00Z");
  assert.equal(timeOf("2026-11-14T00:00:00Z", NOW), "2026-11-14T00:00:00Z");
  assert.equal(timeOf("2026-11-14T00:00:00.500Z", NOW), "2026-11-14T00:00:00Z");
  for (const bad of ["tomorrow", "2026-11-14", "2026-11-14T00:00:00+02:00", "now+3w", "+30d", "2026-13-01T00:00:00Z"]) assert.throws(() => timeOf(bad, NOW), UsageError, bad);
});

test("the script itself takes --env and the command from its command line, and says how it is used", () => {
  const run = (...args: string[]) => spawnSync(process.execPath, ["scripts/admin.ts", ...args], { cwd: path.resolve(import.meta.dirname, ".."), encoding: "utf8", env: { ...process.env, AWS_PROFILE: "", AWS_ACCESS_KEY_ID: "", AWS_SECRET_ACCESS_KEY: "" } });
  const help = run("--env", "dev", "help");
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /^Usage: npm run admin/);
  const wrong = run("--env", "production", "help");
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /^--env takes one of dev, staging, prod/);
  assert.equal(run("help").status, 2, "no --env");
});

test("backup shows an account's backup, never what it holds, and --delete deletes every version (prod needs --yes)", async () => {
  const context = deps("prod");
  assert.match(await run(`--env prod backup ${USER.email}`, context), /has no backup in prod/);
  context.backups.set(USER.userId, [
    { versionId: "b", etag: '"b"', size: 4096, updatedAt: "2026-10-17T12:00:00.000Z" },
    { versionId: "a", etag: '"a"', size: 2048, updatedAt: "2026-10-16T12:00:00.000Z" },
  ]);
  assert.equal(await run(`--env prod backup ${USER.email}`, context), `${USER.email}'s backup in prod: 2 versions kept, 6 KB in all, the newest 2026-10-17T12:00:00.000Z. Sealed on the computer: it can't be opened here.`);
  await assert.rejects(run(`--env prod backup ${USER.email} --delete`, context), /add --yes/);
  assert.equal(context.backups.get(USER.userId)?.length, 2);
  assert.equal(await run(`--env prod backup ${USER.email} --delete --yes`, context), `Deleted ${USER.email}'s backup in prod: 2 versions, for good.`);
  assert.equal(context.backups.has(USER.userId), false);
  assert.match(await run(`--env prod backup ${USER.email} --delete --yes`, context), /nothing to delete/);
});
