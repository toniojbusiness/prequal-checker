import { ConditionalCheckFailedException, DynamoDBClient, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { accountKey, type SubscriptionItem, userKey } from "./accounts.ts";

/**
 * What the payment routes read and write of the table (docs/aws-architecture.md, "DynamoDB design",
 * access patterns 6 and 7): the account's payment customer, which GSI1 finds the account by, and its
 * SUBSCRIPTION item, which the provider's webhook alone writes, each event once; but for the
 * discount GET /me fills in on an item written before discounts were (fillDiscount).
 */

/** How long a webhook event's id is kept, to know it again: Stripe retries one for 3 days at most. */
export const EVENT_DAYS = 30;

/** An event the webhook handled: by its provider's id, and when it was made. */
export interface HandledEvent {
  id: string;
  /** When the provider made it, ISO 8601. */
  created: string;
  /** When it came, ISO 8601. */
  receivedAt: string;
}

/** A SUBSCRIPTION item to write, on condition that the item is still the one read (`seen`), so two events at once can't undo each other. */
export interface SubscriptionChange {
  userId: string;
  item: SubscriptionItem;
  seen: SubscriptionItem | null;
}

export interface Subscriptions {
  /** The account the provider's customer is linked to (GSI1, CUSTOMER#stripe#<id>), or null. */
  accountOfCustomer(customerId: string): Promise<string | null>;
  /**
   * Links the account to the provider's customer (`providerCustomerId`, and its GSI1 key), unless it
   * is linked to one already: resolves to the customer it is linked to now; null for an account
   * with no ACCOUNT item.
   */
  linkCustomer(userId: string, customerId: string): Promise<string | null>;
  /** The account's SUBSCRIPTION item, read consistently, or null. */
  subscription(userId: string): Promise<SubscriptionItem | null>;
  /** Whether the event `id` was handled before. */
  handled(eventId: string): Promise<boolean>;
  /**
   * Records `event` as handled (WEBHOOK#stripe#<id>, kept EVENT_DAYS), with `change` written in the
   * same transaction: both or neither. "duplicate" when the event was handled before (nothing is
   * written), "conflict" when the item changed since it was read (read again and decide again).
   */
  record(event: HandledEvent, change: SubscriptionChange | null): Promise<"recorded" | "duplicate" | "conflict">;
  /**
   * Fills in the discount of an item written before discounts were (billing.ts, withDiscount):
   * `discount` (null for none) and `nextChargeCents` (where read), on condition that the item still
   * has none and is the one read (`seen`, its last event), so an event's newer item is never undone.
   * Resolves to whether it wrote.
   */
  fillDiscount(userId: string, seen: SubscriptionItem, discount: NonNullable<SubscriptionItem["discount"]> | null, nextChargeCents: number | null): Promise<boolean>;
}

/** What the table is sent through: the document client, or a test's stand-in. */
export interface Sender {
  send(command: GetCommand | PutCommand | QueryCommand | TransactWriteCommand | UpdateCommand): Promise<unknown>;
}

export const customerIndexKey = (customerId: string) => `CUSTOMER#stripe#${customerId}`;
export const eventKey = (eventId: string) => ({ PK: `WEBHOOK#stripe#${eventId}`, SK: "EVENT" });
export const subscriptionKey = (userId: string) => ({ PK: userKey(userId), SK: "SUBSCRIPTION" });

/** The subscriptions in DynamoDB table `tableName`. */
export function tableSubscriptions(tableName: string, client: Sender = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } })): Subscriptions {
  return {
    async accountOfCustomer(customerId) {
      const { Items } = (await client.send(
        new QueryCommand({ TableName: tableName, IndexName: "GSI1", KeyConditionExpression: "GSI1PK = :pk", ExpressionAttributeValues: { ":pk": customerIndexKey(customerId) }, Limit: 2 }),
      )) as { Items?: Array<{ GSI1SK?: string }> };
      // One account a customer: two would be a mistake made by hand, which no answer here can mend.
      if ((Items?.length ?? 0) > 1) throw new Error(`Stripe customer ${customerId} is linked to more than one account`);
      const key = Items?.[0]?.GSI1SK;
      return key?.startsWith("USER#") ? key.slice("USER#".length) : null;
    },
    async linkCustomer(userId, customerId) {
      try {
        await client.send(
          new UpdateCommand({
            TableName: tableName,
            Key: accountKey(userId),
            UpdateExpression: "SET providerCustomerId = :customer, GSI1PK = :pk, GSI1SK = :sk",
            ConditionExpression: "attribute_exists(PK) AND (attribute_not_exists(providerCustomerId) OR providerCustomerId = :customer)",
            ExpressionAttributeValues: { ":customer": customerId, ":pk": customerIndexKey(customerId), ":sk": userKey(userId) },
          }),
        );
        return customerId;
      } catch (err) {
        if ((err as { name?: string }).name !== "ConditionalCheckFailedException") throw err;
        const { Item } = (await client.send(new GetCommand({ TableName: tableName, Key: accountKey(userId), ConsistentRead: true }))) as { Item?: { providerCustomerId?: string } };
        return Item?.providerCustomerId ?? null;
      }
    },
    async subscription(userId) {
      const { Item } = (await client.send(new GetCommand({ TableName: tableName, Key: subscriptionKey(userId), ConsistentRead: true }))) as { Item?: SubscriptionItem & Record<string, unknown> };
      if (!Item) return null;
      const { PK: _pk, SK: _sk, ...item } = Item;
      return item as SubscriptionItem;
    },
    async handled(eventId) {
      const { Item } = (await client.send(new GetCommand({ TableName: tableName, Key: eventKey(eventId), ConsistentRead: true }))) as { Item?: unknown };
      return !!Item;
    },
    async record(event, change) {
      const marker = {
        Put: {
          TableName: tableName,
          Item: { ...eventKey(event.id), created: event.created, receivedAt: event.receivedAt, expiresAt: Math.floor(Date.parse(event.receivedAt) / 1000) + EVENT_DAYS * 86_400 },
          ConditionExpression: "attribute_not_exists(PK)",
        },
      };
      const write = change
        ? {
            Put: {
              TableName: tableName,
              Item: { ...subscriptionKey(change.userId), ...change.item },
              // The item as it was read: none, or one whose last event is still the one seen.
              ...(change.seen === null
                ? { ConditionExpression: "attribute_not_exists(PK)" }
                : change.seen.lastEventAt
                  ? { ConditionExpression: "lastEventAt = :seen", ExpressionAttributeValues: { ":seen": change.seen.lastEventAt } }
                  : { ConditionExpression: "attribute_exists(PK) AND attribute_not_exists(lastEventAt)" }),
            },
          }
        : null;
      try {
        await client.send(new TransactWriteCommand({ TransactItems: write ? [marker, write] : [marker] }));
        return "recorded";
      } catch (err) {
        if (!(err instanceof TransactionCanceledException)) throw err;
        const reasons = err.CancellationReasons ?? [];
        if (reasons[0]?.Code === "ConditionalCheckFailed") return "duplicate";
        if (reasons[1]?.Code === "ConditionalCheckFailed" || reasons.some((reason) => reason.Code === "TransactionConflict")) return "conflict";
        throw err;
      }
    },
    async fillDiscount(userId, seen, discount, nextChargeCents) {
      try {
        await client.send(
          new UpdateCommand({
            TableName: tableName,
            Key: subscriptionKey(userId),
            UpdateExpression: nextChargeCents === null ? "SET discount = :discount" : "SET discount = :discount, nextChargeCents = :next",
            ConditionExpression: seen.lastEventAt ? "attribute_not_exists(discount) AND lastEventAt = :seen" : "attribute_exists(PK) AND attribute_not_exists(discount) AND attribute_not_exists(lastEventAt)",
            ExpressionAttributeValues: { ":discount": discount, ...(nextChargeCents === null ? {} : { ":next": nextChargeCents }), ...(seen.lastEventAt ? { ":seen": seen.lastEventAt } : {}) },
          }),
        );
        return true;
      } catch (err) {
        if (err instanceof ConditionalCheckFailedException) return false;
        throw err;
      }
    },
  };
}

let fromEnvironment: Subscriptions | undefined;

/** The subscriptions in the table the infrastructure names (TABLE_NAME), made at the first request. */
export function subscriptionsFromEnvironment(env: NodeJS.ProcessEnv = process.env): Subscriptions {
  if (fromEnvironment) return fromEnvironment;
  if (!env.TABLE_NAME) throw new Error("TABLE_NAME isn't set: the infrastructure gives it to each function that reads the table");
  fromEnvironment = tableSubscriptions(env.TABLE_NAME);
  return fromEnvironment;
}
