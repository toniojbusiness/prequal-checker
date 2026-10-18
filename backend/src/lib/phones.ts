import { DynamoDBClient, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { DeleteCommand, DynamoDBDocumentClient, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { createHash, randomBytes } from "node:crypto";
import type { Written } from "./accounts.ts";
import { timestamp } from "./http.ts";

/**
 * The phone companion (docs/aws-architecture.md, "The phone companion, as built"): a phone signed in
 * to the account, paired with one of its computers, sees what the computer runs and starts, stops
 * and answers runs from the phone app. What the two say to each other is sealed end to end with the
 * pair's keys (src/shared/phoneCrypto.ts), which the backend never has: it keeps only what routes a
 * message, and relays each one to the other side's live connections without keeping it.
 *
 * Each account's partition PHONE#<userId> holds, besides its own rate counters (LIMIT#):
 *
 *   PAIRING             the one pairing offer an account has at a time: the computer's half, then the phone's
 *   PAIR#<pairId>       a phone paired with a computer: which computer, which phone's sign-in
 *   CONN#<connectionId> a live connection to the relay (the WebSocket API): a computer's, or a phone's
 *
 * and a connection's pointer RELAYCONN#<connectionId> (the relay's $disconnect knows the connection
 * alone) and a ticket's TICKET#<its SHA-256> (a WebSocket can't send a token) are keyed by themselves.
 */

/** The account's phone partition. */
export const phoneKey = (userId: string) => `PHONE#${userId}`;
export const pairingKey = (userId: string) => ({ PK: phoneKey(userId), SK: "PAIRING" });
export const pairKey = (userId: string, pairId: string) => ({ PK: phoneKey(userId), SK: `PAIR#${pairId}` });
export const connectionKey = (userId: string, connectionId: string) => ({ PK: phoneKey(userId), SK: `CONN#${connectionId}` });
/** A connection's pointer to its account, which $disconnect looks it up by. */
export const connectionPointerKey = (connectionId: string) => ({ PK: `RELAYCONN#${connectionId}`, SK: "CONNECTION" });
export const ticketKey = (hash: string) => ({ PK: `TICKET#${hash}`, SK: "TICKET" });
/**
 * What of the account only counts and expires, kept out of the partition each request reads whole
 * (a counter a minute while messages go): the requests counted, and a reference to each ticket
 * given, whose own item is found by its hash alone, so the account's deletion finds it.
 */
export const phoneUseKey = (userId: string) => `PHONEUSE#${userId}`;
export const ticketRefKey = (userId: string, hash: string) => ({ PK: phoneUseKey(userId), SK: `TICKET#${hash}` });
export const limitKey = (userId: string, scope: string, window: number) => ({ PK: phoneUseKey(userId), SK: `LIMIT#${scope}#${window}` });

/** How long a pairing offer waits for the phone: the app's PAIRING_MS (src/shared/phoneCrypto.ts). */
export const PAIRING_SECONDS = 600;
/** How long a ticket to the relay lasts: it is used at once. */
export const TICKET_SECONDS = 60;
/** How long a connection's items are kept: API Gateway ends a WebSocket after 2 hours, and $disconnect deletes them before. */
export const CONNECTION_SECONDS = 3 * 3600;
/** How many phones a computer may have paired. */
export const PHONES_PER_COMPUTER = 5;

/** The computer, or the phone: the two sides of a pair. */
export type Side = "computer" | "phone";

/** A device as the pair names it: the computer's name and platform, as it registered; the phone's kind and platform, as it said. */
export interface PairDevice {
  label?: string;
  platform?: string;
}

/** The phone's half of a pairing, as it answered the offer. */
export interface PhoneAnswer {
  key: string;
  proof: string;
  label: string;
  platform: string;
  /** The Cognito device of the phone's sign-in (its access token's device_key): the only one that may use the pair. */
  deviceKey: string;
  answeredAt: string;
}

/** The PAIRING item: an account's one offer, from one of its computers, until it expires or is answered and taken. */
export interface PairingItem {
  pairId: string;
  installationId: string;
  computer: PairDevice;
  /** The computer's public key and its proof of the code (src/shared/phoneCrypto.ts). */
  computerKey: string;
  computerProof: string;
  createdAt: string;
  /** The table's time to live, seconds since 1970: PAIRING_SECONDS after it was made. Checked against the clock too. */
  expiresAt: number;
  phone?: PhoneAnswer;
}

/** A PAIR#<pairId> item: a phone paired with a computer. */
export interface PairItem {
  pairId: string;
  /** The computer's installation. */
  installationId: string;
  computer: PairDevice;
  phone: PairDevice;
  /** The phone's sign-in's Cognito device (PhoneAnswer.deviceKey). */
  phoneDeviceKey: string;
  pairedAt: string;
}

/** A CONN#<connectionId> item: a live connection to the relay, a computer's (all of its pairs) or a phone's (its pair). */
export interface ConnectionItem {
  connectionId: string;
  side: Side;
  /** A computer's installation. */
  installationId?: string;
  /** A phone's pair. */
  pairId?: string;
  connectedAt: string;
  expiresAt: number;
}

/** A ticket's item: who it lets connect, until when. */
export interface TicketItem {
  userId: string;
  side: Side;
  installationId?: string;
  pairId?: string;
  expiresAt: number;
}

/** A connection's pointer: whose it is. */
export interface ConnectionPointer {
  userId: string;
  connectionId: string;
}

/** The account's phone partition, sorted. */
export interface PhoneRecord {
  pairing: PairingItem | null;
  pairs: PairItem[];
  connections: ConnectionItem[];
}

/** The phone companion's items in the table. */
export interface Phones {
  /** The account's offer, pairs and connections, read consistently: expired ones (the table's time to live lags) left out. */
  record(userId: string, now: Date): Promise<PhoneRecord>;
  /** Puts the account's pairing offer, in place of any it had. */
  offer(userId: string, pairing: PairingItem): Promise<void>;
  /** The phone's half put on the offer `pairId`, where it is still that, unanswered and not expired at `now`. */
  answer(userId: string, pairId: string, phone: PhoneAnswer, now: Date): Promise<Written>;
  /** The account's offer deleted, where it is `pairId`'s. */
  cancel(userId: string, pairId: string): Promise<void>;
  /**
   * The pair `pair` made from its answered offer, as one transaction: the offer deleted (on condition
   * it is still that pairing, answered), the PAIR# item put, and `replaced` (the phone's pairs before:
   * a phone has one at a time) deleted. "conflict" where the offer changed.
   */
  pair(userId: string, pair: PairItem, replaced: readonly string[]): Promise<Written>;
  /** The pair deleted: what it was, or null where there was none. */
  unpair(userId: string, pairId: string): Promise<PairItem | null>;
  /** Puts a ticket, by its hash. */
  ticket(hash: string, ticket: TicketItem): Promise<void>;
  /** Takes the ticket of `hash`, once: what it lets connect, or null for none, used, or expired at `now`. */
  takeTicket(hash: string, now: Date): Promise<TicketItem | null>;
  /** Records a connection: its CONN# item and its pointer. */
  connect(userId: string, connection: ConnectionItem): Promise<void>;
  /** The connection's pointer, deleted: whose it was, or null for none. */
  dropPointer(connectionId: string): Promise<ConnectionPointer | null>;
  /** A connection's CONN# item deleted: what it was, or null for none. */
  disconnect(userId: string, connectionId: string): Promise<ConnectionItem | null>;
  /** Counts one more against `scope`'s `max` in its window (`window`, its index): false where the window's are used. */
  count(userId: string, scope: string, window: { index: number; max: number; expiresAt: number }): Promise<boolean>;
}

/** What the table is sent through: the document client, or a test's stand-in. */
export interface Sender {
  send(command: DeleteCommand | PutCommand | QueryCommand | TransactWriteCommand | UpdateCommand): Promise<unknown>;
}

/** A time to live: `at` plus `seconds`, in seconds since 1970. */
export const expiry = (at: Date, seconds: number) => Math.floor(at.getTime() / 1000) + seconds;

/** Whether an item with time to live `expiresAt` is past it at `now`. */
export const expired = (expiresAt: number | undefined, now: Date) => typeof expiresAt !== "number" || expiresAt * 1000 <= now.getTime();

/** A new ticket: its token (32 random bytes, base64url), which the app connects with, and the SHA-256 the table keeps of it. */
export function newTicket(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: ticketHash(token) };
}

/** A ticket's token, hashed as the table keys it: the table never holds a token that connects. */
export function ticketHash(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

/** A sealed message as the app makes it (src/shared/phoneCrypto.ts, BOX): the relay reads no more of it than that. */
export const BOX = /^[A-Za-z0-9_-]{40,49152}$/;

/** A ticket's token as made: 43 base64url characters. */
export const TICKET = /^[A-Za-z0-9_-]{43}$/;

/** Files the account's phone items into a record, the expired left out. */
export function phoneRecordOf(items: ReadonlyArray<Record<string, unknown> & { SK: string }>, now: Date): PhoneRecord {
  const record: PhoneRecord = { pairing: null, pairs: [], connections: [] };
  for (const { SK, PK: _pk, ...item } of items) {
    if (SK === "PAIRING") {
      if (!expired((item as unknown as PairingItem).expiresAt, now)) record.pairing = item as unknown as PairingItem;
    } else if (SK.startsWith("PAIR#")) record.pairs.push(item as unknown as PairItem);
    else if (SK.startsWith("CONN#")) {
      if (!expired((item as unknown as ConnectionItem).expiresAt, now)) record.connections.push(item as unknown as ConnectionItem);
    }
  }
  record.pairs.sort((a, b) => a.pairedAt.localeCompare(b.pairedAt));
  return record;
}

/** A pair as the API answers it: to the computer (its phone), or to the phone (its computer); and whether that side is connected now. */
export function pairView(pair: PairItem, to: Side, online: boolean) {
  const other = to === "computer" ? pair.phone : pair.computer;
  return {
    pairId: pair.pairId,
    [to === "computer" ? "phone" : "computer"]: { ...(other.label ? { label: other.label } : {}), ...(other.platform ? { platform: other.platform } : {}) },
    pairedAt: pair.pairedAt,
    online,
  };
}

/** The connections of the pair's computer, and of its phone. */
export function connectionsOf(record: Pick<PhoneRecord, "connections">, pair: Pick<PairItem, "pairId" | "installationId">): { computer: ConnectionItem[]; phone: ConnectionItem[] } {
  return {
    computer: record.connections.filter((c) => c.side === "computer" && c.installationId === pair.installationId),
    phone: record.connections.filter((c) => c.side === "phone" && c.pairId === pair.pairId),
  };
}

/** The phone companion's items in DynamoDB table `tableName`. */
export function tablePhones(tableName: string, client: Sender = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } })): Phones {
  const failed = (err: unknown) => (err as { name?: string }).name === "ConditionalCheckFailedException";
  return {
    async record(userId, now) {
      const items: Array<Record<string, unknown> & { SK: string }> = [];
      let start: Record<string, unknown> | undefined;
      do {
        const page = (await client.send(
          new QueryCommand({ TableName: tableName, KeyConditionExpression: "PK = :pk", ExpressionAttributeValues: { ":pk": phoneKey(userId) }, ConsistentRead: true, ...(start ? { ExclusiveStartKey: start } : {}) }),
        )) as { Items?: Array<Record<string, unknown> & { SK: string }>; LastEvaluatedKey?: Record<string, unknown> };
        items.push(...(page.Items ?? []));
        start = page.LastEvaluatedKey;
      } while (start);
      return phoneRecordOf(items, now);
    },
    async offer(userId, pairing) {
      await client.send(new PutCommand({ TableName: tableName, Item: { ...pairingKey(userId), ...pairing } }));
    },
    async answer(userId, pairId, phone, now) {
      try {
        await client.send(
          new UpdateCommand({
            TableName: tableName,
            Key: pairingKey(userId),
            UpdateExpression: "SET phone = :phone",
            ConditionExpression: "pairId = :pair AND attribute_not_exists(phone) AND expiresAt > :now",
            ExpressionAttributeValues: { ":phone": phone, ":pair": pairId, ":now": Math.floor(now.getTime() / 1000) },
          }),
        );
        return "written";
      } catch (err) {
        if (failed(err)) return "conflict";
        throw err;
      }
    },
    async cancel(userId, pairId) {
      try {
        await client.send(new DeleteCommand({ TableName: tableName, Key: pairingKey(userId), ConditionExpression: "pairId = :pair", ExpressionAttributeValues: { ":pair": pairId } }));
      } catch (err) {
        if (!failed(err)) throw err;
      }
    },
    async pair(userId, pair, replaced) {
      try {
        await client.send(
          new TransactWriteCommand({
            TransactItems: [
              { Delete: { TableName: tableName, Key: pairingKey(userId), ConditionExpression: "pairId = :pair AND attribute_exists(phone)", ExpressionAttributeValues: { ":pair": pair.pairId } } },
              { Put: { TableName: tableName, Item: { ...pairKey(userId, pair.pairId), ...pair }, ConditionExpression: "attribute_not_exists(PK)" } },
              ...replaced.filter((id) => id !== pair.pairId).map((id) => ({ Delete: { TableName: tableName, Key: pairKey(userId, id) } })),
            ],
          }),
        );
        return "written";
      } catch (err) {
        if (err instanceof TransactionCanceledException) return "conflict";
        throw err;
      }
    },
    async unpair(userId, pairId) {
      const answer = (await client.send(new DeleteCommand({ TableName: tableName, Key: pairKey(userId, pairId), ReturnValues: "ALL_OLD" }))) as { Attributes?: Record<string, unknown> };
      if (!answer.Attributes) return null;
      const { PK: _pk, SK: _sk, ...pair } = answer.Attributes;
      return pair as unknown as PairItem;
    },
    async ticket(hash, ticket) {
      await client.send(
        new TransactWriteCommand({
          TransactItems: [
            { Put: { TableName: tableName, Item: { ...ticketKey(hash), ...ticket }, ConditionExpression: "attribute_not_exists(PK)" } },
            { Put: { TableName: tableName, Item: { ...ticketRefKey(ticket.userId, hash), expiresAt: ticket.expiresAt } } },
          ],
        }),
      );
    },
    async takeTicket(hash, now) {
      try {
        const answer = (await client.send(
          new DeleteCommand({ TableName: tableName, Key: ticketKey(hash), ConditionExpression: "expiresAt > :now", ExpressionAttributeValues: { ":now": Math.floor(now.getTime() / 1000) }, ReturnValues: "ALL_OLD" }),
        )) as { Attributes?: Record<string, unknown> };
        if (!answer.Attributes) return null;
        const { PK: _pk, SK: _sk, ...ticket } = answer.Attributes;
        return ticket as unknown as TicketItem;
      } catch (err) {
        if (failed(err)) return null;
        throw err;
      }
    },
    async connect(userId, connection) {
      await client.send(
        new TransactWriteCommand({
          TransactItems: [
            { Put: { TableName: tableName, Item: { ...connectionKey(userId, connection.connectionId), ...connection } } },
            { Put: { TableName: tableName, Item: { ...connectionPointerKey(connection.connectionId), userId, connectionId: connection.connectionId, expiresAt: connection.expiresAt } } },
          ],
        }),
      );
    },
    async dropPointer(connectionId) {
      const answer = (await client.send(new DeleteCommand({ TableName: tableName, Key: connectionPointerKey(connectionId), ReturnValues: "ALL_OLD" }))) as { Attributes?: Record<string, unknown> };
      const userId = answer.Attributes?.userId;
      return typeof userId === "string" ? { userId, connectionId } : null;
    },
    async disconnect(userId, connectionId) {
      const answer = (await client.send(new DeleteCommand({ TableName: tableName, Key: connectionKey(userId, connectionId), ReturnValues: "ALL_OLD" }))) as { Attributes?: Record<string, unknown> };
      if (!answer.Attributes) return null;
      const { PK: _pk, SK: _sk, ...connection } = answer.Attributes;
      return connection as unknown as ConnectionItem;
    },
    async count(userId, scope, { index, max, expiresAt }) {
      try {
        await client.send(
          new UpdateCommand({
            TableName: tableName,
            Key: limitKey(userId, scope, index),
            UpdateExpression: "ADD #count :one SET expiresAt = :expires",
            ConditionExpression: "attribute_not_exists(#count) OR #count < :max",
            ExpressionAttributeNames: { "#count": "count" },
            ExpressionAttributeValues: { ":one": 1, ":max": max, ":expires": expiresAt },
          }),
        );
        return true;
      } catch (err) {
        if (failed(err)) return false;
        throw err;
      }
    },
  };
}

let fromEnvironment: Phones | undefined;

/** The phone companion's items in the table the infrastructure names (TABLE_NAME), made at the first request. */
export function phonesFromEnvironment(env: NodeJS.ProcessEnv = process.env): Phones {
  if (fromEnvironment) return fromEnvironment;
  if (!env.TABLE_NAME) throw new Error("TABLE_NAME isn't set: the infrastructure gives it to each function that reads the table");
  fromEnvironment = tablePhones(env.TABLE_NAME);
  return fromEnvironment;
}

/** A rate limit: so many in a window of so many seconds. */
export interface Limit {
  max: number;
  seconds: number;
}

/** The limits on what a computer or a phone asks: generous for a person, tight for a script. */
export const LIMITS = {
  /** Pairing offers an account makes. */
  pairing: { max: 20, seconds: 3600 },
  /** A phone's looks at the account's offer, and its answers. */
  phonePairing: { max: 30, seconds: 3600 },
  /** Tickets to the relay a computer or a phone asks for: one a connection, each reconnect another. */
  ticket: { max: 120, seconds: 3600 },
  /** Messages a side sends a pair: the computer's state as runs go on (it sends one every second at most), the phone's commands. */
  send: { max: 240, seconds: 60 },
} as const satisfies Record<string, Limit>;

/** Counts a request against `limit` for `scope` at `now`: false where its window is used up. */
export function withinLimit(phones: Phones, userId: string, scope: string, limit: Limit, now: Date): Promise<boolean> {
  const index = Math.floor(now.getTime() / 1000 / limit.seconds);
  return phones.count(userId, scope, { index, max: limit.max, expiresAt: (index + 2) * limit.seconds });
}

/** When the window `limit` is counted in at `now` ends: when a refused request may be made again. */
export function retryAt(limit: Limit, now: Date): string {
  return timestamp(new Date((Math.floor(now.getTime() / 1000 / limit.seconds) + 1) * limit.seconds * 1000));
}
