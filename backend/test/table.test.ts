import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import type { DeleteCommand, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { GetSecretValueCommand } from "@aws-sdk/client-secrets-manager";
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Registration, type Sender, tableAccounts } from "../src/lib/accounts.ts";
import { computerKeyOf, fingerprintSecret } from "../src/lib/computers.ts";
import { reservedIn } from "./reservedWords.ts";

// The access layer's calls on DynamoDB (docs/aws-architecture.md, "DynamoDB design"), as the
// document client is sent them, and the backend's key of a computer.

type Command = DeleteCommand | GetCommand | PutCommand | QueryCommand | TransactWriteCommand | UpdateCommand;

/** A table that answers each command with `answer`'s value, keeping what it was sent. */
function table(answer: (command: Command) => unknown = () => ({})) {
  const sent: Command[] = [];
  const client: Sender = {
    async send(command) {
      sent.push(command);
      return answer(command);
    },
  };
  return { sent, accounts: tableAccounts("prequal-checker-test", client) };
}

const cancelled = (...codes: string[]) => new TransactionCanceledException({ message: "cancelled", $metadata: {}, CancellationReasons: codes.map((Code) => ({ Code })) });
const TRIAL = { plan: "pro" as const, startedAt: "2026-10-14T12:00:00Z", signups: 30, installationId: "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b", computer: "k3y" };

test("an account's record is one consistent query on its partition, every page of it, sorted into its items", async () => {
  const pages = [
    { Items: [{ PK: "USER#u", SK: "ACCOUNT", termsVersion: "2026-10" }, { PK: "USER#u", SK: "ENTITLEMENTS", maxDevices: 3 }, { PK: "USER#u", SK: "SUBSCRIPTION", status: "ACTIVE", plan: "pro" }], LastEvaluatedKey: { PK: "USER#u", SK: "SUBSCRIPTION" } },
    { Items: [{ PK: "USER#u", SK: "TERMS#2026-10", acceptedAt: "2026-10-14T00:00:00Z" }, { PK: "USER#u", SK: "TRIAL", plan: "pro", startedAt: "a", endsAt: "b" }, { PK: "USER#u", SK: "TESTER", grantedBy: "o", grantedAt: "c" }, { PK: "USER#u", SK: "USAGE", periodEnd: "p", runs: 2 }] },
  ];
  const { sent, accounts } = table(() => pages.shift());
  const record = await accounts.record("u");
  assert.deepEqual(record, {
    account: { PK: "USER#u", SK: "ACCOUNT", termsVersion: "2026-10" },
    trial: { PK: "USER#u", SK: "TRIAL", plan: "pro", startedAt: "a", endsAt: "b" },
    subscription: { PK: "USER#u", SK: "SUBSCRIPTION", status: "ACTIVE", plan: "pro" },
    tester: { PK: "USER#u", SK: "TESTER", grantedBy: "o", grantedAt: "c" },
    business: null,
    entitlements: { PK: "USER#u", SK: "ENTITLEMENTS", maxDevices: 3 },
    devices: [],
    profiles: [],
    lease: null,
    usage: { PK: "USER#u", SK: "USAGE", periodEnd: "p", runs: 2 },
    referred: null,
    credits: null,
    promotions: [],
  });
  assert.deepEqual(
    sent.map((command) => command.input),
    [
      { TableName: "prequal-checker-test", KeyConditionExpression: "PK = :pk", ExpressionAttributeValues: { ":pk": "USER#u" }, ConsistentRead: true },
      { TableName: "prequal-checker-test", KeyConditionExpression: "PK = :pk", ExpressionAttributeValues: { ":pk": "USER#u" }, ConsistentRead: true, ExclusiveStartKey: { PK: "USER#u", SK: "SUBSCRIPTION" } },
    ],
  );
});

test("a new account's record is empty", async () => {
  assert.deepEqual(await table(() => ({ Items: [] })).accounts.record("u"), { account: null, trial: null, subscription: null, tester: null, business: null, entitlements: null, devices: [], profiles: [], lease: null, usage: null, referred: null, credits: null, promotions: [] });
});

test("a plan's entitlements are its PLAN# item, read as it is", async () => {
  const { sent, accounts } = table(() => ({ Item: { PK: "PLAN#pro", SK: "ENTITLEMENTS", maxDevices: 4 } }));
  assert.deepEqual(await accounts.plan("pro"), { PK: "PLAN#pro", SK: "ENTITLEMENTS", maxDevices: 4 });
  assert.deepEqual(sent.map((command) => command.input), [{ TableName: "prequal-checker-test", Key: { PK: "PLAN#pro", SK: "ENTITLEMENTS" } }]);
});

test("a plan without its item is seeded from the code's defaults, never over one written meanwhile", async () => {
  const { sent, accounts } = table();
  assert.deepEqual(await accounts.plan("run"), { PK: "PLAN#run", SK: "ENTITLEMENTS", maxDevices: 1, maxProfiles: null, swapsPer30Days: 2 });
  assert.deepEqual((sent[1] as PutCommand).input, {
    TableName: "prequal-checker-test",
    Item: { PK: "PLAN#run", SK: "ENTITLEMENTS", maxDevices: 1, maxProfiles: null, swapsPer30Days: 2 },
    ConditionExpression: "attribute_not_exists(PK)",
  });

  // Another request (or an administrator) wrote it between the read and the seed: theirs is used.
  let reads = 0;
  const raced = table((command) => {
    if ("Item" in command.input) throw Object.assign(new Error("The conditional request failed"), { name: "ConditionalCheckFailedException" });
    return reads++ ? { Item: { PK: "PLAN#pro", SK: "ENTITLEMENTS", maxDevices: 5 } } : {};
  });
  assert.deepEqual(await raced.accounts.plan("pro"), { PK: "PLAN#pro", SK: "ENTITLEMENTS", maxDevices: 5 });
  assert.equal((raced.sent[2] as GetCommand).input.ConsistentRead, true);
});

test("a trial starts in one transaction: the TRIAL item and the computer's claim, each only if there is none", async () => {
  const { sent, accounts } = table();
  assert.equal(await accounts.startTrial("u", TRIAL), "started");
  const [put, claim] = (sent[0] as TransactWriteCommand).input.TransactItems ?? [];
  assert.deepEqual(put?.Put, {
    TableName: "prequal-checker-test",
    Item: { PK: "USER#u", SK: "TRIAL", plan: "pro", startedAt: "2026-10-14T12:00:00Z", signups: 30, signupsUsed: 0, computer: "k3y", installationId: TRIAL.installationId },
    ConditionExpression: "attribute_not_exists(PK)",
  });
  assert.deepEqual(claim?.Put, { TableName: "prequal-checker-test", Item: { PK: "TRIALCOMPUTER#k3y", SK: "CLAIM", userId: "u", claimedAt: "2026-10-14T12:00:00Z" }, ConditionExpression: "attribute_not_exists(PK)" });
  await table().accounts.startTrial("u", { ...TRIAL, installationId: null });
});

test("a trial that can't start says why: the account had one, the computer had one, or another request was starting it", async () => {
  const outcome = (err: unknown) =>
    table(() => {
      throw err;
    }).accounts.startTrial("u", TRIAL);
  assert.equal(await outcome(cancelled("ConditionalCheckFailed", "ConditionalCheckFailed")), "exists");
  assert.equal(await outcome(cancelled("ConditionalCheckFailed", "None")), "exists");
  assert.equal(await outcome(cancelled("None", "ConditionalCheckFailed")), "computer_used");
  assert.equal(await outcome(cancelled("TransactionConflict", "None")), "exists");
  await assert.rejects(outcome(cancelled("None", "ThrottlingError")), TransactionCanceledException);
  await assert.rejects(outcome(new Error("no network")), /no network/);
});

test("a trial's sign-up is one transaction: the site's put if new for the person, and the TRIAL's count raised from the one read, for any profile", async () => {
  const P = "p".repeat(22);
  const S = "s".repeat(22);
  const H = "h".repeat(22);
  const { sent, accounts } = table();
  assert.equal(await accounts.takeTrialSignup("u", { profile: P, site: S, person: H, at: "2026-10-14T12:00:00Z", seen: 0, last: false }), "taken");
  const [signup, count] = (sent[0] as TransactWriteCommand).input.TransactItems ?? [];
  assert.deepEqual(signup?.Put, { TableName: "prequal-checker-test", Item: { PK: "RUNS#u", SK: `TRIALSIGNUP#${S}#${H}`, profile: P, person: H, takenAt: "2026-10-14T12:00:00Z" }, ConditionExpression: "attribute_not_exists(PK)" });
  assert.deepEqual(count?.Update, {
    TableName: "prequal-checker-test",
    Key: { PK: "USER#u", SK: "TRIAL" },
    UpdateExpression: "SET signupsUsed = :next",
    ConditionExpression: "attribute_exists(PK) AND (attribute_not_exists(signupsUsed) OR signupsUsed = :seen)",
    ExpressionAttributeValues: { ":seen": 0, ":next": 1 },
  });
  // The last: when it was used up is kept, and the count read must still be there.
  const last = table();
  await last.accounts.takeTrialSignup("u", { profile: P, site: S, person: H, at: "2026-10-14T13:00:00Z", seen: 29, last: true });
  const update = ((last.sent[0] as TransactWriteCommand).input.TransactItems ?? [])[1]?.Update;
  assert.equal(update?.UpdateExpression, "SET signupsUsed = :next, usedUpAt = :at");
  assert.match(update?.ConditionExpression ?? "", / AND signupsUsed = :seen$/);
  assert.deepEqual(update?.ExpressionAttributeValues, { ":seen": 29, ":next": 30, ":at": "2026-10-14T13:00:00Z" });
  // A site taken before is "exists"; a TRIAL changed since (another sign-up, none) is "conflict".
  const outcome = (err: unknown) =>
    table(() => {
      throw err;
    }).accounts.takeTrialSignup("u", { profile: P, site: S, person: H, at: "2026-10-14T12:00:00Z", seen: 3, last: false });
  assert.equal(await outcome(cancelled("ConditionalCheckFailed", "None")), "exists");
  assert.equal(await outcome(cancelled("ConditionalCheckFailed", "ConditionalCheckFailed")), "exists");
  assert.equal(await outcome(cancelled("None", "ConditionalCheckFailed")), "conflict");
  assert.equal(await outcome(cancelled("TransactionConflict", "None")), "conflict");
  await assert.rejects(outcome(new Error("no network")), /no network/);
  // Whether a site was taken for the person: its item, read consistently.
  const read = table(() => ({ Item: { PK: "RUNS#u", SK: `TRIALSIGNUP#${S}#${H}` } }));
  assert.equal(await read.accounts.trialSignupTaken("u", S, H), true);
  assert.deepEqual((read.sent[0] as GetCommand).input, { TableName: "prequal-checker-test", Key: { PK: "RUNS#u", SK: `TRIALSIGNUP#${S}#${H}` }, ConsistentRead: true });
  assert.equal(await table(() => ({})).accounts.trialSignupTaken("u", S, H), false);
});

test("the backend's key of a computer is an HMAC of the app's machine key with the backend's secret: fixed, and nothing like either", () => {
  const machineKey = "q5Yc0b5a4f7e3c1d4e2f9a8b7c6d5e4f3a2bQ5yC0b5";
  const key = computerKeyOf(machineKey, "secret-one-0123456789-0123456789");
  assert.equal(key, computerKeyOf(machineKey, "secret-one-0123456789-0123456789"));
  assert.match(key, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(key, machineKey);
  assert.notEqual(key, computerKeyOf(machineKey, "secret-two-0123456789-0123456789"));
  assert.notEqual(key, computerKeyOf(`${machineKey.slice(0, -1)}6`, "secret-one-0123456789-0123456789"));
});

test("the fingerprint secret is read once a container, and again after a read that failed", async () => {
  let reads = 0;
  const env = { FINGERPRINT_SECRET_ARN: "arn:aws:secretsmanager:us-east-1:000000000000:secret:fp" };
  const failing = { send: async () => (reads++, Promise.reject(new Error("throttled"))) };
  await assert.rejects(fingerprintSecret({}, failing), /FINGERPRINT_SECRET_ARN isn't set/);
  await assert.rejects(fingerprintSecret(env, { send: async () => ({ SecretString: "short" }) }), /missing or too short/);
  await assert.rejects(fingerprintSecret(env, failing), /throttled/);
  const asked: unknown[] = [];
  const client = { send: async (command: GetSecretValueCommand) => (reads++, asked.push(command.input), { SecretString: "s".repeat(64) }) };
  assert.equal(await fingerprintSecret(env, client), "s".repeat(64));
  assert.equal(await fingerprintSecret(env, client), "s".repeat(64));
  assert.equal(reads, 2);
  assert.deepEqual(asked, [{ SecretId: env.FINGERPRINT_SECRET_ARN }]);
});

const DEVICE = { installationId: "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b", status: "ACTIVE" as const, platform: "darwin", appVersion: "1.4.0", registeredAt: "2026-10-14T12:00:00Z", cognitoDeviceKey: "us-east-1_k" };

test("an account's devices and profile claims are sorted into its record, each named by its sort key; codes left from before are not", async () => {
  const { accounts } = table(() => ({
    Items: [
      { PK: "USER#u", SK: `DEVICE#${DEVICE.installationId}`, installationId: "something-else", status: "ACTIVE" },
      { PK: "USER#u", SK: `VERIFY#${DEVICE.installationId}`, codeHash: "h", attempts: 1, expiresAt: 1 },
      { PK: "USER#u", SK: "PROFILE#key1", claimedAt: "t" },
      { PK: "USER#u", SK: "SIGNAL#2026-10-14T00:00:00Z" },
    ],
  }));
  const record = await accounts.record("u");
  assert.deepEqual(record.devices.map((device) => [device.installationId, device.status]), [[DEVICE.installationId, "ACTIVE"]]);
  assert.deepEqual(Object.keys(record).sort(), ["account", "business", "credits", "devices", "entitlements", "lease", "profiles", "promotions", "referred", "subscription", "tester", "trial", "usage"]);
  assert.deepEqual(record.profiles.map((profile) => profile.key), ["key1"]);
});

test("a registration is one transaction: the device put if new, and the account's count raised below the plan's limit at its version", async () => {
  const { sent, accounts } = table();
  assert.equal(await accounts.registerDevice("u", { version: 3, device: DEVICE, was: null, maxDevices: 2 }), "written");
  const items = (sent[0] as TransactWriteCommand).input.TransactItems ?? [];
  assert.equal(items.length, 2);
  const [device, account] = items;
  assert.deepEqual(device?.Put, {
    TableName: "prequal-checker-test",
    Item: { PK: "USER#u", SK: `DEVICE#${DEVICE.installationId}`, GSI1PK: `INSTALLATION#${DEVICE.installationId}`, GSI1SK: "USER#u", ...DEVICE },
    ConditionExpression: "attribute_not_exists(PK)",
  });
  assert.equal(account?.Update?.ConditionExpression, "attribute_exists(PK) AND #version = :version AND (attribute_not_exists(activeDevices) OR activeDevices < :max)");
  assert.equal(account?.Update?.UpdateExpression, "SET activeDevices = if_not_exists(activeDevices, :zero) + :one, #version = :next");
  assert.deepEqual(account?.Update?.ExpressionAttributeValues, { ":version": 3, ":zero": 0, ":one": 1, ":next": 4, ":max": 2 });
  // A removed device coming back, on an account never changed before.
  const back = table();
  await back.accounts.registerDevice("u", { version: 0, device: DEVICE, was: "REMOVED", maxDevices: 1 });
  const [again, first] = (back.sent[0] as TransactWriteCommand).input.TransactItems ?? [];
  assert.equal(again?.Put?.ConditionExpression, "#status = :removed");
  assert.match(first?.Update?.ConditionExpression ?? "", /attribute_not_exists\(#version\)/);
});

test("a registration replacing devices on its computer removes each still ACTIVE in the same transaction, taking none more of the plan's", async () => {
  const { sent, accounts } = table();
  const added = { ...DEVICE, registeredAt: "2026-10-15T12:00:00Z", computer: "k" };
  assert.equal(await accounts.registerDevice("u", { version: 3, device: added, was: null, maxDevices: 1, replacing: ["old"] }), "written");
  const [device, account, replaced, ...rest] = (sent[0] as TransactWriteCommand).input.TransactItems ?? [];
  assert.deepEqual(rest, []);
  assert.equal(device?.Put?.Item?.computer, "k");
  assert.deepEqual([account?.Update?.UpdateExpression, account?.Update?.ConditionExpression], ["SET #version = :next", "attribute_exists(PK) AND #version = :version AND activeDevices >= :replaced"]);
  assert.deepEqual(account?.Update?.ExpressionAttributeValues, { ":version": 3, ":replaced": 1, ":next": 4 });
  assert.deepEqual(replaced?.Update, {
    TableName: "prequal-checker-test",
    Key: { PK: "USER#u", SK: "DEVICE#old" },
    UpdateExpression: "SET #status = :removed, removedAt = :at, replacedBy = :by",
    ConditionExpression: "#status = :active",
    ExpressionAttributeNames: { "#status": "status" },
    ExpressionAttributeValues: { ":removed": "REMOVED", ":at": "2026-10-15T12:00:00Z", ":by": DEVICE.installationId, ":active": "ACTIVE" },
  });
  // Two on its computer: one fewer of the plan's taken.
  await accounts.registerDevice("u", { version: 3, device: added, was: null, maxDevices: 1, replacing: ["old", "older"] });
  const [, two] = (sent[1] as TransactWriteCommand).input.TransactItems ?? [];
  assert.deepEqual([two?.Update?.UpdateExpression, two?.Update?.ExpressionAttributeValues], ["SET activeDevices = activeDevices - :fewer, #version = :next", { ":version": 3, ":replaced": 2, ":next": 4, ":fewer": 1 }]);
});

test("devices tidied away are each removed if still ACTIVE, replaced by the one kept, and the account's count lowered by as many at its version", async () => {
  const { sent, accounts } = table();
  await accounts.retireDevices("u", { version: 5, devices: [{ installationId: "a", keptBy: "b" }, { installationId: "c", keptBy: "d" }], at: "t" });
  const [first, second, account] = (sent[0] as TransactWriteCommand).input.TransactItems ?? [];
  assert.deepEqual([first?.Update?.Key, first?.Update?.ExpressionAttributeValues?.[":by"], second?.Update?.Key, second?.Update?.ExpressionAttributeValues?.[":by"]], [{ PK: "USER#u", SK: "DEVICE#a" }, "b", { PK: "USER#u", SK: "DEVICE#c" }, "d"]);
  assert.equal(account?.Update?.ConditionExpression, "attribute_exists(PK) AND #version = :version AND activeDevices >= :retired");
  assert.deepEqual([account?.Update?.UpdateExpression, account?.Update?.ExpressionAttributeValues], ["SET activeDevices = activeDevices - :retired, #version = :next", { ":version": 5, ":retired": 2, ":next": 6 }]);
});

test("a conditional write that loses answers conflict; any other failure is thrown", async () => {
  const failing = (err: unknown) =>
    table(() => {
      throw err;
    }).accounts;
  const args: Registration = { version: 1, device: DEVICE, was: null, maxDevices: 1 };
  const rebinding = { installationId: DEVICE.installationId, from: { status: "ACTIVE" as const, cognitoDeviceKey: "us-east-1_old" }, cognitoDeviceKey: "us-east-1_new", at: "t", details: { platform: "darwin", appVersion: "1.4.0" } };
  assert.equal(await failing(cancelled("None", "ConditionalCheckFailed")).registerDevice("u", args), "conflict");
  assert.equal(await failing(cancelled("TransactionConflict", "None")).registerDevice("u", args), "conflict");
  assert.equal(await failing(Object.assign(new Error("failed"), { name: "ConditionalCheckFailedException" })).rebindDevice("u", rebinding), "conflict");
  await assert.rejects(failing(cancelled("None", "ThrottlingError")).registerDevice("u", args), TransactionCanceledException);
  await assert.rejects(failing(new Error("no network")).rebindDevice("u", rebinding), /no network/);
});

test("a device taken by a new sign-in is ACTIVE and bound to it, only if its status and Cognito device are still as read", async () => {
  const { sent, accounts } = table();
  await accounts.rebindDevice("u", { installationId: DEVICE.installationId, from: { status: "ACTIVE", cognitoDeviceKey: "us-east-1_old" }, cognitoDeviceKey: "us-east-1_new", at: "t", details: { platform: "darwin", appVersion: "1.4.0" } });
  const update = (sent[0] as UpdateCommand).input;
  assert.deepEqual(update.Key, { PK: "USER#u", SK: `DEVICE#${DEVICE.installationId}` });
  assert.equal(update.ConditionExpression, "#status = :active AND #cognitoDeviceKey = :previous");
  assert.match(update.UpdateExpression ?? "", /^SET #status = :status, #cognitoDeviceKey = :cognitoDeviceKey, #verifiedAt = :verifiedAt/);
  assert.equal(update.ExpressionAttributeValues?.[":previous"], "us-east-1_old");
  // A PENDING one left from before codes were dropped, or an active one bound to none: each
  // condition names every value it is sent (DynamoDB refuses an unused one).
  for (const from of [{ status: "PENDING" as const, cognitoDeviceKey: "us-east-1_registered" }, { status: "ACTIVE" as const, cognitoDeviceKey: null }]) {
    await accounts.rebindDevice("u", { installationId: DEVICE.installationId, from, cognitoDeviceKey: "us-east-1_new", at: "t", details: { platform: "darwin", appVersion: "1.4.0" } });
    const input = (sent.at(-1) as UpdateCommand).input;
    const text = `${input.UpdateExpression} ${input.ConditionExpression}`;
    for (const name of Object.keys(input.ExpressionAttributeValues ?? {})) assert.ok(text.includes(name), `${from.status}: ${name} is used`);
    for (const name of Object.keys(input.ExpressionAttributeNames ?? {})) assert.ok(text.includes(name), `${from.status}: ${name} is used`);
  }
});

test("a removal is one transaction: the device REMOVED as read, the account's count lowered and its swaps set at its version", async () => {
  const { sent, accounts } = table();
  await accounts.removeDevice("u", { version: 7, installationId: DEVICE.installationId, from: "ACTIVE", at: "2026-10-14T12:00:00Z", recentSwaps: ["2026-10-14T12:00:00Z"] });
  const items = (sent[0] as TransactWriteCommand).input.TransactItems ?? [];
  assert.equal(items.length, 2);
  const [device, account] = items;
  assert.equal(device?.Update?.ConditionExpression, "#status = :from");
  assert.deepEqual(device?.Update?.ExpressionAttributeValues, { ":removed": "REMOVED", ":at": "2026-10-14T12:00:00Z", ":from": "ACTIVE" });
  assert.equal(account?.Update?.ConditionExpression, "attribute_exists(PK) AND #version = :version AND activeDevices >= :one");
  assert.deepEqual(account?.Update?.ExpressionAttributeValues, { ":version": 7, ":one": 1, ":swaps": ["2026-10-14T12:00:00Z"], ":next": 8 });
});

test("a profile claim is one transaction: the claim put if new, and the account's people raised below the plan's; its outcome from which failed", async () => {
  const { sent, accounts } = table();
  assert.equal(await accounts.claimProfile("u", { key: "k", claimedAt: "t", profile: "p", person: "h", anchor: "n" }, 1), "claimed");
  const [claim, account] = (sent[0] as TransactWriteCommand).input.TransactItems ?? [];
  assert.deepEqual(claim?.Put, { TableName: "prequal-checker-test", Item: { PK: "USER#u", SK: "PROFILE#k", claimedAt: "t", profile: "p", person: "h", anchor: "n" }, ConditionExpression: "attribute_not_exists(PK)" });
  assert.equal(account?.Update?.ConditionExpression, "attribute_exists(PK) AND (attribute_not_exists(activeProfiles) OR activeProfiles < :max)");
  const outcome = (err: unknown) =>
    table(() => {
      throw err;
    }).accounts.claimProfile("u", { key: "k", claimedAt: "t" }, 1);
  assert.equal(await outcome(cancelled("ConditionalCheckFailed", "None")), "exists");
  assert.equal(await outcome(cancelled("None", "ConditionalCheckFailed")), "limit");
  assert.equal(await outcome(cancelled("TransactionConflict", "None")), "exists");
});

test("a partial claim is put marked partial with its parts; a move is one transaction from the claim as read, counting a correction or a swap on the account's version", async () => {
  const { sent, accounts } = table();
  await accounts.claimProfile("u", { key: "p", claimedAt: "t", partial: true, parts: ["ssn"], profile: "c", person: "h" }, 2);
  assert.deepEqual(((sent[0] as TransactWriteCommand).input.TransactItems ?? [])[0]?.Put?.Item, { PK: "USER#u", SK: "PROFILE#p", claimedAt: "t", partial: true, parts: ["ssn"], profile: "c", person: "h" });
  // Completed: from the partial claim of the same profile, the people count untouched.
  assert.equal(await accounts.moveProfile("u", { from: { key: "p", partial: true, profile: "c" }, to: { key: "k", claimedAt: "t2", profile: "c", person: "h" } }), "written");
  const [gone, put, ...rest] = (sent[1] as TransactWriteCommand).input.TransactItems ?? [];
  assert.deepEqual(gone?.Delete, {
    TableName: "prequal-checker-test",
    Key: { PK: "USER#u", SK: "PROFILE#p" },
    ConditionExpression: "attribute_exists(PK) AND #partial = :true AND #profile = :from",
    ExpressionAttributeNames: { "#partial": "partial", "#profile": "profile" },
    ExpressionAttributeValues: { ":true": true, ":from": "c" },
  });
  assert.deepEqual(put?.Put, { TableName: "prequal-checker-test", Item: { PK: "USER#u", SK: "PROFILE#k", claimedAt: "t2", profile: "c", person: "h" }, ConditionExpression: "attribute_not_exists(PK)" });
  assert.deepEqual(rest, [], "nothing counted");
  // A swap, of a whole claim from before profiles were kept: counted in the account's person swaps.
  await accounts.moveProfile("u", { from: { key: "old" }, to: { key: "new", claimedAt: "t3", profile: "c", person: "h2" }, counted: { version: 4, field: "recentPersonSwaps", times: ["t3"] } });
  const [released, , account] = (sent[2] as TransactWriteCommand).input.TransactItems ?? [];
  assert.deepEqual([released?.Delete?.ConditionExpression, released?.Delete?.ExpressionAttributeValues], ["attribute_exists(PK) AND attribute_not_exists(#partial) AND attribute_not_exists(#profile)", undefined]);
  assert.deepEqual(account?.Update, {
    TableName: "prequal-checker-test",
    Key: { PK: "USER#u", SK: "ACCOUNT" },
    UpdateExpression: "SET #counted = :times, #version = :next",
    ConditionExpression: "attribute_exists(PK) AND #version = :version",
    ExpressionAttributeNames: { "#version": "version", "#counted": "recentPersonSwaps" },
    ExpressionAttributeValues: { ":version": 4, ":times": ["t3"], ":next": 5 },
  });
  // Any condition failed, or another write on the same items: decide again.
  for (const reasons of [["ConditionalCheckFailed", "None"], ["None", "ConditionalCheckFailed"], ["None", "None", "ConditionalCheckFailed"], ["TransactionConflict", "None"]]) {
    const raced = table(() => {
      throw cancelled(...reasons);
    });
    assert.equal(await raced.accounts.moveProfile("u", { from: { key: "p" }, to: { key: "k", claimedAt: "t" } }), "conflict", reasons.join());
  }
  // Rebound to the profile that claimed it last, its anchor kept where it had none.
  await accounts.rebindProfile("u", "k", { profile: "c2", anchor: "n" });
  assert.deepEqual((sent[3] as UpdateCommand).input, {
    TableName: "prequal-checker-test",
    Key: { PK: "USER#u", SK: "PROFILE#k" },
    UpdateExpression: "SET #profile = :profile, #anchor = if_not_exists(#anchor, :anchor)",
    ConditionExpression: "attribute_exists(PK)",
    ExpressionAttributeNames: { "#profile": "profile", "#anchor": "anchor" },
    ExpressionAttributeValues: { ":profile": "c2", ":anchor": "n" },
  });
});

test("a run makes a draft claim a run's; a removal gives back the profile's drafts as read, and as many people, all or none", async () => {
  const { sent, accounts } = table();
  assert.equal(await accounts.ranProfile("u", "k"), "written");
  assert.deepEqual((sent[0] as UpdateCommand).input, {
    TableName: "prequal-checker-test",
    Key: { PK: "USER#u", SK: "PROFILE#k" },
    UpdateExpression: "REMOVE #draft",
    ConditionExpression: "attribute_exists(PK) AND attribute_exists(#draft)",
    ExpressionAttributeNames: { "#draft": "draft" },
  });
  await accounts.rebindProfile("u", "k", { profile: "c", anchors: ["b", "s"], ran: true });
  assert.deepEqual([(sent[1] as UpdateCommand).input.UpdateExpression, (sent[1] as UpdateCommand).input.ExpressionAttributeValues], ["SET #profile = :profile, #anchors = if_not_exists(#anchors, :anchors) REMOVE #draft", { ":profile": "c", ":anchors": ["b", "s"] }]);
  assert.equal(await accounts.releaseProfiles("u", []), "written");
  assert.equal(sent.length, 2, "nothing to give back: nothing sent");
  await accounts.releaseProfiles("u", [{ key: "k", claimedAt: "t", profile: "c", draft: true }, { key: "k2", claimedAt: "t", profile: "c", draft: true }]);
  const [first, , account] = (sent[2] as TransactWriteCommand).input.TransactItems ?? [];
  assert.deepEqual(first?.Delete, {
    TableName: "prequal-checker-test",
    Key: { PK: "USER#u", SK: "PROFILE#k" },
    ConditionExpression: "attribute_exists(PK) AND #draft = :true AND #profile = :profile",
    ExpressionAttributeNames: { "#draft": "draft", "#profile": "profile" },
    ExpressionAttributeValues: { ":true": true, ":profile": "c" },
  });
  assert.deepEqual(account?.Update, { TableName: "prequal-checker-test", Key: { PK: "USER#u", SK: "ACCOUNT" }, UpdateExpression: "SET activeProfiles = activeProfiles - :n", ConditionExpression: "attribute_exists(PK) AND activeProfiles >= :n", ExpressionAttributeValues: { ":n": 2 } });
  const raced = table(() => {
    throw cancelled("ConditionalCheckFailed", "None", "None");
  });
  assert.equal(await raced.accounts.releaseProfiles("u", [{ key: "k", claimedAt: "t", profile: "c", draft: true }]), "conflict");
});

test("the owner's limits set the ENTITLEMENTS item's people and computers, \"plan\" removing one, with who and when, and their record in one transaction", async () => {
  const { sent, accounts } = table();
  const audit = { at: "t", actor: "o", action: "limits.set" as const, target: "u", maxProfiles: 3, maxDevices: "plan" as const };
  await accounts.setLimits("u", { settings: { maxProfiles: 3, maxDevices: "plan" }, at: "t", by: "o" }, audit);
  const [limits, record] = (sent[0] as TransactWriteCommand).input.TransactItems ?? [];
  assert.deepEqual(limits?.Update, {
    TableName: "prequal-checker-test",
    Key: { PK: "USER#u", SK: "ENTITLEMENTS" },
    UpdateExpression: "SET #maxProfiles = :maxProfiles, #grantedBy = :grantedBy, #grantedAt = :grantedAt, #reason = :reason REMOVE #maxDevices",
    ExpressionAttributeNames: { "#maxProfiles": "maxProfiles", "#grantedBy": "grantedBy", "#grantedAt": "grantedAt", "#reason": "reason", "#maxDevices": "maxDevices" },
    ExpressionAttributeValues: { ":maxProfiles": 3, ":grantedBy": "o", ":grantedAt": "t", ":reason": "set from the Admin panel" },
  });
  assert.deepEqual([record?.Put?.Item?.PK, record?.Put?.Item?.action, record?.Put?.Item?.maxProfiles], ["AUDIT", "limits.set", 3]);
  // Any number: null, kept as one.
  await accounts.setLimits("u", { settings: { maxProfiles: null, maxDevices: 4 }, at: "t", by: "o" }, audit);
  assert.deepEqual(((sent[1] as TransactWriteCommand).input.TransactItems ?? [])[0]?.Update?.ExpressionAttributeValues, { ":maxProfiles": null, ":maxDevices": 4, ":grantedBy": "o", ":grantedAt": "t", ":reason": "set from the Admin panel" });
  // With an invite: the grant, the limits and the record, together.
  await accounts.grantTester("u", { grantedBy: "o", grantedAt: "t" }, audit, { settings: { maxProfiles: 3, maxDevices: "plan" }, at: "t", by: "o" });
  assert.deepEqual(((sent[2] as TransactWriteCommand).input.TransactItems ?? []).map((item) => Object.keys(item)[0]), ["Put", "Update", "Put"]);
  await accounts.inviteBusiness("u", { invitedBy: "o", invitedAt: "t", priceCents: 100, priceId: "p" }, audit, { settings: { maxProfiles: 3, maxDevices: "plan" }, at: "t", by: "o" });
  assert.deepEqual(((sent[3] as TransactWriteCommand).input.TransactItems ?? []).map((item) => Object.keys(item)[0]), ["Put", "Update", "Put"]);
});

test("the owner's computers and people are counted with no limit in the condition", async () => {
  const { sent, accounts } = table();
  await accounts.registerDevice("u", { version: 3, device: DEVICE, was: null, maxDevices: null });
  const account = ((sent[0] as TransactWriteCommand).input.TransactItems ?? [])[1]?.Update;
  assert.equal(account?.ConditionExpression, "attribute_exists(PK) AND #version = :version");
  assert.equal(account?.UpdateExpression, "SET activeDevices = if_not_exists(activeDevices, :zero) + :one, #version = :next");
  assert.equal(account?.ExpressionAttributeValues?.[":max"], undefined);
  await accounts.claimProfile("u", { key: "k", claimedAt: "t" }, null);
  const people = ((sent[1] as TransactWriteCommand).input.TransactItems ?? [])[1]?.Update;
  assert.deepEqual([people?.ConditionExpression, people?.ExpressionAttributeValues], ["attribute_exists(PK)", { ":zero": 0, ":one": 1 }]);
});

test("a tester's grant is put with its record in one transaction, in GSI1 under TESTERS; cancelling it is conditional on a grant not yet cancelled", async () => {
  const { sent, accounts } = table();
  const audit = { at: "2026-10-14T12:00:00Z", actor: "owner", action: "tester.invite" as const, target: "u", endsAt: "none", invited: true };
  await accounts.grantTester("u", { grantedBy: "owner", grantedAt: "2026-10-14T12:00:00Z", endsAt: "2026-11-30T00:00:00Z" }, audit);
  const [grant, record] = (sent[0] as TransactWriteCommand).input.TransactItems ?? [];
  assert.deepEqual(grant?.Put, { TableName: "prequal-checker-test", Item: { PK: "USER#u", SK: "TESTER", GSI1PK: "TESTERS", GSI1SK: "USER#u", grantedBy: "owner", grantedAt: "2026-10-14T12:00:00Z", endsAt: "2026-11-30T00:00:00Z" } });
  assert.equal(record?.Put?.Item?.PK, "AUDIT");
  assert.match(String(record?.Put?.Item?.SK), /^2026-10-14T12:00:00Z#[0-9a-f-]{36}$/);
  assert.deepEqual({ ...record?.Put?.Item, PK: undefined, SK: undefined }, { ...audit, PK: undefined, SK: undefined });
  assert.equal(record?.Put?.ConditionExpression, "attribute_not_exists(PK)");
  assert.equal(await accounts.cancelTester("u", { at: "t", by: "owner" }, { ...audit, action: "tester.cancel" }), "written");
  const [cancel] = (sent[1] as TransactWriteCommand).input.TransactItems ?? [];
  assert.deepEqual(cancel?.Update, { TableName: "prequal-checker-test", Key: { PK: "USER#u", SK: "TESTER" }, UpdateExpression: "SET cancelledAt = :at, cancelledBy = :by", ConditionExpression: "attribute_exists(PK) AND attribute_not_exists(cancelledAt)", ExpressionAttributeValues: { ":at": "t", ":by": "owner" } });
  const failing = table(() => {
    throw cancelled("ConditionalCheckFailed", "None");
  });
  assert.equal(await failing.accounts.cancelTester("u", { at: "t", by: "owner" }, audit), "conflict");
});

test("the testers are listed from GSI1, every page, each the account of its own key", async () => {
  const pages = [
    { Items: [{ PK: "USER#a", SK: "TESTER", GSI1PK: "TESTERS", GSI1SK: "USER#a", grantedBy: "o", grantedAt: "t1" }], LastEvaluatedKey: { PK: "USER#a", SK: "TESTER", GSI1PK: "TESTERS", GSI1SK: "USER#a" } },
    { Items: [{ PK: "USER#b", SK: "TESTER", GSI1PK: "TESTERS", GSI1SK: "USER#b", grantedBy: "o", grantedAt: "t2", cancelledAt: "t3", userId: "someone-else" }, { PK: "PLAN#pro", SK: "ENTITLEMENTS", GSI1PK: "TESTERS" }] },
  ];
  const { sent, accounts } = table(() => pages.shift());
  assert.deepEqual(await accounts.testers(), [
    { grantedBy: "o", grantedAt: "t1", userId: "a" },
    { grantedBy: "o", grantedAt: "t2", cancelledAt: "t3", userId: "b" },
  ]);
  assert.deepEqual((sent[0] as QueryCommand).input, { TableName: "prequal-checker-test", IndexName: "GSI1", KeyConditionExpression: "GSI1PK = :index", ExpressionAttributeValues: { ":index": "TESTERS" } });
  assert.deepEqual((sent[1] as QueryCommand).input.ExclusiveStartKey, { PK: "USER#a", SK: "TESTER", GSI1PK: "TESTERS", GSI1SK: "USER#a" });
});

test("the Business invitations are listed from GSI1, each the account of its own key; an invitation is put only where none still runs", async () => {
  const { sent, accounts } = table(() => ({ Items: [{ PK: "USER#a", SK: "BUSINESS", GSI1PK: "BUSINESS", GSI1SK: "USER#a", invitedBy: "o", invitedAt: "t1", priceCents: 49900, priceId: "price_1", userId: "someone-else" }, { PK: "USER#b", SK: "TESTER", GSI1PK: "BUSINESS" }] }));
  assert.deepEqual(await accounts.businesses(), [{ invitedBy: "o", invitedAt: "t1", priceCents: 49900, priceId: "price_1", userId: "a" }]);
  assert.deepEqual((sent[0] as QueryCommand).input, { TableName: "prequal-checker-test", IndexName: "GSI1", KeyConditionExpression: "GSI1PK = :index", ExpressionAttributeValues: { ":index": "BUSINESS" } });
  const invite = { invitedBy: "o", invitedAt: "2026-10-14T12:00:00Z", priceCents: 49900, priceId: "price_1" };
  assert.equal(await accounts.inviteBusiness("u", invite, { at: invite.invitedAt, actor: "o", action: "business.invite", target: "u", priceCents: 49900 }), "written");
  const put = (sent[1] as unknown as { input: { TransactItems: Array<{ Put: { Item: Record<string, unknown>; ConditionExpression: string; ExpressionAttributeValues: Record<string, unknown> } }> } }).input.TransactItems[0]!.Put;
  assert.deepEqual([put.Item.GSI1PK, put.Item.GSI1SK, put.Item.SK, put.ConditionExpression, put.ExpressionAttributeValues], ["BUSINESS", "USER#u", "BUSINESS", "attribute_not_exists(PK) OR endsAt <= :at", { ":at": "2026-10-14T12:00:00Z" }]);
});

test("the profile salt is set only if there is none, on an account that exists", async () => {
  const { sent, accounts } = table(() => ({ Attributes: { profileSalt: "kept" } }));
  assert.equal(await accounts.profileSalt("u", "new"), "kept");
  assert.deepEqual((sent[0] as UpdateCommand).input, {
    TableName: "prequal-checker-test",
    Key: { PK: "USER#u", SK: "ACCOUNT" },
    UpdateExpression: "SET profileSalt = if_not_exists(profileSalt, :salt)",
    ConditionExpression: "attribute_exists(PK)",
    ExpressionAttributeValues: { ":salt": "new" },
    ReturnValues: "UPDATED_NEW",
  });
  const none = table(() => {
    throw Object.assign(new Error("failed"), { name: "ConditionalCheckFailedException" });
  });
  assert.equal(await none.accounts.profileSalt("u", "new"), null);
});

const LEASE = { installationId: DEVICE.installationId, sessionId: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a", acquiredAt: "2026-10-14T12:00:00Z", renewedAt: "2026-10-14T12:00:00Z", leaseUntil: "2026-10-14T12:05:00Z", expiresAt: 1_792_000_000 };

test("the session lease is one conditional put: none, this installation's, or run out; a takeover the holding read, or run out; a release only the holder's", async () => {
  const { sent, accounts } = table();
  assert.equal(await accounts.putLease("u", LEASE, "2026-10-14T12:00:00Z"), "written");
  const put = sent[0] as PutCommand;
  assert.deepEqual(put.input, {
    TableName: "prequal-checker-test",
    Item: { PK: "USER#u", SK: "LEASE", ...LEASE },
    ConditionExpression: "attribute_not_exists(PK) OR installationId = :installation OR leaseUntil <= :now",
    ExpressionAttributeValues: { ":installation": DEVICE.installationId, ":now": "2026-10-14T12:00:00Z" },
  });
  await accounts.takeOver("u", { lease: { ...LEASE, takenOverFrom: "other" }, fromSessionId: "held", now: "2026-10-14T12:00:00Z" });
  const takeover = (sent[1] as PutCommand).input;
  assert.equal(takeover.ConditionExpression, "attribute_not_exists(PK) OR leaseUntil <= :now OR sessionId = :from");
  assert.deepEqual(takeover.ExpressionAttributeValues, { ":now": "2026-10-14T12:00:00Z", ":from": "held" });
  assert.deepEqual(takeover.Item?.takenOverFrom, "other");
  await accounts.releaseLease("u", DEVICE.installationId);
  assert.deepEqual((sent[2] as DeleteCommand).input, { TableName: "prequal-checker-test", Key: { PK: "USER#u", SK: "LEASE" }, ConditionExpression: "installationId = :installation", ExpressionAttributeValues: { ":installation": DEVICE.installationId } });
  // Another installation's lease, still running: the put loses, and says so.
  const held = table(() => {
    throw Object.assign(new Error("failed"), { name: "ConditionalCheckFailedException" });
  });
  assert.equal(await held.accounts.putLease("u", LEASE, "2026-10-14T12:00:00Z"), "conflict");
  assert.equal(await held.accounts.releaseLease("u", DEVICE.installationId), "conflict");
});

test("an account's lease is sorted into its record; a takeover code left from before is not", async () => {
  const { accounts } = table(() => ({ Items: [{ PK: "USER#u", SK: "LEASE", ...LEASE }, { PK: "USER#u", SK: `TAKEOVER#${DEVICE.installationId}`, codeHash: "h", attempts: 0, expiresAt: 1 }] }));
  const record = await accounts.record("u");
  assert.equal(record.lease?.sessionId, LEASE.sessionId);
  assert.deepEqual([record.devices, record.profiles], [[], []]);
});

test("every write names in its expressions each name and value it is sent, as DynamoDB refuses one unused, and names no reserved word bare", async () => {
  const { sent, accounts } = table(() => ({ Attributes: { profileSalt: "s" } }));
  const details = { platform: "darwin", appVersion: "1.4.0", label: "Mac" };
  await accounts.registerDevice("u", { version: 0, device: DEVICE, was: null, maxDevices: 1 });
  await accounts.registerDevice("u", { version: 2, device: DEVICE, was: "REMOVED", maxDevices: 1 });
  for (const cognitoDeviceKey of ["us-east-1_a", null]) for (const status of ["PENDING", "ACTIVE"] as const) await accounts.rebindDevice("u", { installationId: DEVICE.installationId, from: { status, cognitoDeviceKey }, cognitoDeviceKey: "us-east-1_b", at: "t", details });
  await accounts.touchDevice("u", DEVICE.installationId, { cognitoDeviceKey: "us-east-1_b", at: "t", details });
  await accounts.touchDevice("u", DEVICE.installationId, { cognitoDeviceKey: "us-east-1_b", at: "t", details, computer: "k" });
  await accounts.rebindDevice("u", { installationId: DEVICE.installationId, from: { status: "ACTIVE", cognitoDeviceKey: "us-east-1_a" }, cognitoDeviceKey: "us-east-1_b", at: "t", details, computer: "k" });
  for (const replacing of [["a"], ["a", "b"]]) await accounts.registerDevice("u", { version: 2, device: DEVICE, was: null, maxDevices: 1, replacing });
  await accounts.retireDevices("u", { version: 0, devices: [{ installationId: "a", keptBy: "b" }], at: "t" });
  for (const from of ["PENDING", "ACTIVE"] as const) await accounts.removeDevice("u", { version: 0, installationId: DEVICE.installationId, from, at: "t", recentSwaps: [] });
  await accounts.claimProfile("u", { key: "k", claimedAt: "t", installationId: DEVICE.installationId, partial: true, parts: [], profile: "c", person: "h" }, 1);
  for (const from of [{ key: "p", partial: true as const, profile: "c" }, { key: "p", profile: "c" }, { key: "p" }]) {
    await accounts.moveProfile("u", { from, to: { key: "k", claimedAt: "t" } });
    await accounts.moveProfile("u", { from, to: { key: "k", claimedAt: "t" }, counted: { version: 0, field: "recentCorrections", times: ["t"] } });
  }
  for (const anchor of ["n", undefined]) for (const anchors of [["b", "s"], undefined]) for (const ran of [true, false]) await accounts.rebindProfile("u", "k", { profile: "c", ...(anchor ? { anchor } : {}), ...(anchors ? { anchors } : {}), ran });
  await accounts.ranProfile("u", "k");
  await accounts.releaseProfiles("u", [{ key: "k", claimedAt: "t", profile: "c", draft: true }, { key: "k2", claimedAt: "t", profile: "c", draft: true }]);
  for (const settings of [{ maxProfiles: 3, maxDevices: "plan" as const }, { maxProfiles: "plan" as const, maxDevices: null }, { maxProfiles: "plan" as const, maxDevices: "plan" as const }, { maxProfiles: 5, maxDevices: 2 }]) {
    await accounts.setLimits("u", { settings, at: "t", by: "o" }, { at: "t", actor: "o", action: "limits.set", target: "u" });
  }
  await accounts.grantTester("u", { grantedBy: "o", grantedAt: "t" }, { at: "t", actor: "o", action: "tester.invite", target: "u" }, { settings: { maxProfiles: 3, maxDevices: "plan" }, at: "t", by: "o" });
  await accounts.inviteBusiness("u", { invitedBy: "o", invitedAt: "t", priceCents: 100, priceId: "p" }, { at: "t", actor: "o", action: "business.invite", target: "u" }, { settings: { maxProfiles: null, maxDevices: 4 }, at: "t", by: "o" });
  for (const last of [true, false]) for (const seen of [0, 3]) await accounts.takeTrialSignup("u", { profile: "p", site: "s", person: "h", at: "t", seen, last });
  await accounts.startTrial("u", TRIAL);
  await accounts.acceptTerms("u", { version: "2026-10", at: "t", installationId: null, network: null });
  await accounts.signOutBefore("u", "t");
  // The owner's: no limit to name.
  await accounts.registerDevice("u", { version: 1, device: DEVICE, was: null, maxDevices: null });
  await accounts.claimProfile("u", { key: "k", claimedAt: "t" }, null);
  await accounts.profileSalt("u", "s");
  await accounts.grantTester("u", { grantedBy: "o", grantedAt: "t" }, { at: "t", actor: "o", action: "tester.invite", target: "u" });
  await accounts.cancelTester("u", { at: "t", by: "o" }, { at: "t", actor: "o", action: "tester.cancel", target: "u" });
  await accounts.putLease("u", LEASE, "2026-10-14T12:00:00Z");
  for (const fromSessionId of ["s", null]) await accounts.takeOver("u", { lease: LEASE, fromSessionId, now: "t" });
  await accounts.releaseLease("u", DEVICE.installationId);
  type Write = { UpdateExpression?: string; ConditionExpression?: string; ExpressionAttributeNames?: Record<string, string>; ExpressionAttributeValues?: Record<string, unknown> };
  const writes = sent.flatMap((command): Write[] => {
    const input = command.input as Write & { TransactItems?: Array<Record<string, Write | undefined>> };
    return input.TransactItems ? input.TransactItems.flatMap((item) => Object.values(item).filter((write): write is Write => !!write)) : [input];
  });
  assert.ok(writes.length > 15);
  for (const write of writes) {
    const text = `${write.UpdateExpression ?? ""} ${write.ConditionExpression ?? ""}`;
    for (const name of [...Object.keys(write.ExpressionAttributeNames ?? {}), ...Object.keys(write.ExpressionAttributeValues ?? {})]) assert.match(text, new RegExp(`${name}(?![A-Za-z0-9_])`), `${name} in ${text}`);
    assert.deepEqual(reservedIn(text), [], text);
  }
  // The reads' too.
  await accounts.record("u");
  await accounts.testers();
  for (const command of sent) {
    const input = command.input as { KeyConditionExpression?: string; FilterExpression?: string; ProjectionExpression?: string };
    const text = `${input.KeyConditionExpression ?? ""} ${input.FilterExpression ?? ""} ${input.ProjectionExpression ?? ""}`;
    assert.deepEqual(reservedIn(text), [], text);
  }
  // As the check that would have caught it: `partial` and `status` named bare.
  assert.deepEqual(reservedIn("partial = :true AND attribute_exists(PK) AND #status = :s"), ["partial"]);
});
