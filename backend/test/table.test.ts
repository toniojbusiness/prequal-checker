import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import type { GetCommand, PutCommand, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { GetSecretValueCommand } from "@aws-sdk/client-secrets-manager";
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Sender, tableAccounts } from "../src/lib/accounts.ts";
import { computerKeyOf, fingerprintSecret } from "../src/lib/computers.ts";

// The access layer's calls on DynamoDB (docs/aws-architecture.md, "DynamoDB design"), as the
// document client is sent them, and the backend's key of a computer.

type Command = GetCommand | PutCommand | QueryCommand | TransactWriteCommand;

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
    { Items: [{ PK: "USER#u", SK: "TERMS#2026-10", acceptedAt: "2026-10-14T00:00:00Z" }, { PK: "USER#u", SK: "TRIAL", plan: "pro", startedAt: "a", endsAt: "b" }] },
  ];
  const { sent, accounts } = table(() => pages.shift());
  const record = await accounts.record("u");
  assert.deepEqual(record, {
    account: { PK: "USER#u", SK: "ACCOUNT", termsVersion: "2026-10" },
    trial: { PK: "USER#u", SK: "TRIAL", plan: "pro", startedAt: "a", endsAt: "b" },
    subscription: { PK: "USER#u", SK: "SUBSCRIPTION", status: "ACTIVE", plan: "pro" },
    entitlements: { PK: "USER#u", SK: "ENTITLEMENTS", maxDevices: 3 },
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
  assert.deepEqual(await table(() => ({ Items: [] })).accounts.record("u"), { account: null, trial: null, subscription: null, entitlements: null });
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
