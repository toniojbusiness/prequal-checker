import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DeleteObjectCommand, GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { accountKey, referralCodeKey, trialComputerKey, userKey } from "./accounts.ts";
import type { Caller } from "./caller.ts";
import { connectionPointerKey, phoneKey, phoneUseKey, ticketKey } from "./phones.ts";
import { objectKey, REPORTS } from "./reports.ts";
import { OWED_REFERRALS } from "./rewards.ts";
import { OPEN_RUNS, runsKey } from "./runs.ts";

/**
 * An account's data, as its owner asks for it (docs/aws-architecture.md, "Your data, as built"):
 * everything the table holds about the account, wherever it is (GET /account/data writes it out),
 * and the account deleted (DELETE /account), the items gone but two kinds: the computers' trial
 * claims (TRIALCOMPUTER#), which stay with no account named, so a computer still has one trial;
 * and the ACCOUNT item, which stays a day as a mark (`deletedAt`, `signedOutAt`) that refuses the
 * account's access tokens still valid to API Gateway's authorizer (caller.ts, signedOutRefusal).
 * The problems it reported (Report a problem, reports.ts) are its too: their index items, signed in
 * or from one of its computers signed out, and each report's whole in the reports bucket. What the
 * account's items point at elsewhere (its referral code, its computers' claims and installations) is
 * in the mark too, until they are seen to, so a deletion that stopped part way finishes when asked
 * again.
 */

/** An item of the table, with its keys. */
export interface HeldItem extends Record<string, unknown> {
  PK: string;
  SK: string;
}

/** What the account's items point at outside its partitions: its referral code's item, the TRIALCOMPUTER# claims of its computers, and its installations (the problems reported from them signed out). */
export interface Pointers {
  referralCode?: string;
  computers: readonly string[];
  installations: readonly string[];
}

/** A problem report's whole, as the reports bucket keeps it, for the download: or why it isn't there. */
export type ReportWhole = { reportId: string; report: unknown } | { reportId: string; omitted: string };

/** How recently a deletion's sign-in must have proved the password (the token's auth_time): the app signs in again for it. */
export const RECENT_SIGN_IN_MINUTES = 5;

/** How long the mark of a deleted account is kept: longer than its last access token can live (an hour). */
export const DELETED_MARK_HOURS = 24;

/** Whether `caller`'s sign-in proved the password within RECENT_SIGN_IN_MINUTES of `now`. */
export function signedInRecently(caller: Pick<Caller, "authTime">, now: Date): boolean {
  if (caller.authTime === null) return false;
  const age = now.getTime() - caller.authTime * 1000;
  // A minute's grace for the clocks' difference, the other way.
  return age > -60_000 && age <= RECENT_SIGN_IN_MINUTES * 60_000;
}

export interface AccountData {
  /**
   * Every item the table holds about the account `userId`: its three partitions (USER#, RUNS#, and
   * PHONE#, its paired phones', with the pointers of its connections to the relay), its
   * site requests, the referral owed and the runs open of it, the records of changes to its access
   * (AUDIT), its problem reports' index items and its day's count of them, its referral code's item
   * and its computers' trial claims, of `pointers`.
   */
  held(userId: string, pointers: Pointers): Promise<HeldItem[]>;
  /** The wholes of the problem reports among `items` (held's), from the bucket, up to REPORT_BUDGET bytes together: past it, each said omitted. */
  reports(items: readonly HeldItem[]): Promise<ReportWhole[]>;
  /** Replaces the ACCOUNT item with the mark of the account deleted at `at` (ISO 8601), holding `pointers`. */
  markDeleted(userId: string, at: string, pointers: Pointers): Promise<void>;
  /**
   * Deletes `items` (held's), but the ACCOUNT item, which markDeleted made the mark; a trial claim
   * of the account's computer is kept with the account taken off it, and a problem report's whole
   * goes from the bucket before its index item. Resolves to how many went.
   */
  erase(userId: string, items: readonly HeldItem[]): Promise<number>;
  /** Takes the pointers off the mark, once what they point at is seen to. */
  pointersSeenTo(userId: string): Promise<void>;
}

/** What the table is sent through: the document client, or a test's stand-in. */
export interface Sender {
  send(command: DeleteCommand | GetCommand | PutCommand | QueryCommand | UpdateCommand): Promise<unknown>;
}

/** What the reports bucket is sent through: S3's client, or a test's stand-in. */
export interface BucketSender {
  send(command: GetObjectCommand | DeleteObjectCommand): Promise<unknown>;
}

/** How many deletes are sent at once. */
const AT_ONCE = 10;

/** How much of the problem reports' wholes the download carries, in bytes: the API's answer is 6 MB at most, and the rest of it needs room. */
export const REPORT_BUDGET = 3 * 1024 * 1024;

/** A query's filter: its expression, and the names and values it uses. */
interface Filter {
  expression: string;
  names: Record<string, string>;
  values: Record<string, unknown>;
}

/** The filter that keeps the items whose `name` is the account `userId`. */
const naming = (name: string, userId: string): Filter => ({ expression: "#user = :user", names: { "#user": name }, values: { ":user": userId } });

/** The account's data in DynamoDB table `tableName`, and its problem reports' wholes in `reports` (the bucket, and S3's client). */
export function tableAccountData(
  tableName: string,
  client: Sender = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } }),
  reports: { bucket: string; s3: BucketSender } | null = null,
): AccountData {
  /** Every item of partition `pk` (that `filter` keeps). */
  const partition = async (pk: string, filter?: Filter): Promise<HeldItem[]> => {
    const found: HeldItem[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const page = (await client.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: "PK = :pk",
          ExpressionAttributeValues: { ":pk": pk, ...filter?.values },
          ...(filter ? { FilterExpression: filter.expression, ExpressionAttributeNames: filter.names } : {}),
          ConsistentRead: true,
          ...(start ? { ExclusiveStartKey: start } : {}),
        }),
      )) as { Items?: HeldItem[]; LastEvaluatedKey?: Record<string, unknown> };
      found.push(...(page.Items ?? []));
      start = page.LastEvaluatedKey;
    } while (start);
    return found;
  };
  /** The item at `key`, where it names the account `userId`. */
  const named = async (key: { PK: string; SK: string }, userId: string): Promise<HeldItem[]> => {
    const { Item } = (await client.send(new GetCommand({ TableName: tableName, Key: key, ConsistentRead: true }))) as { Item?: HeldItem };
    return Item?.userId === userId ? [Item] : [];
  };
  return {
    async held(userId, { referralCode, computers, installations }) {
      // Its reports: sent signed in, or signed out from one of its installations (DynamoDB's IN takes up to 100).
      const from = [...new Set(installations)].slice(0, 99);
      const reported: Filter = {
        expression: `#user = :user${from.length ? ` OR #installation IN (${from.map((_, i) => `:i${i}`).join(", ")})` : ""}`,
        names: { "#user": "userId", ...(from.length ? { "#installation": "installationId" } : {}) },
        values: { ":user": userId, ...Object.fromEntries(from.map((id, i) => [`:i${i}`, id])) },
      };
      const [phone, use] = await Promise.all([partition(phoneKey(userId)), partition(phoneUseKey(userId))]);
      const connections = phone.filter((item) => item.SK.startsWith("CONN#")).map((item) => item.SK.slice("CONN#".length));
      const tickets = use.filter((item) => item.SK.startsWith("TICKET#")).map((item) => item.SK.slice("TICKET#".length));
      const found = await Promise.all([
        partition(userKey(userId)),
        partition(runsKey(userId)),
        Promise.resolve(phone),
        ...connections.map((connectionId) => named(connectionPointerKey(connectionId), userId)),
        Promise.resolve(use),
        ...tickets.map((hash) => named(ticketKey(hash), userId)),
        partition("SITEREQUESTS", naming("userId", userId)),
        partition(OWED_REFERRALS, naming("userId", userId)),
        partition(OPEN_RUNS, naming("userId", userId)),
        partition("AUDIT", naming("target", userId)),
        partition(REPORTS, reported),
        partition(`REPORTLIMIT#account#${userId}`),
        partition(`SITEOUTCOMELIMIT#${userId}`),
        referralCode ? named(referralCodeKey(referralCode), userId) : Promise.resolve([]),
        ...[...new Set(computers)].map((computer) => named(trialComputerKey(computer), userId)),
      ]);
      return found.flat();
    },
    async reports(items) {
      const wholes: ReportWhole[] = [];
      let left = REPORT_BUDGET;
      for (const item of items.filter((held) => held.PK === REPORTS && typeof held.reportId === "string")) {
        const reportId = item.reportId as string;
        if (!reports) {
          wholes.push({ reportId, omitted: "This function isn't given the reports bucket" });
          continue;
        }
        const bytes = Number(item.bytes ?? 0);
        if (bytes > left) {
          wholes.push({ reportId, omitted: "Too large to carry with the rest: ask us for it" });
          continue;
        }
        try {
          const object = (await reports.s3.send(new GetObjectCommand({ Bucket: reports.bucket, Key: objectKey(reportId) }))) as { Body?: { transformToString(encoding: string): Promise<string> } };
          const text = (await object.Body?.transformToString("utf-8")) ?? "";
          left -= Buffer.byteLength(text);
          wholes.push({ reportId, report: JSON.parse(text) });
        } catch (err) {
          if ((err as { name?: string }).name !== "NoSuchKey") throw err;
          wholes.push({ reportId, omitted: "Gone from the bucket already" });
        }
      }
      return wholes;
    },
    async markDeleted(userId, at, { referralCode, computers, installations }) {
      const expiresAt = Math.floor(Date.parse(at) / 1000) + DELETED_MARK_HOURS * 3600;
      await client.send(
        new PutCommand({
          TableName: tableName,
          Item: {
            ...accountKey(userId),
            deletedAt: at,
            signedOutAt: at,
            expiresAt,
            ...(referralCode ? { referralCode } : {}),
            ...(computers.length ? { computers: new Set(computers) } : {}),
            ...(installations.length ? { installations: new Set(installations) } : {}),
          },
        }),
      );
    },
    async erase(userId, items) {
      const work = items.filter((item) => !(item.PK === userKey(userId) && item.SK === "ACCOUNT"));
      for (let at = 0; at < work.length; at += AT_ONCE) {
        await Promise.all(
          work.slice(at, at + AT_ONCE).map((item) =>
            item.PK.startsWith("TRIALCOMPUTER#")
              ? unlinkClaim(item, userId)
              : forget(item),
          ),
        );
      }
      return work.length;
    },
    async pointersSeenTo(userId) {
      await client.send(new UpdateCommand({ TableName: tableName, Key: accountKey(userId), UpdateExpression: "REMOVE referralCode, computers, installations", ConditionExpression: "attribute_exists(deletedAt)" }));
    },
  };

  /** Deletes `item`; a problem report's whole first, from the bucket (one gone already is no error), so its index item is never gone while it stays. */
  async function forget(item: HeldItem): Promise<void> {
    if (item.PK === REPORTS && typeof item.reportId === "string") {
      if (!reports) throw new Error("REPORTS_BUCKET isn't set: the infrastructure gives it to DELETE /account");
      await reports.s3.send(new DeleteObjectCommand({ Bucket: reports.bucket, Key: objectKey(item.reportId) }));
    }
    await client.send(new DeleteCommand({ TableName: tableName, Key: { PK: item.PK, SK: item.SK } }));
  }

  /** The computer's trial claim, kept so it has no trial again, with the account taken off it: unless another account's claim since. */
  async function unlinkClaim(item: HeldItem, userId: string): Promise<void> {
    try {
      await client.send(new UpdateCommand({ TableName: tableName, Key: { PK: item.PK, SK: item.SK }, UpdateExpression: "REMOVE userId", ConditionExpression: "userId = :user", ExpressionAttributeValues: { ":user": userId } }));
    } catch (err) {
      if ((err as { name?: string }).name !== "ConditionalCheckFailedException") throw err;
    }
  }
}

let fromEnvironment: AccountData | undefined;

/** The account data in the table and the reports bucket the infrastructure names (TABLE_NAME, REPORTS_BUCKET), made at the first request. */
export function accountDataFromEnvironment(env: NodeJS.ProcessEnv = process.env): AccountData {
  if (fromEnvironment) return fromEnvironment;
  if (!env.TABLE_NAME) throw new Error("TABLE_NAME isn't set: the infrastructure gives it to each function that reads the table");
  fromEnvironment = tableAccountData(env.TABLE_NAME, undefined, env.REPORTS_BUCKET ? { bucket: env.REPORTS_BUCKET, s3: new S3Client({}) } : null);
  return fromEnvironment;
}
