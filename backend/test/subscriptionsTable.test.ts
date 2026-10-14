import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import type { GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SubscriptionItem } from "../src/lib/accounts.ts";
import { type Sender, tableSubscriptions } from "../src/lib/subscriptions.ts";

// The payment routes' calls on DynamoDB (docs/aws-architecture.md, access patterns 6 and 7), as the
// document client is sent them.

type Command = GetCommand | PutCommand | QueryCommand | TransactWriteCommand | UpdateCommand;

function table(answer: (command: Command) => unknown = () => ({})) {
  const sent: Command[] = [];
  const client: Sender = {
    async send(command) {
      sent.push(command);
      return answer(command);
    },
  };
  return { sent, subscriptions: tableSubscriptions("prequal-checker-test", client) };
}

const cancelled = (...codes: string[]) => new TransactionCanceledException({ message: "cancelled", $metadata: {}, CancellationReasons: codes.map((Code) => ({ Code })) });
const ITEM: SubscriptionItem = { status: "ACTIVE", plan: "pro", provider: "stripe", providerSubscriptionId: "sub_1", currentPeriodEnd: "2026-11-14T12:00:00Z", cancelAtPeriodEnd: false, lastEventAt: "2026-10-14T12:00:00Z" };
const EVENT = { id: "evt_1", created: "2026-10-14T12:00:00Z", receivedAt: "2026-10-14T12:00:01Z" };

test("an account is found by its payment customer on GSI1, and two accounts for one customer is an error", async () => {
  const { sent, subscriptions } = table(() => ({ Items: [{ GSI1SK: "USER#u" }] }));
  assert.equal(await subscriptions.accountOfCustomer("cus_1"), "u");
  assert.deepEqual(sent[0]?.input, { TableName: "prequal-checker-test", IndexName: "GSI1", KeyConditionExpression: "GSI1PK = :pk", ExpressionAttributeValues: { ":pk": "CUSTOMER#stripe#cus_1" }, Limit: 2 });
  assert.equal(await table(() => ({ Items: [] })).subscriptions.accountOfCustomer("cus_1"), null);
  await assert.rejects(table(() => ({ Items: [{ GSI1SK: "USER#a" }, { GSI1SK: "USER#b" }] })).subscriptions.accountOfCustomer("cus_1"), /more than one account/);
});

test("an account is linked to its customer once, with GSI1's key; linked to another already, it keeps that one", async () => {
  const { sent, subscriptions } = table();
  assert.equal(await subscriptions.linkCustomer("u", "cus_1"), "cus_1");
  assert.deepEqual(sent[0]?.input, {
    TableName: "prequal-checker-test",
    Key: { PK: "USER#u", SK: "ACCOUNT" },
    UpdateExpression: "SET providerCustomerId = :customer, GSI1PK = :pk, GSI1SK = :sk",
    ConditionExpression: "attribute_exists(PK) AND (attribute_not_exists(providerCustomerId) OR providerCustomerId = :customer)",
    ExpressionAttributeValues: { ":customer": "cus_1", ":pk": "CUSTOMER#stripe#cus_1", ":sk": "USER#u" },
  });
  const other = table((command) => {
    if ("UpdateExpression" in command.input) throw Object.assign(new Error("failed"), { name: "ConditionalCheckFailedException" });
    return { Item: { providerCustomerId: "cus_0" } };
  });
  assert.equal(await other.subscriptions.linkCustomer("u", "cus_1"), "cus_0");
  assert.equal(await table((command) => {
    if ("UpdateExpression" in command.input) throw Object.assign(new Error("failed"), { name: "ConditionalCheckFailedException" });
    return {};
  }).subscriptions.linkCustomer("u", "cus_1"), null, "no ACCOUNT item");
});

test("the subscription item is read consistently, without its keys", async () => {
  const { sent, subscriptions } = table(() => ({ Item: { PK: "USER#u", SK: "SUBSCRIPTION", ...ITEM } }));
  assert.deepEqual(await subscriptions.subscription("u"), ITEM);
  assert.deepEqual(sent[0]?.input, { TableName: "prequal-checker-test", Key: { PK: "USER#u", SK: "SUBSCRIPTION" }, ConsistentRead: true });
  assert.equal(await table(() => ({})).subscriptions.subscription("u"), null);
  assert.equal(await table(() => ({ Item: { PK: "WEBHOOK#stripe#evt_1" } })).subscriptions.handled("evt_1"), true);
});

test("an event is recorded with the item it writes, both or neither, each on condition of what was read", async () => {
  const { sent, subscriptions } = table();
  assert.equal(await subscriptions.record(EVENT, { userId: "u", item: ITEM, seen: null }), "recorded");
  const [marker, write] = (sent[0]?.input as { TransactItems: Array<{ Put: Record<string, unknown> }> }).TransactItems;
  assert.deepEqual(marker?.Put, {
    TableName: "prequal-checker-test",
    Item: { PK: "WEBHOOK#stripe#evt_1", SK: "EVENT", created: EVENT.created, receivedAt: EVENT.receivedAt, expiresAt: Math.floor(Date.parse(EVENT.receivedAt) / 1000) + 30 * 86_400 },
    ConditionExpression: "attribute_not_exists(PK)",
  });
  assert.deepEqual(write?.Put, { TableName: "prequal-checker-test", Item: { PK: "USER#u", SK: "SUBSCRIPTION", ...ITEM }, ConditionExpression: "attribute_not_exists(PK)" });
  await subscriptions.record(EVENT, { userId: "u", item: ITEM, seen: ITEM });
  assert.deepEqual(((sent[1]?.input as { TransactItems: Array<{ Put: Record<string, unknown> }> }).TransactItems[1]?.Put), { TableName: "prequal-checker-test", Item: { PK: "USER#u", SK: "SUBSCRIPTION", ...ITEM }, ConditionExpression: "lastEventAt = :seen", ExpressionAttributeValues: { ":seen": ITEM.lastEventAt } });
  // An administrator's test subscription, which has no last event.
  await subscriptions.record(EVENT, { userId: "u", item: ITEM, seen: { status: "ACTIVE", plan: "pro", provider: "admin" } });
  assert.equal(((sent[2]?.input as { TransactItems: Array<{ Put: { ConditionExpression: string } }> }).TransactItems[1]?.Put.ConditionExpression), "attribute_exists(PK) AND attribute_not_exists(lastEventAt)");
  await subscriptions.record(EVENT, null);
  assert.equal((sent[3]?.input as { TransactItems: unknown[] }).TransactItems.length, 1, "an event that writes nothing is still recorded");
});

test("an event seen before is a duplicate; an item changed since it was read, or another transaction at once, is a conflict", async () => {
  const answering = (err: Error) => table(() => { throw err; }).subscriptions;
  assert.equal(await answering(cancelled("ConditionalCheckFailed", "None")).record(EVENT, { userId: "u", item: ITEM, seen: null }), "duplicate");
  assert.equal(await answering(cancelled("ConditionalCheckFailed")).record(EVENT, null), "duplicate");
  assert.equal(await answering(cancelled("None", "ConditionalCheckFailed")).record(EVENT, { userId: "u", item: ITEM, seen: null }), "conflict");
  assert.equal(await answering(cancelled("TransactionConflict", "None")).record(EVENT, { userId: "u", item: ITEM, seen: null }), "conflict");
  await assert.rejects(answering(new Error("throttled")).record(EVENT, null), /throttled/);
});

test("every write names in its expressions each value it is sent, as DynamoDB refuses one unused", async () => {
  const { sent, subscriptions } = table();
  await subscriptions.linkCustomer("u", "cus_1");
  for (const seen of [null, ITEM, { status: "ACTIVE", plan: "pro" }]) await subscriptions.record(EVENT, { userId: "u", item: ITEM, seen });
  await subscriptions.record(EVENT, null);
  type Write = { UpdateExpression?: string; ConditionExpression?: string; ExpressionAttributeValues?: Record<string, unknown> };
  const writes = sent.flatMap((command): Write[] => {
    const input = command.input as Write & { TransactItems?: Array<Record<string, Write | undefined>> };
    return input.TransactItems ? input.TransactItems.flatMap((item) => Object.values(item).filter((write): write is Write => !!write)) : [input];
  });
  for (const write of writes) {
    const text = `${write.UpdateExpression ?? ""} ${write.ConditionExpression ?? ""}`;
    for (const name of Object.keys(write.ExpressionAttributeValues ?? {})) assert.match(text, new RegExp(`${name}(?![A-Za-z0-9_])`), `${name} in ${text}`);
  }
});
