import { DynamoDBClient, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { type AccountRecord, userKey, type UsageItem, type Written } from "./accounts.ts";
import type { AccountStatus } from "./accountState.ts";
import { METERED_PLAN } from "./plans.ts";

/**
 * OneProfile Run's runs (docs/aws-architecture.md, "OneProfile Pro and Run"): a run is one YOLO pass
 * over every section (prequalifications, sign-ups, simple sign-ups and quotes) for one profile, or
 * one site run by itself. Within RETRY_HOURS of a billed pass's start, every YOLO start of the same
 * profile (another section of the pass, its Continue, a pass over Needs you, a section again) and
 * every site it runs alone is part of it; within RETRY_HOURS of a billed site run alone, running
 * that site again is. The app says each run as it starts (POST /runs): its id, which it makes,
 * whether it is a YOLO start or a site alone, and codes of the profile and the site, which it makes
 * on the computer with a key that never leaves it, so the backend can tell profiles and sites
 * apart, but never which they are. The backend alone decides what is billed, and tells Stripe
 * each billed run once.
 *
 * Its items are in a partition of their own (`RUNS#<sub>`), so the account's query (access pattern
 * 1) never reads them; the period's count is the account's USAGE item, which it does.
 */

/** How long a billed run covers what it ran, from its start: a pass every section and site of its profile, a site run alone that site. */
export const RETRY_HOURS = 24;

/** How long a run's record is kept: a year and a little, for a question about an invoice. */
export const RUN_RECORD_DAYS = 400;

/** A run's id: a UUID the app made for it. */
export const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A profile's or a site's code, as the app makes them: 16 bytes of an HMAC, base64url. */
export const CODE = /^[A-Za-z0-9_-]{22}$/;

/** What a run is: a YOLO start (a pass over the sections, or part of one), or a site run alone. */
export const RUN_KINDS = ["yolo", "site"] as const;
export type RunKind = (typeof RUN_KINDS)[number];

/** A run as the app says it: which kind, whose (the profile's code), and for a site run alone, which site (its code). */
export interface RunAsked {
  kind: RunKind;
  profile: string;
  site?: string;
}

/**
 * A RUN#<runId> item: the record of a run the account started. `pending` until Stripe has been
 * told of it, then `billed`; or `retry`, part of the billed runs it names, never told to Stripe.
 */
export interface RunItem {
  runId: string;
  kind: RunKind;
  /** The server's time of its first request, ISO 8601: the time Stripe is told it started. */
  startedAt: string;
  state: "pending" | "billed" | "retry";
  /** For a retry, the billed run it is part of. */
  retryOf?: string;
  /** When Stripe was told of it. */
  billedAt?: string;
  /** Its time to live, in seconds since 1970: RUN_RECORD_DAYS on. */
  expiresAt: number;
}

/** A COVER#<startedAt>#<runId> item: what a billed run covers for RETRY_HOURS (RunAsked: a pass, its profile; a site alone, that site), so running it again within them bills nothing. */
export interface CoverItem extends RunAsked {
  runId: string;
  startedAt: string;
  /** Its time to live, in seconds since 1970: a day after RETRY_HOURS, as time to live lags. */
  expiresAt: number;
}

/** A billed run's last write: its record billed, its sites covered, and the period's count raised, on condition the USAGE item is still `seen`. */
export interface Billing {
  runId: string;
  at: string;
  cover: CoverItem;
  seen: UsageItem | null;
  usage: UsageItem;
}

export interface Runs {
  /** The run's record, read consistently, or null for a run the account never started. */
  run(userId: string, runId: string): Promise<RunItem | null>;
  /** The billed runs that cover what they ran at `since` or later: those started since. */
  covering(userId: string, since: string): Promise<CoverItem[]>;
  /** The account's USAGE item, read consistently, or null. */
  usage(userId: string): Promise<UsageItem | null>;
  /** Puts the run's record, if it has none: "conflict" where it has (another request started it). */
  start(userId: string, run: RunItem): Promise<Written>;
  /**
   * Records that Stripe was told of the billed run (Billing), one transaction: its record `billed`
   * on condition it is pending, its COVER# item, and its USAGE on condition it is as read.
   * "conflict" where either changed: another request billed it, or another run counted.
   */
  bill(userId: string, billing: Billing): Promise<Written>;
}

/** What the table is sent through: the document client, or a test's stand-in. */
export interface Sender {
  send(command: GetCommand | PutCommand | QueryCommand | TransactWriteCommand): Promise<unknown>;
}

export const runsKey = (userId: string) => `RUNS#${userId}`;
export const runKey = (userId: string, runId: string) => ({ PK: runsKey(userId), SK: `RUN#${runId}` });
export const coverKey = (userId: string, cover: Pick<CoverItem, "startedAt" | "runId">) => ({ PK: runsKey(userId), SK: `COVER#${cover.startedAt}#${cover.runId}` });
export const usageKey = (userId: string) => ({ PK: userKey(userId), SK: "USAGE" });

/**
 * The billed run (of `covers`, those started within RETRY_HOURS of `now`) that `run` is part of:
 * for any run, a pass of the same profile; for a site run alone, also that site's own run alone.
 * Null where none is: a new run.
 */
export function retryOf(run: RunAsked, covers: readonly CoverItem[], now: Date): string | null {
  const fresh = covers.filter((cover) => cover.profile === run.profile && now.getTime() - Date.parse(cover.startedAt) < RETRY_HOURS * 3_600_000);
  const pass = fresh.find((cover) => cover.kind === "yolo");
  if (pass) return pass.runId;
  if (run.kind !== "site") return null;
  return fresh.find((cover) => cover.kind === "site" && cover.site === run.site)?.runId ?? null;
}

/** The USAGE item after one more billed run at `at`, in the period ending `periodEnd`: the count raised, or a new period's first. */
export function usageAfter(seen: UsageItem | null, periodEnd: string, at: string): UsageItem {
  return { periodEnd, runs: seen?.periodEnd === periodEnd ? seen.runs + 1 : 1, lastRunAt: at };
}

/** The runs billed in the period ending `periodEnd`, by `usage`: none where it counted another. */
export function runsIn(usage: UsageItem | null, periodEnd: string | null | undefined): number {
  return usage && periodEnd && usage.periodEnd === periodEnd ? Number(usage.runs) || 0 : 0;
}

/**
 * The Stripe customer an account's runs bill, on OneProfile Run's Stripe subscription; null for
 * any other account, which isn't billed by the run: Pro, a trial, the owner's or a running tester's
 * (`role`), and a test subscription the admin script set.
 */
export function meteredCustomer(record: Pick<AccountRecord, "account" | "subscription">, status: Pick<AccountStatus, "plan" | "role">): string | null {
  if (status.role !== null || status.plan !== METERED_PLAN || record.subscription?.provider !== "stripe") return null;
  return record.account?.providerCustomerId ?? null;
}

/** The runs in DynamoDB table `tableName`. */
export function tableRuns(tableName: string, client: Sender = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } })): Runs {
  const strip = <T>(item: Record<string, unknown>): T => {
    const { PK: _pk, SK: _sk, ...rest } = item;
    return rest as T;
  };
  return {
    async run(userId, runId) {
      const { Item } = (await client.send(new GetCommand({ TableName: tableName, Key: runKey(userId, runId), ConsistentRead: true }))) as { Item?: Record<string, unknown> };
      return Item ? strip<RunItem>(Item) : null;
    },
    async covering(userId, since) {
      const found: CoverItem[] = [];
      let start: Record<string, unknown> | undefined;
      do {
        const page = (await client.send(
          new QueryCommand({
            TableName: tableName,
            KeyConditionExpression: "PK = :pk AND SK BETWEEN :from AND :to",
            ExpressionAttributeValues: { ":pk": runsKey(userId), ":from": `COVER#${since}`, ":to": "COVER#~" },
            ConsistentRead: true,
            ...(start ? { ExclusiveStartKey: start } : {}),
          }),
        )) as { Items?: Record<string, unknown>[]; LastEvaluatedKey?: Record<string, unknown> };
        for (const item of page.Items ?? []) found.push(strip<CoverItem>(item));
        start = page.LastEvaluatedKey;
      } while (start);
      return found;
    },
    async usage(userId) {
      const { Item } = (await client.send(new GetCommand({ TableName: tableName, Key: usageKey(userId), ConsistentRead: true }))) as { Item?: Record<string, unknown> };
      return Item ? strip<UsageItem>(Item) : null;
    },
    async start(userId, run) {
      try {
        await client.send(new PutCommand({ TableName: tableName, Item: { ...runKey(userId, run.runId), ...run }, ConditionExpression: "attribute_not_exists(PK)" }));
        return "written";
      } catch (err) {
        if ((err as { name?: string }).name === "ConditionalCheckFailedException") return "conflict";
        throw err;
      }
    },
    async bill(userId, { runId, at, cover, seen, usage }) {
      const asRead = seen
        ? { ConditionExpression: "#end = :end AND #runs = :runs", ExpressionAttributeNames: { "#end": "periodEnd", "#runs": "runs" }, ExpressionAttributeValues: { ":end": seen.periodEnd, ":runs": seen.runs } }
        : { ConditionExpression: "attribute_not_exists(PK)" };
      try {
        await client.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Update: {
                  TableName: tableName,
                  Key: runKey(userId, runId),
                  UpdateExpression: "SET #state = :billed, billedAt = :at",
                  ConditionExpression: "#state = :pending",
                  ExpressionAttributeNames: { "#state": "state" },
                  ExpressionAttributeValues: { ":billed": "billed", ":pending": "pending", ":at": at },
                },
              },
              { Put: { TableName: tableName, Item: { ...coverKey(userId, cover), ...cover }, ConditionExpression: "attribute_not_exists(PK)" } },
              { Put: { TableName: tableName, Item: { ...usageKey(userId), ...usage }, ...asRead } },
            ],
          }),
        );
        return "written";
      } catch (err) {
        if (err instanceof TransactionCanceledException && err.CancellationReasons?.some((reason) => reason.Code === "ConditionalCheckFailed" || reason.Code === "TransactionConflict")) return "conflict";
        throw err;
      }
    },
  };
}

let fromEnvironment: Runs | undefined;

/** The runs in the table the infrastructure names (TABLE_NAME), made at the first request. */
export function runsFromEnvironment(env: NodeJS.ProcessEnv = process.env): Runs {
  if (fromEnvironment) return fromEnvironment;
  if (!env.TABLE_NAME) throw new Error("TABLE_NAME isn't set: the infrastructure gives it to each function that reads the table");
  fromEnvironment = tableRuns(env.TABLE_NAME);
  return fromEnvironment;
}
