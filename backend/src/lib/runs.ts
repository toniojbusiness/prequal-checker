import { DynamoDBClient, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { type AccountRecord, userKey, type UsageItem, type Written } from "./accounts.ts";
import type { AccountStatus } from "./accountState.ts";
import { timestamp } from "./http.ts";
import { PLAN_PRICES_CENTS } from "./payments.ts";
import { RUN_PLAN } from "./plans.ts";
import { creditsKey, promotionKey } from "./rewards.ts";

/**
 * OneProfile Run's runs (docs/aws-architecture.md, "OneProfile Run, charged as each run starts"): a
 * run is one YOLO pass over every section (prequalifications, sign-ups, simple sign-ups and quotes)
 * for one profile, or one site run by itself, and each is charged on the account's saved card as
 * it starts, before the app starts it. Within RETRY_HOURS of a charged pass's start, every YOLO
 * start of the same profile (another section of the pass, its Continue, a pass over Needs you, a
 * section again) and every site it runs alone is part of it; within RETRY_HOURS of a charged site
 * run alone, running that site again is. Neither is charged again.
 *
 * The app says each run as it starts (POST /runs): its id, which it makes, whether it is a YOLO
 * start or a site alone, codes of the profile and the site, which it makes on the computer with a
 * key that never leaves it, so the backend can tell profiles and sites apart, but never which they
 * are, and the fingerprint of the person the profile is now (POST /profiles/claim), which must be
 * one of the account's claimed people. A run covers its person: a profile edited into another
 * person between runs is a new run, charged again. The backend alone decides what is charged,
 * charges it (one PaymentIntent a run id), and only then answers that the run may start. The app
 * says again as the run's first site starts
 * (POST /runs/{runId}/begin): from then on nothing is refunded. A charged run whose first site
 * never starts is refunded: at once where the app says it failed to start (POST /runs/{runId}/refund),
 * and otherwise once its RETRY_HOURS are over (the hourly sweep, runsSweep.ts), as a run started
 * again within them is part of it and starts without another charge.
 *
 * Its items are in a partition of their own (`RUNS#<sub>`), so the account's query (access pattern
 * 1) never reads them; the month's count is the account's USAGE item, which it does. A run whose
 * money is at stake (its charge not settled, or charged and not begun) has an item in the
 * `OPENRUNS` partition too, by its start, which the sweep reads.
 */

/** How long a charged run covers what it ran, from its start: a pass every section and site of its profile, a site run alone that site. */
export const RETRY_HOURS = 24;

/** How long after its start a charged run whose first site never started is refunded: once its RETRY_HOURS are over, as a run within them would have started under it. */
export const REFUND_AFTER_HOURS = RETRY_HOURS;

/** How long a run's on-session payment page (its bank asked the customer to confirm the payment) stays open, from the run's start. */
export const CONFIRM_MINUTES = 60;

/** How long a run's record is kept: a year and a little, for a question about a payment. */
export const RUN_RECORD_DAYS = 400;

/** A run's id: a UUID the app made for it. */
export const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A profile's or a site's code, as the app makes them: 16 bytes of an HMAC, base64url. */
export const CODE = /^[A-Za-z0-9_-]{22}$/;

/** What a run is: a YOLO start (a pass over the sections, or part of one), or a site run alone. */
export const RUN_KINDS = ["yolo", "site"] as const;
export type RunKind = (typeof RUN_KINDS)[number];

/**
 * A run's state: its charge being made (`charging`), or waiting on the customer to confirm it with
 * their bank (`confirming`); `paid`, and once its first site started, `begun`; or settled without
 * starting: refused by the card (`declined`), being refunded and then refunded (`refunding`,
 * `refunded`), or given up with no money taken (`abandoned`). A `retry` is part of the charged run
 * it names, never charged itself.
 */
export const RUN_STATES = ["charging", "confirming", "paid", "begun", "declined", "refunding", "refunded", "abandoned", "retry"] as const;
export type RunState = (typeof RUN_STATES)[number];

/** The states whose money is at stake: a run in one is settled (runPayments.ts, settleRun) by the sweep, or as its account is deleted. */
export const AT_STAKE: ReadonlySet<RunState> = new Set(["charging", "confirming", "paid", "refunding"]);

/**
 * Why a charged run was refunded: the app said it failed to start before its first site
 * (`start_failed`, with its words); its first site never started within REFUND_AFTER_HOURS
 * (`never_began`: the app closed or crashed first); or its charge went through after the request
 * making it gave up (`charge_unfinished`).
 */
export const REFUND_REASONS = ["start_failed", "never_began", "charge_unfinished"] as const;
export type RefundReason = (typeof REFUND_REASONS)[number];

/** How long the app's words on a failed start may be. */
export const REFUND_DETAIL_LENGTH = 200;

/** A run as the app says it: which kind, whose (the profile's code, and the person it is now: their claim's person, profiles.ts personOf), and for a site run alone, which site (its code). */
export interface RunAsked {
  kind: RunKind;
  profile: string;
  person: string;
  site?: string;
}

/** A RUN#<runId> item: the record of a run the account started, and of its payment. */
export interface RunItem {
  runId: string;
  kind: RunKind;
  /** The person it was started for (profiles.ts personOf). */
  person?: string;
  /** The server's time of its first request, ISO 8601: when its RETRY_HOURS start. */
  startedAt: string;
  state: RunState;
  /** For a retry, the charged run it is part of. */
  retryOf?: string;
  /** What it is charged, in US cents: Run's price (`listCents`), less what the account's promo code and credits take off (promotions.ts, runPrice). */
  amountCents?: number;
  listCents?: number;
  /** The promo code that took `offCents` off; `once` where that used it up, given back with the money where the run's is. */
  promotion?: { promotionCodeId: string; code: string; offCents: number; once: boolean };
  /** The account's referral credits it took, given back with the money where the run's is. */
  creditCents?: number;
  /** Its payment: the off-session one made as it started, or the one its customer confirmed on Stripe's page. */
  paymentIntentId?: string;
  /** Stripe's page where its customer confirms the payment with their bank, while `confirming`. */
  confirmation?: { sessionId: string; url: string; expiresAt: string };
  paidAt?: string;
  /** When its first site started (POST /runs/{runId}/begin, or a retry's). */
  begunAt?: string;
  /** Why the card was refused: Stripe's code, and words the customer may be told. */
  declined?: { code: string; message: string };
  refundedAt?: string;
  refundReason?: RefundReason;
  /** The app's words on why it failed to start, for `start_failed`. */
  refundDetail?: string;
  refundId?: string;
  /** When it was given up, for `abandoned`. */
  abandonedAt?: string;
  /** Its time to live, in seconds since 1970: RUN_RECORD_DAYS on. */
  expiresAt: number;
}

/** A COVER#<startedAt>#<runId> item: what a charged run covers for RETRY_HOURS (RunAsked: a pass, its profile as the same person; a site alone, that site), so running it again within them charges nothing. A cover from before people were kept (no `person`) covers nothing more. */
export interface CoverItem extends RunAsked {
  runId: string;
  startedAt: string;
  /** Its time to live, in seconds since 1970: a day after RETRY_HOURS, as time to live lags. */
  expiresAt: number;
}

/** An OPENRUNS item: a run whose money is at stake, by its start, for the sweep to settle. */
export interface OpenRun {
  userId: string;
  runId: string;
  startedAt: string;
  /** Its time to live, in seconds since 1970: well after the sweep has settled it, should it be left. */
  expiresAt: number;
}

/**
 * A run's record moved on, in one transaction: on condition its state is one of `from`, `set`
 * written on it (its new state among them); with its COVER# item put (charged) or deleted
 * (refunded); its OPENRUNS item deleted, as its money is settled (`settles`); the promo code and
 * credits it took given back, as none of its money was kept (`returns`: declined, refunded or
 * abandoned); and the month's count raised, on condition the USAGE item is still as read.
 */
export interface Transition {
  from: readonly RunState[];
  set: Partial<Omit<RunItem, "runId" | "kind" | "startedAt" | "expiresAt">>;
  cover?: { put: CoverItem } | { delete: Pick<CoverItem, "startedAt" | "runId"> };
  settles?: Pick<OpenRun, "startedAt">;
  returns?: Pick<RunItem, "promotion" | "creditCents">;
  usage?: { seen: UsageItem | null; next: UsageItem };
}

export interface Runs {
  /** The run's record, read consistently, or null for a run the account never started. */
  run(userId: string, runId: string): Promise<RunItem | null>;
  /** The charged runs that cover what they ran at `since` or later: those started since. */
  covering(userId: string, since: string): Promise<CoverItem[]>;
  /** The account's USAGE item, read consistently, or null. */
  usage(userId: string): Promise<UsageItem | null>;
  /**
   * Puts the run's record, if it has none, with its OPENRUNS item where its money is at stake
   * (`open`), and takes what its charge takes off (`run.promotion` a once code, marked used by it;
   * `run.creditCents`, from the account's balance): "conflict" where it has a record (another
   * request started it), the code was used, or the credits aren't there any more.
   */
  start(userId: string, run: RunItem, open: boolean): Promise<Written>;
  /** Moves the run's record on (Transition): "conflict" where its state, or the USAGE item, changed since it was read. */
  move(userId: string, run: Pick<RunItem, "runId">, transition: Transition): Promise<Written>;
  /** Up to `limit` of the runs whose money is at stake, started before `before`, oldest first. */
  open(before: string, limit: number): Promise<OpenRun[]>;
  /** Deletes an OPENRUNS item left over from a run settled already. */
  forget(open: Pick<OpenRun, "userId" | "runId" | "startedAt">): Promise<void>;
}

/** What the table is sent through: the document client, or a test's stand-in. */
export interface Sender {
  send(command: DeleteCommand | GetCommand | PutCommand | QueryCommand | TransactWriteCommand): Promise<unknown>;
}

export const runsKey = (userId: string) => `RUNS#${userId}`;
export const runKey = (userId: string, runId: string) => ({ PK: runsKey(userId), SK: `RUN#${runId}` });
export const coverKey = (userId: string, cover: Pick<CoverItem, "startedAt" | "runId">) => ({ PK: runsKey(userId), SK: `COVER#${cover.startedAt}#${cover.runId}` });
export const usageKey = (userId: string) => ({ PK: userKey(userId), SK: "USAGE" });
export const OPEN_RUNS = "OPENRUNS";
export const openKey = (open: Pick<OpenRun, "userId" | "runId" | "startedAt">) => ({ PK: OPEN_RUNS, SK: `${open.startedAt}#${open.userId}#${open.runId}` });

/** The seconds since 1970 of an ISO time, `days` on: an item's time to live. */
export const expiresAfter = (iso: string, days: number) => Math.floor(Date.parse(iso) / 1000) + Math.round(days * 86_400);

/**
 * The charged run (of `covers`, those started within RETRY_HOURS of `now`) that `run` is part of:
 * for any run, a pass of the same profile and the same person; for a site run alone, also that
 * site's own run alone, for the same person. Null where none is: a new run, as is one whose
 * profile was edited into another person since.
 */
export function retryOf(run: RunAsked, covers: readonly CoverItem[], now: Date): string | null {
  const fresh = covers.filter((cover) => cover.profile === run.profile && cover.person === run.person && now.getTime() - Date.parse(cover.startedAt) < RETRY_HOURS * 3_600_000);
  const pass = fresh.find((cover) => cover.kind === "yolo");
  if (pass) return pass.runId;
  if (run.kind !== "site") return null;
  return fresh.find((cover) => cover.kind === "site" && cover.site === run.site)?.runId ?? null;
}

/** The end of the calendar month (UTC) `at` is in: the first moment of the next, which the month's USAGE is counted by. */
export function monthEnd(at: Date): string {
  return timestamp(new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1)));
}

/**
 * The USAGE item after one more run, charged `cents`, begun at `at` in the month ending `periodEnd`:
 * the count and what they were charged raised, or a new month's first. A month counted before runs
 * could be charged less than Run's price was charged its price for each.
 */
export function usageAfter(seen: UsageItem | null, periodEnd: string, at: string, cents: number): UsageItem {
  if (seen?.periodEnd !== periodEnd) return { periodEnd, runs: 1, cents, lastRunAt: at };
  return { periodEnd, runs: seen.runs + 1, cents: (seen.cents ?? seen.runs * PLAN_PRICES_CENTS[RUN_PLAN]) + cents, lastRunAt: at };
}

/** What the runs counted in the month ending `periodEnd` were charged, in US cents, by `usage`. */
export function chargedIn(usage: UsageItem | null, periodEnd: string | null | undefined): number {
  if (!usage || !periodEnd || usage.periodEnd !== periodEnd) return 0;
  return Number(usage.cents ?? (Number(usage.runs) || 0) * PLAN_PRICES_CENTS[RUN_PLAN]) || 0;
}

/** The runs counted in the month ending `periodEnd`, by `usage`: none where it counted another. */
export function runsIn(usage: UsageItem | null, periodEnd: string | null | undefined): number {
  return usage && periodEnd && usage.periodEnd === periodEnd ? Number(usage.runs) || 0 : 0;
}

/**
 * The Stripe customer an account's runs are charged to: a OneProfile Run account's, its card saved
 * through Stripe; null for any other account, which isn't charged by the run: Pro, a trial, the
 * owner's or a running tester's (`role`), and a test subscription the admin script set.
 */
export function runCustomer(record: Pick<AccountRecord, "account" | "subscription">, status: Pick<AccountStatus, "plan" | "role">): string | null {
  if (status.role !== null || status.plan !== RUN_PLAN || record.subscription?.provider !== "stripe") return null;
  return record.account?.providerCustomerId ?? null;
}

/** The runs in DynamoDB table `tableName`. */
export function tableRuns(tableName: string, client: Sender = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } })): Runs {
  const strip = <T>(item: Record<string, unknown>): T => {
    const { PK: _pk, SK: _sk, ...rest } = item;
    return rest as T;
  };
  const conflicted = (err: unknown) => err instanceof TransactionCanceledException && !!err.CancellationReasons?.some((reason) => reason.Code === "ConditionalCheckFailed" || reason.Code === "TransactionConflict");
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
    async start(userId, run, open) {
      const record = { Put: { TableName: tableName, Item: { ...runKey(userId, run.runId), ...run }, ConditionExpression: "attribute_not_exists(PK)" } };
      const openRun: OpenRun = { userId, runId: run.runId, startedAt: run.startedAt, expiresAt: expiresAfter(run.startedAt, 30) };
      const takes = [
        ...(run.promotion?.once
          ? [
              {
                Update: {
                  TableName: tableName,
                  Key: promotionKey(userId, run.promotion.promotionCodeId),
                  UpdateExpression: "SET usedBy = :run, usedAt = :at",
                  ConditionExpression: "attribute_exists(PK) AND attribute_not_exists(usedBy)",
                  ExpressionAttributeValues: { ":run": run.runId, ":at": run.startedAt },
                },
              },
            ]
          : []),
        ...(run.creditCents
          ? [{ Update: { TableName: tableName, Key: creditsKey(userId), UpdateExpression: "SET balanceCents = balanceCents - :cents", ConditionExpression: "balanceCents >= :cents", ExpressionAttributeValues: { ":cents": run.creditCents } } }]
          : []),
      ];
      try {
        await client.send(new TransactWriteCommand({ TransactItems: [record, ...(open ? [{ Put: { TableName: tableName, Item: { ...openKey(openRun), ...openRun } } }] : []), ...takes] }));
        return "written";
      } catch (err) {
        if (conflicted(err)) return "conflict";
        throw err;
      }
    },
    async move(userId, { runId }, { from, set, cover, settles, returns, usage }) {
      const names: Record<string, string> = { "#state": "state" };
      const values: Record<string, unknown> = {};
      const sets = Object.entries(set).map(([name, value], i) => {
        names[`#s${i}`] = name;
        values[`:s${i}`] = value;
        return `#s${i} = :s${i}`;
      });
      const states = from.map((state, i) => {
        values[`:f${i}`] = state;
        return `:f${i}`;
      });
      const asRead = (seen: UsageItem | null) =>
        seen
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
                  UpdateExpression: `SET ${sets.join(", ")}`,
                  ConditionExpression: `#state IN (${states.join(", ")})`,
                  ExpressionAttributeNames: names,
                  ExpressionAttributeValues: values,
                },
              },
              ...(cover && "put" in cover ? [{ Put: { TableName: tableName, Item: { ...coverKey(userId, cover.put), ...cover.put }, ConditionExpression: "attribute_not_exists(PK)" } }] : []),
              ...(cover && "delete" in cover ? [{ Delete: { TableName: tableName, Key: coverKey(userId, cover.delete) } }] : []),
              ...(settles ? [{ Delete: { TableName: tableName, Key: openKey({ userId, runId, startedAt: settles.startedAt }) } }] : []),
              // Given back, as none of its money was kept: the once code it used, and its credits.
              ...(returns?.promotion?.once
                ? [
                    {
                      Update: {
                        TableName: tableName,
                        Key: promotionKey(userId, returns.promotion.promotionCodeId),
                        UpdateExpression: "REMOVE usedBy, usedAt",
                        ConditionExpression: "usedBy = :run OR attribute_not_exists(usedBy)",
                        ExpressionAttributeValues: { ":run": runId },
                      },
                    },
                  ]
                : []),
              ...(returns?.creditCents ? [{ Update: { TableName: tableName, Key: creditsKey(userId), UpdateExpression: "ADD balanceCents :cents", ExpressionAttributeValues: { ":cents": returns.creditCents } } }] : []),
              ...(usage ? [{ Put: { TableName: tableName, Item: { ...usageKey(userId), ...usage.next }, ...asRead(usage.seen) } }] : []),
            ],
          }),
        );
        return "written";
      } catch (err) {
        if (conflicted(err)) return "conflict";
        throw err;
      }
    },
    async open(before, limit) {
      const { Items } = (await client.send(
        new QueryCommand({ TableName: tableName, KeyConditionExpression: "PK = :pk AND SK < :before", ExpressionAttributeValues: { ":pk": OPEN_RUNS, ":before": before }, Limit: limit }),
      )) as { Items?: Record<string, unknown>[] };
      return (Items ?? []).map((item) => strip<OpenRun>(item));
    },
    async forget(open) {
      await client.send(new DeleteCommand({ TableName: tableName, Key: openKey(open) }));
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
