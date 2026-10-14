import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import type { DeleteCommand, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { GetSecretValueCommand } from "@aws-sdk/client-secrets-manager";
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Registration, type Sender, tableAccounts } from "../src/lib/accounts.ts";
import { computerKeyOf, fingerprintSecret } from "../src/lib/computers.ts";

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
const TRIAL = { plan: "pro" as const, startedAt: "2026-10-14T12:00:00Z", endsAt: "2026-10-15T12:00:00Z", installationId: "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b", computer: "k3y" };

test("an account's record is one consistent query on its partition, every page of it, sorted into its items", async () => {
  const pages = [
    { Items: [{ PK: "USER#u", SK: "ACCOUNT", termsVersion: "2026-10" }, { PK: "USER#u", SK: "ENTITLEMENTS", maxDevices: 3 }, { PK: "USER#u", SK: "SUBSCRIPTION", status: "ACTIVE", plan: "pro" }], LastEvaluatedKey: { PK: "USER#u", SK: "SUBSCRIPTION" } },
    { Items: [{ PK: "USER#u", SK: "TERMS#2026-10", acceptedAt: "2026-10-14T00:00:00Z" }, { PK: "USER#u", SK: "TRIAL", plan: "pro", startedAt: "a", endsAt: "b" }, { PK: "USER#u", SK: "TESTER", grantedBy: "o", grantedAt: "c" }] },
  ];
  const { sent, accounts } = table(() => pages.shift());
  const record = await accounts.record("u");
  assert.deepEqual(record, {
    account: { PK: "USER#u", SK: "ACCOUNT", termsVersion: "2026-10" },
    trial: { PK: "USER#u", SK: "TRIAL", plan: "pro", startedAt: "a", endsAt: "b" },
    subscription: { PK: "USER#u", SK: "SUBSCRIPTION", status: "ACTIVE", plan: "pro" },
    tester: { PK: "USER#u", SK: "TESTER", grantedBy: "o", grantedAt: "c" },
    entitlements: { PK: "USER#u", SK: "ENTITLEMENTS", maxDevices: 3 },
    devices: [],
    codes: [],
    profiles: [],
    lease: null,
    takeovers: [],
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
  assert.deepEqual(await table(() => ({ Items: [] })).accounts.record("u"), { account: null, trial: null, subscription: null, tester: null, entitlements: null, devices: [], codes: [], profiles: [], lease: null, takeovers: [] });
});

test("a plan's entitlements are its PLAN# item, read as it is", async () => {
  const { sent, accounts } = table(() => ({ Item: { PK: "PLAN#pro", SK: "ENTITLEMENTS", maxDevices: 4 } }));
  assert.deepEqual(await accounts.plan("pro"), { PK: "PLAN#pro", SK: "ENTITLEMENTS", maxDevices: 4 });
  assert.deepEqual(sent.map((command) => command.input), [{ TableName: "prequal-checker-test", Key: { PK: "PLAN#pro", SK: "ENTITLEMENTS" } }]);
});

test("a plan without its item is seeded from the code's defaults, never over one written meanwhile", async () => {
  const { sent, accounts } = table();
  assert.deepEqual(await accounts.plan("starter"), { PK: "PLAN#starter", SK: "ENTITLEMENTS", maxDevices: 1, maxProfiles: 1, swapsPer30Days: 2, trialHours: 24 });
  assert.deepEqual((sent[1] as PutCommand).input, {
    TableName: "prequal-checker-test",
    Item: { PK: "PLAN#starter", SK: "ENTITLEMENTS", maxDevices: 1, maxProfiles: 1, swapsPer30Days: 2, trialHours: 24 },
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
    Item: { PK: "USER#u", SK: "TRIAL", plan: "pro", startedAt: "2026-10-14T12:00:00Z", endsAt: "2026-10-15T12:00:00Z", computer: "k3y", installationId: TRIAL.installationId },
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

const DEVICE = { installationId: "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b", status: "PENDING" as const, platform: "darwin", appVersion: "1.4.0", registeredAt: "2026-10-14T12:00:00Z", cognitoDeviceKey: "us-east-1_k" };
const CODE = { installationId: DEVICE.installationId, codeHash: "h", attempts: 0, sentAt: "2026-10-14T12:00:00Z", sentTo: "s•••@example.com", expiresAt: 1_791_993_600 };

test("an account's devices, codes and profile claims are sorted into its record, each named by its sort key", async () => {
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
  assert.deepEqual(record.codes.map((code) => [code.installationId, code.attempts]), [[DEVICE.installationId, 1]]);
  assert.deepEqual(record.profiles.map((profile) => profile.key), ["key1"]);
});

test("a registration is one transaction: the device put if new, its code, and the account's count raised below the plan's limit at its version", async () => {
  const { sent, accounts } = table();
  assert.equal(await accounts.registerDevice("u", { version: 3, device: DEVICE, was: null, maxDevices: 2, code: CODE, recentCodes: ["2026-10-14T12:00:00Z"] }), "written");
  const [device, code, account] = (sent[0] as TransactWriteCommand).input.TransactItems ?? [];
  assert.deepEqual(device?.Put, {
    TableName: "prequal-checker-test",
    Item: { PK: "USER#u", SK: `DEVICE#${DEVICE.installationId}`, GSI1PK: `INSTALLATION#${DEVICE.installationId}`, GSI1SK: "USER#u", ...DEVICE },
    ConditionExpression: "attribute_not_exists(PK)",
  });
  assert.deepEqual(code?.Put, { TableName: "prequal-checker-test", Item: { PK: "USER#u", SK: `VERIFY#${DEVICE.installationId}`, ...CODE } });
  assert.equal(account?.Update?.ConditionExpression, "attribute_exists(PK) AND #version = :version AND (attribute_not_exists(activeDevices) OR activeDevices < :max)");
  assert.equal(account?.Update?.UpdateExpression, "SET activeDevices = if_not_exists(activeDevices, :zero) + :one, recentCodes = :codes, #version = :next");
  assert.deepEqual(account?.Update?.ExpressionAttributeValues, { ":version": 3, ":zero": 0, ":one": 1, ":codes": ["2026-10-14T12:00:00Z"], ":next": 4, ":max": 2 });
  // A removed device coming back, on an account never changed before.
  const back = table();
  await back.accounts.registerDevice("u", { version: 0, device: DEVICE, was: "REMOVED", maxDevices: 1, code: CODE, recentCodes: [] });
  const [again, , first] = (back.sent[0] as TransactWriteCommand).input.TransactItems ?? [];
  assert.equal(again?.Put?.ConditionExpression, "#status = :removed");
  assert.match(first?.Update?.ConditionExpression ?? "", /attribute_not_exists\(#version\)/);
});

test("a code that couldn't be emailed is taken back: its item, if still the one written, and the account's sends, at the version its write left", async () => {
  const { sent, accounts } = table();
  assert.equal(await accounts.withdrawCode("u", { version: 4, installationId: DEVICE.installationId, codeHash: "h", recentCodes: ["2026-10-14T11:00:00Z"] }), "written");
  const [code, account] = (sent[0] as TransactWriteCommand).input.TransactItems ?? [];
  assert.deepEqual(code?.Delete, { TableName: "prequal-checker-test", Key: { PK: "USER#u", SK: `VERIFY#${DEVICE.installationId}` }, ConditionExpression: "codeHash = :hash", ExpressionAttributeValues: { ":hash": "h" } });
  assert.equal(account?.Update?.UpdateExpression, "SET recentCodes = :codes, #version = :next");
  assert.equal(account?.Update?.ConditionExpression, "attribute_exists(PK) AND #version = :version");
  assert.deepEqual(account?.Update?.ExpressionAttributeValues, { ":version": 4, ":codes": ["2026-10-14T11:00:00Z"], ":next": 5 });
  await accounts.withdrawCode("u", { version: 2, installationId: DEVICE.installationId, codeHash: "h", recentCodes: [], kind: "takeover" });
  assert.deepEqual(((sent[1] as TransactWriteCommand).input.TransactItems ?? [])[0]?.Delete?.Key, { PK: "USER#u", SK: `TAKEOVER#${DEVICE.installationId}` });
  const lost = table(() => {
    throw cancelled("ConditionalCheckFailed", "None");
  });
  assert.equal(await lost.accounts.withdrawCode("u", { version: 4, installationId: DEVICE.installationId, codeHash: "h", recentCodes: [] }), "conflict");
});

test("a conditional write that loses answers conflict; any other failure is thrown", async () => {
  const failing = (err: unknown) =>
    table(() => {
      throw err;
    }).accounts;
  const args: Registration = { version: 1, device: DEVICE, was: null, maxDevices: 1, code: CODE, recentCodes: [] };
  assert.equal(await failing(cancelled("None", "None", "ConditionalCheckFailed")).registerDevice("u", args), "conflict");
  assert.equal(await failing(cancelled("TransactionConflict", "None", "None")).registerDevice("u", args), "conflict");
  assert.equal(await failing(Object.assign(new Error("failed"), { name: "ConditionalCheckFailedException" })).countAttempt("u", DEVICE.installationId, 2), "conflict");
  await assert.rejects(failing(cancelled("None", "ThrottlingError", "None")).registerDevice("u", args), TransactionCanceledException);
  await assert.rejects(failing(new Error("no network")).countAttempt("u", DEVICE.installationId, 2), /no network/);
});

test("a wrong code is counted only against the attempts read; a right one activates the device and takes the code, both as read", async () => {
  const { sent, accounts } = table();
  await accounts.countAttempt("u", DEVICE.installationId, 2);
  assert.deepEqual((sent[0] as UpdateCommand).input, { TableName: "prequal-checker-test", Key: { PK: "USER#u", SK: `VERIFY#${DEVICE.installationId}` }, UpdateExpression: "SET attempts = :next", ConditionExpression: "attempts = :seen", ExpressionAttributeValues: { ":next": 3, ":seen": 2 } });
  await accounts.verifyDevice("u", { installationId: DEVICE.installationId, from: { status: "ACTIVE", cognitoDeviceKey: "us-east-1_old" }, cognitoDeviceKey: "us-east-1_new", codeHash: "h", attempts: 1, at: "t", details: { platform: "darwin", appVersion: "1.4.0" } });
  const [device, code] = (sent[1] as TransactWriteCommand).input.TransactItems ?? [];
  assert.equal(device?.Update?.ConditionExpression, "#status = :active AND #cognitoDeviceKey = :previous");
  assert.match(device?.Update?.UpdateExpression ?? "", /^SET #status = :status, #cognitoDeviceKey = :cognitoDeviceKey, #verifiedAt = :verifiedAt/);
  assert.equal(device?.Update?.ExpressionAttributeValues?.[":previous"], "us-east-1_old");
  assert.deepEqual(code?.Delete, { TableName: "prequal-checker-test", Key: { PK: "USER#u", SK: `VERIFY#${DEVICE.installationId}` }, ConditionExpression: "codeHash = :hash AND attempts = :seen", ExpressionAttributeValues: { ":hash": "h", ":seen": 1 } });
  // A pending one, registered from a sign-in of its own: its condition is its status alone, and
  // names every value it is sent (DynamoDB refuses an unused one, as dev's first code showed).
  for (const from of [{ status: "PENDING" as const, cognitoDeviceKey: "us-east-1_registered" }, { status: "ACTIVE" as const, cognitoDeviceKey: null }]) {
    await accounts.verifyDevice("u", { installationId: DEVICE.installationId, from, cognitoDeviceKey: "us-east-1_new", codeHash: "h", attempts: 0, at: "t", details: { platform: "darwin", appVersion: "1.4.0" } });
    const update = ((sent.at(-1) as TransactWriteCommand).input.TransactItems ?? [])[0]?.Update;
    const text = `${update?.UpdateExpression} ${update?.ConditionExpression}`;
    for (const name of Object.keys(update?.ExpressionAttributeValues ?? {})) assert.ok(text.includes(name), `${from.status}: ${name} is used`);
    for (const name of Object.keys(update?.ExpressionAttributeNames ?? {})) assert.ok(text.includes(name), `${from.status}: ${name} is used`);
  }
});

test("a removal is one transaction: the device REMOVED as read, the account's count lowered and its swaps set at its version, the code gone", async () => {
  const { sent, accounts } = table();
  await accounts.removeDevice("u", { version: 7, installationId: DEVICE.installationId, from: "ACTIVE", at: "2026-10-14T12:00:00Z", recentSwaps: ["2026-10-14T12:00:00Z"] });
  const [device, account, code] = (sent[0] as TransactWriteCommand).input.TransactItems ?? [];
  assert.equal(device?.Update?.ConditionExpression, "#status = :from");
  assert.deepEqual(device?.Update?.ExpressionAttributeValues, { ":removed": "REMOVED", ":at": "2026-10-14T12:00:00Z", ":from": "ACTIVE" });
  assert.equal(account?.Update?.ConditionExpression, "attribute_exists(PK) AND #version = :version AND activeDevices >= :one");
  assert.deepEqual(account?.Update?.ExpressionAttributeValues, { ":version": 7, ":one": 1, ":swaps": ["2026-10-14T12:00:00Z"], ":next": 8 });
  assert.deepEqual(code?.Delete, { TableName: "prequal-checker-test", Key: { PK: "USER#u", SK: `VERIFY#${DEVICE.installationId}` } });
});

test("a profile claim is one transaction: the claim put if new, and the account's people raised below the plan's; its outcome from which failed", async () => {
  const { sent, accounts } = table();
  assert.equal(await accounts.claimProfile("u", { key: "k", at: "t", installationId: null, maxProfiles: 1 }), "claimed");
  const [claim, account] = (sent[0] as TransactWriteCommand).input.TransactItems ?? [];
  assert.deepEqual(claim?.Put, { TableName: "prequal-checker-test", Item: { PK: "USER#u", SK: "PROFILE#k", claimedAt: "t" }, ConditionExpression: "attribute_not_exists(PK)" });
  assert.equal(account?.Update?.ConditionExpression, "attribute_exists(PK) AND (attribute_not_exists(activeProfiles) OR activeProfiles < :max)");
  const outcome = (err: unknown) =>
    table(() => {
      throw err;
    }).accounts.claimProfile("u", { key: "k", at: "t", installationId: null, maxProfiles: 1 });
  assert.equal(await outcome(cancelled("ConditionalCheckFailed", "None")), "exists");
  assert.equal(await outcome(cancelled("None", "ConditionalCheckFailed")), "limit");
  assert.equal(await outcome(cancelled("TransactionConflict", "None")), "exists");
});

test("the owner's computers and people are counted with no limit in the condition", async () => {
  const { sent, accounts } = table();
  await accounts.registerDevice("u", { version: 3, device: DEVICE, was: null, maxDevices: null, code: CODE, recentCodes: [] });
  const account = ((sent[0] as TransactWriteCommand).input.TransactItems ?? [])[2]?.Update;
  assert.equal(account?.ConditionExpression, "attribute_exists(PK) AND #version = :version");
  assert.equal(account?.UpdateExpression, "SET activeDevices = if_not_exists(activeDevices, :zero) + :one, recentCodes = :codes, #version = :next");
  assert.equal(account?.ExpressionAttributeValues?.[":max"], undefined);
  await accounts.claimProfile("u", { key: "k", at: "t", installationId: null, maxProfiles: null });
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
  assert.deepEqual((sent[0] as QueryCommand).input, { TableName: "prequal-checker-test", IndexName: "GSI1", KeyConditionExpression: "GSI1PK = :testers", ExpressionAttributeValues: { ":testers": "TESTERS" } });
  assert.deepEqual((sent[1] as QueryCommand).input.ExclusiveStartKey, { PK: "USER#a", SK: "TESTER", GSI1PK: "TESTERS", GSI1SK: "USER#a" });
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

test("the session lease is one conditional put: none, this installation's, or run out; a takeover also takes its code as read; a release only the holder's", async () => {
  const { sent, accounts } = table();
  assert.equal(await accounts.putLease("u", LEASE, "2026-10-14T12:00:00Z"), "written");
  const put = sent[0] as PutCommand;
  assert.deepEqual(put.input, {
    TableName: "prequal-checker-test",
    Item: { PK: "USER#u", SK: "LEASE", ...LEASE },
    ConditionExpression: "attribute_not_exists(PK) OR installationId = :installation OR leaseUntil <= :now",
    ExpressionAttributeValues: { ":installation": DEVICE.installationId, ":now": "2026-10-14T12:00:00Z" },
  });
  await accounts.takeOver("u", { lease: { ...LEASE, takenOverFrom: "other" }, fromSessionId: "held", now: "2026-10-14T12:00:00Z", codeHash: "h", attempts: 1 });
  const [lease, code] = (sent[1] as TransactWriteCommand).input.TransactItems ?? [];
  assert.equal(lease?.Put?.ConditionExpression, "attribute_not_exists(PK) OR leaseUntil <= :now OR sessionId = :from");
  assert.deepEqual(lease?.Put?.Item?.takenOverFrom, "other");
  assert.deepEqual(code?.Delete?.Key, { PK: "USER#u", SK: `TAKEOVER#${DEVICE.installationId}` });
  assert.equal(code?.Delete?.ConditionExpression, "codeHash = :hash AND attempts = :seen");
  await accounts.sendTakeoverCode("u", { version: 2, code: CODE, recentCodes: ["t"] });
  const [kept, account] = (sent[2] as TransactWriteCommand).input.TransactItems ?? [];
  assert.deepEqual(kept?.Put?.Item?.SK, `TAKEOVER#${DEVICE.installationId}`);
  assert.equal(account?.Update?.ConditionExpression, "attribute_exists(PK) AND #version = :version");
  await accounts.releaseLease("u", DEVICE.installationId);
  assert.deepEqual((sent[3] as DeleteCommand).input, { TableName: "prequal-checker-test", Key: { PK: "USER#u", SK: "LEASE" }, ConditionExpression: "installationId = :installation", ExpressionAttributeValues: { ":installation": DEVICE.installationId } });
  // Another installation's lease, still running: the put loses, and says so.
  const held = table(() => {
    throw Object.assign(new Error("failed"), { name: "ConditionalCheckFailedException" });
  });
  assert.equal(await held.accounts.putLease("u", LEASE, "2026-10-14T12:00:00Z"), "conflict");
  assert.equal(await held.accounts.releaseLease("u", DEVICE.installationId), "conflict");
});

test("an account's lease and takeover codes are sorted into its record", async () => {
  const { accounts } = table(() => ({ Items: [{ PK: "USER#u", SK: "LEASE", ...LEASE }, { PK: "USER#u", SK: `TAKEOVER#${DEVICE.installationId}`, ...CODE, installationId: "another" }] }));
  const record = await accounts.record("u");
  assert.equal(record.lease?.sessionId, LEASE.sessionId);
  assert.deepEqual(record.takeovers.map((code) => code.installationId), [DEVICE.installationId]);
  assert.deepEqual(record.codes, []);
});

test("every write names in its expressions each name and value it is sent, as DynamoDB refuses one unused", async () => {
  const { sent, accounts } = table(() => ({ Attributes: { profileSalt: "s" } }));
  const details = { platform: "darwin", appVersion: "1.4.0", label: "Mac" };
  await accounts.registerDevice("u", { version: 0, device: DEVICE, was: null, maxDevices: 1, code: CODE, recentCodes: [] });
  await accounts.registerDevice("u", { version: 2, device: DEVICE, was: "REMOVED", maxDevices: 1, code: CODE, recentCodes: [] });
  for (const status of ["PENDING", "ACTIVE"] as const) await accounts.sendCode("u", { version: 1, status, code: CODE, recentCodes: [] });
  for (const version of [0, 4]) await accounts.withdrawCode("u", { version, installationId: DEVICE.installationId, codeHash: "h", recentCodes: [] });
  await accounts.countAttempt("u", DEVICE.installationId, 0);
  for (const cognitoDeviceKey of ["us-east-1_a", null]) for (const status of ["PENDING", "ACTIVE"] as const) await accounts.verifyDevice("u", { installationId: DEVICE.installationId, from: { status, cognitoDeviceKey }, cognitoDeviceKey: "us-east-1_b", codeHash: "h", attempts: 0, at: "t", details });
  await accounts.touchDevice("u", DEVICE.installationId, { cognitoDeviceKey: "us-east-1_b", at: "t", details });
  for (const from of ["PENDING", "ACTIVE"] as const) await accounts.removeDevice("u", { version: 0, installationId: DEVICE.installationId, from, at: "t", recentSwaps: [] });
  await accounts.claimProfile("u", { key: "k", at: "t", installationId: DEVICE.installationId, maxProfiles: 1 });
  // The owner's: no limit to name.
  await accounts.registerDevice("u", { version: 1, device: DEVICE, was: null, maxDevices: null, code: CODE, recentCodes: [] });
  await accounts.claimProfile("u", { key: "k", at: "t", installationId: null, maxProfiles: null });
  await accounts.profileSalt("u", "s");
  await accounts.grantTester("u", { grantedBy: "o", grantedAt: "t" }, { at: "t", actor: "o", action: "tester.invite", target: "u" });
  await accounts.cancelTester("u", { at: "t", by: "o" }, { at: "t", actor: "o", action: "tester.cancel", target: "u" });
  await accounts.putLease("u", LEASE, "2026-10-14T12:00:00Z");
  await accounts.sendTakeoverCode("u", { version: 3, code: CODE, recentCodes: [] });
  await accounts.countAttempt("u", DEVICE.installationId, 0, "takeover");
  for (const fromSessionId of ["s", null]) await accounts.takeOver("u", { lease: LEASE, fromSessionId, now: "t", codeHash: "h", attempts: 0 });
  await accounts.releaseLease("u", DEVICE.installationId);
  type Write = { UpdateExpression?: string; ConditionExpression?: string; ExpressionAttributeNames?: Record<string, string>; ExpressionAttributeValues?: Record<string, unknown> };
  const writes = sent.flatMap((command): Write[] => {
    const input = command.input as Write & { TransactItems?: Array<Record<string, Write | undefined>> };
    return input.TransactItems ? input.TransactItems.flatMap((item) => Object.values(item).filter((write): write is Write => !!write)) : [input];
  });
  assert.ok(writes.length > 20);
  for (const write of writes) {
    const text = `${write.UpdateExpression ?? ""} ${write.ConditionExpression ?? ""}`;
    for (const name of [...Object.keys(write.ExpressionAttributeNames ?? {}), ...Object.keys(write.ExpressionAttributeValues ?? {})]) assert.match(text, new RegExp(`${name}(?![A-Za-z0-9_])`), `${name} in ${text}`);
  }
});
