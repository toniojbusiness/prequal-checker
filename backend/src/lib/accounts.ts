import { DynamoDBClient, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import { PLAN_DEFAULTS, type PlanId } from "./plans.ts";

/** An account's ACCOUNT item (docs/aws-architecture.md, "DynamoDB design"), as far as the backend reads it. */
export interface AccountItem {
  createdAt?: string;
  termsVersion?: string;
  termsAcceptedAt?: string;
  /** Set by an administrator (the admin script): the account may do nothing until it is cleared. */
  disabledAt?: string;
  disabledReason?: string;
}

/** The account's one trial, started by the server at its first GET /me with the current terms accepted. */
export interface TrialItem {
  plan: string;
  /** The server's times, ISO 8601. */
  startedAt: string;
  endsAt: string;
  /** The installation it started on. */
  installationId?: string;
  /** The TRIALCOMPUTER# key of the computer it started on, which no other account's trial may start on. */
  computer?: string;
}

/** The account's subscription, as the payment provider's webhook writes it (Phase 8). */
export interface SubscriptionItem {
  /** One of SUBSCRIPTION_STATUSES (accountState.ts). */
  status: string;
  plan: string;
  currentPeriodEnd?: string;
  cancelAtPeriodEnd?: boolean;
  /** When the first payment failed, for PAST_DUE: its grace runs from it. */
  pastDueSince?: string;
  provider?: string;
  providerSubscriptionId?: string;
  lastEventAt?: string;
}

/** Everything about an account the request is authorized with, from one query on its partition. */
export interface AccountRecord {
  account: AccountItem | null;
  trial: TrialItem | null;
  subscription: SubscriptionItem | null;
  /** The account's ENTITLEMENTS item: its overrides of the plan's limits, if support granted any. */
  entitlements: Record<string, unknown> | null;
}

/** A terms acceptance, as POST /terms records it. */
export interface Acceptance {
  version: string;
  /** The server's time, ISO 8601. */
  at: string;
  installationId: string | null;
  network: string | null;
}

/** A trial to start: its times are the server's. */
export interface TrialStart {
  plan: PlanId;
  startedAt: string;
  endsAt: string;
  installationId: string | null;
  /** The computer's TRIALCOMPUTER# key (computers.ts). */
  computer: string;
}

/** How starting a trial went: started; the account had one already (another request started it); or the computer had one, for another account. */
export type TrialOutcome = "started" | "exists" | "computer_used";

/** The accounts in the table: what the routes read and write of them. */
export interface Accounts {
  /** The account's ACCOUNT item, read consistently (a write a moment ago is seen), or null before its first write. */
  account(userId: string): Promise<AccountItem | null>;
  /**
   * The account's items, from one consistent query on its partition (access pattern 1): the
   * account, trial, subscription and entitlement overrides, each null where there is none.
   */
  record(userId: string): Promise<AccountRecord>;
  /** The PLAN#<plan> item's entitlements, seeding it from the code's defaults (plans.ts) the first time it is asked for. */
  plan(plan: PlanId): Promise<Record<string, unknown>>;
  /**
   * Starts the account's trial, once an account and once a computer (access pattern 2): the TRIAL
   * item and the computer's TRIALCOMPUTER# claim, both or neither, each only if there is none.
   */
  startTrial(userId: string, trial: TrialStart): Promise<TrialOutcome>;
  /**
   * Records `acceptance`: its TERMS#<version> item, kept as the record, and the account's
   * termsVersion and termsAcceptedAt, making the ACCOUNT item the first time. A version already
   * accepted changes nothing. Resolves to when the version was accepted: `acceptance.at`, or the
   * first acceptance's time.
   */
  acceptTerms(userId: string, acceptance: Acceptance): Promise<string>;
}

/** What the table is sent through: the document client, or a test's stand-in. */
export interface Sender {
  send(command: GetCommand | PutCommand | QueryCommand | TransactWriteCommand): Promise<unknown>;
}

export const userKey = (userId: string) => `USER#${userId}`;
export const accountKey = (userId: string) => ({ PK: userKey(userId), SK: "ACCOUNT" });
export const planKey = (plan: PlanId) => ({ PK: `PLAN#${plan}`, SK: "ENTITLEMENTS" });
/** A computer's trial claim: keyed by the backend's own HMAC of the app's machine key (computers.ts), never the machine's id. */
export const trialComputerKey = (computer: string) => ({ PK: `TRIALCOMPUTER#${computer}`, SK: "CLAIM" });

/** Whether `err` is a transaction cancelled for a condition that failed (at `index`, or any). */
function conditionFailed(err: unknown, index?: number): boolean {
  if (!(err instanceof TransactionCanceledException)) return false;
  const reasons = err.CancellationReasons ?? [];
  return index === undefined ? reasons.some((reason) => reason.Code === "ConditionalCheckFailed") : reasons[index]?.Code === "ConditionalCheckFailed";
}

/** The accounts in DynamoDB table `tableName`. */
export function tableAccounts(tableName: string, client: Sender = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } })): Accounts {
  const account = async (userId: string): Promise<AccountItem | null> => {
    const { Item } = (await client.send(new GetCommand({ TableName: tableName, Key: accountKey(userId), ConsistentRead: true }))) as { Item?: AccountItem };
    return Item ?? null;
  };
  return {
    account,
    async record(userId) {
      const record: AccountRecord = { account: null, trial: null, subscription: null, entitlements: null };
      let start: Record<string, unknown> | undefined;
      do {
        const page = (await client.send(
          new QueryCommand({ TableName: tableName, KeyConditionExpression: "PK = :pk", ExpressionAttributeValues: { ":pk": userKey(userId) }, ConsistentRead: true, ...(start ? { ExclusiveStartKey: start } : {}) }),
        )) as { Items?: Record<string, unknown>[]; LastEvaluatedKey?: Record<string, unknown> };
        for (const item of page.Items ?? []) {
          if (item.SK === "ACCOUNT") record.account = item as AccountItem;
          else if (item.SK === "TRIAL") record.trial = item as unknown as TrialItem;
          else if (item.SK === "SUBSCRIPTION") record.subscription = item as unknown as SubscriptionItem;
          else if (item.SK === "ENTITLEMENTS") record.entitlements = item;
        }
        start = page.LastEvaluatedKey;
      } while (start);
      return record;
    },
    async plan(plan) {
      const { Item } = (await client.send(new GetCommand({ TableName: tableName, Key: planKey(plan) }))) as { Item?: Record<string, unknown> };
      if (Item) return Item;
      // The first time the plan is asked for: its item from the code's defaults, unless another
      // request (or an administrator) wrote one meanwhile, which is then left as it is.
      const seeded = { ...planKey(plan), ...PLAN_DEFAULTS[plan] };
      try {
        await client.send(new PutCommand({ TableName: tableName, Item: seeded, ConditionExpression: "attribute_not_exists(PK)" }));
      } catch (err) {
        if ((err as { name?: string }).name !== "ConditionalCheckFailedException") throw err;
        const { Item: written } = (await client.send(new GetCommand({ TableName: tableName, Key: planKey(plan), ConsistentRead: true }))) as { Item?: Record<string, unknown> };
        return written ?? seeded;
      }
      return seeded;
    },
    async startTrial(userId, { plan, startedAt, endsAt, installationId, computer }) {
      try {
        await client.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Put: {
                  TableName: tableName,
                  Item: { PK: userKey(userId), SK: "TRIAL", plan, startedAt, endsAt, computer, ...(installationId ? { installationId } : {}) },
                  ConditionExpression: "attribute_not_exists(PK)",
                },
              },
              { Put: { TableName: tableName, Item: { ...trialComputerKey(computer), userId, claimedAt: startedAt }, ConditionExpression: "attribute_not_exists(PK)" } },
            ],
          }),
        );
        return "started";
      } catch (err) {
        // A trial already there (another request's, a moment ago) answers as the account's own;
        // otherwise the computer's claim is another account's.
        if (conditionFailed(err, 0)) return "exists";
        if (conditionFailed(err, 1)) return "computer_used";
        // Two requests starting it at once: one of them won, which a read shows.
        if (err instanceof TransactionCanceledException && err.CancellationReasons?.some((reason) => reason.Code === "TransactionConflict")) return "exists";
        throw err;
      }
    },
    async acceptTerms(userId, { version, at, installationId, network }) {
      try {
        // Both or neither: the record of this acceptance, and the account saying it accepted. Each
        // is conditional on this version not being accepted before, so a repeat writes nothing.
        await client.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Put: {
                  TableName: tableName,
                  Item: { PK: userKey(userId), SK: `TERMS#${version}`, acceptedAt: at, ...(installationId ? { installationId } : {}), ...(network ? { network } : {}) },
                  ConditionExpression: "attribute_not_exists(PK)",
                },
              },
              {
                Update: {
                  TableName: tableName,
                  Key: accountKey(userId),
                  UpdateExpression: "SET termsVersion = :version, termsAcceptedAt = :at, createdAt = if_not_exists(createdAt, :at) ADD #version :one",
                  ConditionExpression: "attribute_not_exists(termsVersion) OR termsVersion <> :version",
                  ExpressionAttributeNames: { "#version": "version" },
                  ExpressionAttributeValues: { ":version": version, ":at": at, ":one": 1 },
                },
              },
            ],
          }),
        );
        return at;
      } catch (err) {
        if (!conditionFailed(err)) throw err;
        const current = await account(userId);
        if (current?.termsVersion !== version || !current.termsAcceptedAt) throw new Error(`The terms ${version} were accepted before, but the account says ${current?.termsVersion ?? "none"}`);
        return current.termsAcceptedAt;
      }
    },
  };
}

let fromEnvironment: Accounts | undefined;

/** The accounts in the table the infrastructure names (TABLE_NAME), made at the first request. */
export function accountsFromEnvironment(env: NodeJS.ProcessEnv = process.env): Accounts {
  if (fromEnvironment) return fromEnvironment;
  if (!env.TABLE_NAME) throw new Error("TABLE_NAME isn't set: the infrastructure gives it to each function that reads the table");
  fromEnvironment = tableAccounts(env.TABLE_NAME);
  return fromEnvironment;
}
