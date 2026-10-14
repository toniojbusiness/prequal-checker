import { DynamoDBClient, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { PLAN_DEFAULTS, type PlanId } from "./plans.ts";

/** An account's ACCOUNT item (docs/aws-architecture.md, "DynamoDB design"), as far as the backend reads it. */
export interface AccountItem {
  createdAt?: string;
  termsVersion?: string;
  termsAcceptedAt?: string;
  /** Set by an administrator (the admin script): the account may do nothing until it is cleared. */
  disabledAt?: string;
  disabledReason?: string;
  /** The devices that hold one of the plan's: PENDING and ACTIVE ones. */
  activeDevices?: number;
  /** The people (PROFILE# claims) the account has. */
  activeProfiles?: number;
  /** When each device removal of the last 30 days was made, ISO 8601: the swaps used. */
  recentSwaps?: string[];
  /** When each device code of the last day was emailed, ISO 8601. */
  recentCodes?: string[];
  /** The random salt the app derives its profile fingerprints with (POST /profiles/claim), base64url. */
  profileSalt?: string;
  /** Raised by every change that decides on what the item said: a write conditioned on it fails if another came between. */
  version?: number;
}

export const DEVICE_STATUSES = ["PENDING", "ACTIVE", "REMOVED"] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];

/** A DEVICE#<installationId> item: an installation of the app on the account, and the Cognito device its sign-in is bound to. */
export interface DeviceItem {
  installationId: string;
  status: DeviceStatus;
  platform?: string;
  appVersion?: string;
  /** The customer's name for it: the computer's name. */
  label?: string;
  registeredAt?: string;
  verifiedAt?: string;
  lastSeenAt?: string;
  removedAt?: string;
  /** The Cognito device (the access token's device_key) whose sign-in its code was entered on: the only one that may use it. */
  cognitoDeviceKey?: string;
}

/** A VERIFY#<installationId> item: the code emailed for an installation, kept only as its hash. */
export interface CodeItem {
  installationId: string;
  /** The backend's HMAC of the code (devices.ts), never the code. */
  codeHash: string;
  /** Wrong codes entered against it. */
  attempts: number;
  sentAt: string;
  /** Where it was emailed, masked as the answers show it (s•••@example.com). */
  sentTo?: string;
  /** When it stops being accepted, in seconds since 1970: also the table's time to live. */
  expiresAt: number;
}

/** A PROFILE#<key> item: a person the account claimed against its plan's (POST /profiles/claim). */
export interface ProfileClaimItem {
  /** The backend's HMAC of the app's fingerprint of the person (profiles.ts). */
  key: string;
  claimedAt: string;
  installationId?: string;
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
  /** Its DEVICE# items, removed ones too. */
  devices: DeviceItem[];
  /** Its VERIFY# items: the codes emailed and not yet entered. */
  codes: CodeItem[];
  /** Its PROFILE# claims. */
  profiles: ProfileClaimItem[];
}

/** The record of an account that has no items. */
export const EMPTY_RECORD: Readonly<AccountRecord> = { account: null, trial: null, subscription: null, entitlements: null, devices: [], codes: [], profiles: [] };

/** How a write conditioned on what was read went: made, or not, as something changed since (read again and decide again). */
export type Written = "written" | "conflict";

/**
 * A device registering, as one transaction (access pattern 3): the DEVICE# item put (new, or a
 * removed one coming back), its code kept, and on the account one more of the plan's devices taken,
 * on condition that fewer than `maxDevices` are, and that its `version` is still the one decided on.
 */
export interface Registration {
  version: number;
  device: DeviceItem;
  /** The device's status before: none (a new installation), or REMOVED (it comes back). */
  was: null | "REMOVED";
  maxDevices: number;
  code: CodeItem;
  /** The account's code sends of the last day, with this one. */
  recentCodes: string[];
}

/** A new code for a device that waits on one (PENDING), or an active one asking again from another sign-in: the device's status must still be `status`. */
export interface CodeSend {
  version: number;
  status: "PENDING" | "ACTIVE";
  code: CodeItem;
  recentCodes: string[];
}

/** A code entered rightly: the device becomes ACTIVE, bound to `cognitoDeviceKey`, and the code goes, both only if neither changed since. */
export interface Verification {
  installationId: string;
  /** The device's status and Cognito device before (ACTIVE: another sign-in's, which this one replaces). */
  from: { status: "PENDING" | "ACTIVE"; cognitoDeviceKey: string | null };
  cognitoDeviceKey: string;
  /** The code's hash and attempts as read. */
  codeHash: string;
  attempts: number;
  at: string;
  details: DeviceDetails;
}

/** What a device says of itself each time it registers. */
export interface DeviceDetails {
  platform: string;
  appVersion: string;
  label?: string;
}

/**
 * A device removed (access pattern 4): REMOVED with the time, its code gone, and on the account one
 * fewer of the plan's devices and `recentSwaps` as given (the last 30 days' removals, with this one
 * for an ACTIVE device), on condition that its `version` is still the one decided on.
 */
export interface Removal {
  version: number;
  installationId: string;
  from: "PENDING" | "ACTIVE";
  at: string;
  recentSwaps: string[];
}

/** How a profile claim went: claimed now, claimed before (nothing used), or the plan's people all claimed. */
export type ClaimOutcome = "claimed" | "exists" | "limit";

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
  /** Registers a device within the plan's limit (Registration). */
  registerDevice(userId: string, registration: Registration): Promise<Written>;
  /** Keeps a new code for a device (CodeSend), replacing any it had. */
  sendCode(userId: string, send: CodeSend): Promise<Written>;
  /** Counts a wrong code against the device's, only if `attempts` is still what was read. */
  countAttempt(userId: string, installationId: string, attempts: number): Promise<Written>;
  /** Activates a device whose code was entered rightly (Verification). */
  verifyDevice(userId: string, verification: Verification): Promise<Written>;
  /** An ACTIVE device's details and when it was last seen, while it is still bound to `cognitoDeviceKey`. */
  touchDevice(userId: string, installationId: string, change: { cognitoDeviceKey: string; at: string; details: DeviceDetails }): Promise<Written>;
  /** Removes a device (Removal). */
  removeDevice(userId: string, removal: Removal): Promise<Written>;
  /**
   * Claims a person (access pattern 9): the PROFILE#<key> item put, if there is none, and one more
   * of the plan's people taken, on condition that fewer than `maxProfiles` are; both or neither.
   */
  claimProfile(userId: string, claim: { key: string; at: string; installationId: string | null; maxProfiles: number }): Promise<ClaimOutcome>;
  /** The account's profile salt: `salt` kept the first time, the one kept after. Null for an account with no ACCOUNT item. */
  profileSalt(userId: string, salt: string): Promise<string | null>;
}

/** What the table is sent through: the document client, or a test's stand-in. */
export interface Sender {
  send(command: GetCommand | PutCommand | QueryCommand | TransactWriteCommand | UpdateCommand): Promise<unknown>;
}

export const userKey = (userId: string) => `USER#${userId}`;
export const accountKey = (userId: string) => ({ PK: userKey(userId), SK: "ACCOUNT" });
export const planKey = (plan: PlanId) => ({ PK: `PLAN#${plan}`, SK: "ENTITLEMENTS" });
/** A computer's trial claim: keyed by the backend's own HMAC of the app's machine key (computers.ts), never the machine's id. */
export const trialComputerKey = (computer: string) => ({ PK: `TRIALCOMPUTER#${computer}`, SK: "CLAIM" });
export const deviceKey = (userId: string, installationId: string) => ({ PK: userKey(userId), SK: `DEVICE#${installationId}` });
export const codeKey = (userId: string, installationId: string) => ({ PK: userKey(userId), SK: `VERIFY#${installationId}` });
export const profileKey = (userId: string, key: string) => ({ PK: userKey(userId), SK: `PROFILE#${key}` });

/** The condition that the account's version is still `version` (an account never changed has none), and the names and values it uses. */
function versionIs(version: number) {
  return version === 0
    ? { condition: "attribute_not_exists(#version)", names: { "#version": "version" }, values: {} }
    : { condition: "#version = :version", names: { "#version": "version" }, values: { ":version": version } };
}

/** An item's attributes with its keys, as the document client takes it. */
const codeItem = (userId: string, code: CodeItem) => ({ ...codeKey(userId, code.installationId), ...code });

/** Files `item`, of sort key `sk`, into its place in `record`; items of other kinds (TERMS#, SIGNAL#) are left out. */
export function sortInto(record: AccountRecord, sk: string, item: Record<string, unknown>): void {
  if (sk === "ACCOUNT") record.account = item as AccountItem;
  else if (sk === "TRIAL") record.trial = item as unknown as TrialItem;
  else if (sk === "SUBSCRIPTION") record.subscription = item as unknown as SubscriptionItem;
  else if (sk === "ENTITLEMENTS") record.entitlements = item;
  // The installation, code and claim are their sort keys': what an item says of itself can't name another.
  else if (sk.startsWith("DEVICE#")) record.devices.push({ ...item, installationId: sk.slice("DEVICE#".length) } as DeviceItem);
  else if (sk.startsWith("VERIFY#")) record.codes.push({ ...item, installationId: sk.slice("VERIFY#".length) } as CodeItem);
  else if (sk.startsWith("PROFILE#")) record.profiles.push({ ...item, key: sk.slice("PROFILE#".length) } as ProfileClaimItem);
}

/** `SET #a = :a, ...` for `fields`, with the names and values it uses: every name aliased, as DynamoDB reserves many (status, label). */
function setting(fields: Record<string, unknown>) {
  const names = Object.keys(fields).filter((name) => fields[name] !== undefined);
  return {
    expression: names.map((name) => `#${name} = :${name}`).join(", "),
    names: Object.fromEntries(names.map((name) => [`#${name}`, name])),
    values: Object.fromEntries(names.map((name) => [`:${name}`, fields[name]])),
  };
}

/** A conditional write's outcome: made, or "conflict" where a condition failed or another transaction was on the same items. */
async function written(write: Promise<unknown>): Promise<Written> {
  try {
    await write;
    return "written";
  } catch (err) {
    if ((err as { name?: string }).name === "ConditionalCheckFailedException") return "conflict";
    if (err instanceof TransactionCanceledException && err.CancellationReasons?.some((reason) => reason.Code === "ConditionalCheckFailed" || reason.Code === "TransactionConflict")) return "conflict";
    throw err;
  }
}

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
      const record: AccountRecord = { account: null, trial: null, subscription: null, entitlements: null, devices: [], codes: [], profiles: [] };
      let start: Record<string, unknown> | undefined;
      do {
        const page = (await client.send(
          new QueryCommand({ TableName: tableName, KeyConditionExpression: "PK = :pk", ExpressionAttributeValues: { ":pk": userKey(userId) }, ConsistentRead: true, ...(start ? { ExclusiveStartKey: start } : {}) }),
        )) as { Items?: Record<string, unknown>[]; LastEvaluatedKey?: Record<string, unknown> };
        for (const item of page.Items ?? []) sortInto(record, String(item.SK), item);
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
    async registerDevice(userId, { version, device, was, maxDevices, code, recentCodes }) {
      const pinned = versionIs(version);
      const { installationId, ...attributes } = device;
      return written(
        client.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Put: {
                  TableName: tableName,
                  // In GSI1 by its installation: which account an installation is on (access pattern 5).
                  Item: { ...deviceKey(userId, installationId), GSI1PK: `INSTALLATION#${installationId}`, GSI1SK: userKey(userId), installationId, ...attributes },
                  ...(was === null
                    ? { ConditionExpression: "attribute_not_exists(PK)" }
                    : { ConditionExpression: "#status = :removed", ExpressionAttributeNames: { "#status": "status" }, ExpressionAttributeValues: { ":removed": "REMOVED" } }),
                },
              },
              { Put: { TableName: tableName, Item: codeItem(userId, code) } },
              {
                Update: {
                  TableName: tableName,
                  Key: accountKey(userId),
                  UpdateExpression: "SET activeDevices = if_not_exists(activeDevices, :zero) + :one, recentCodes = :codes, #version = :next",
                  // The plan's limit is the transaction's own condition: two installations registering at once can't both pass it.
                  ConditionExpression: `attribute_exists(PK) AND ${pinned.condition} AND (attribute_not_exists(activeDevices) OR activeDevices < :max)`,
                  ExpressionAttributeNames: pinned.names,
                  ExpressionAttributeValues: { ...pinned.values, ":zero": 0, ":one": 1, ":codes": recentCodes, ":next": version + 1, ":max": maxDevices },
                },
              },
            ],
          }),
        ),
      );
    },
    async sendCode(userId, { version, status, code, recentCodes }) {
      const pinned = versionIs(version);
      return written(
        client.send(
          new TransactWriteCommand({
            TransactItems: [
              { ConditionCheck: { TableName: tableName, Key: deviceKey(userId, code.installationId), ConditionExpression: "#status = :status", ExpressionAttributeNames: { "#status": "status" }, ExpressionAttributeValues: { ":status": status } } },
              { Put: { TableName: tableName, Item: codeItem(userId, code) } },
              {
                Update: {
                  TableName: tableName,
                  Key: accountKey(userId),
                  UpdateExpression: "SET recentCodes = :codes, #version = :next",
                  ConditionExpression: `attribute_exists(PK) AND ${pinned.condition}`,
                  ExpressionAttributeNames: pinned.names,
                  ExpressionAttributeValues: { ...pinned.values, ":codes": recentCodes, ":next": version + 1 },
                },
              },
            ],
          }),
        ),
      );
    },
    async countAttempt(userId, installationId, attempts) {
      return written(
        client.send(
          new UpdateCommand({
            TableName: tableName,
            Key: codeKey(userId, installationId),
            UpdateExpression: "SET attempts = :next",
            ConditionExpression: "attempts = :seen",
            ExpressionAttributeValues: { ":next": attempts + 1, ":seen": attempts },
          }),
        ),
      );
    },
    async verifyDevice(userId, { installationId, from, cognitoDeviceKey, codeHash, attempts, at, details }) {
      const set = setting({ status: "ACTIVE", cognitoDeviceKey, verifiedAt: at, lastSeenAt: at, ...details });
      const condition =
        from.status === "PENDING" ? "#status = :pending" : from.cognitoDeviceKey === null ? "#status = :active AND attribute_not_exists(#cognitoDeviceKey)" : "#status = :active AND #cognitoDeviceKey = :previous";
      return written(
        client.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Update: {
                  TableName: tableName,
                  Key: deviceKey(userId, installationId),
                  UpdateExpression: `SET ${set.expression}`,
                  ConditionExpression: condition,
                  ExpressionAttributeNames: set.names,
                  // Only the values the condition names: DynamoDB refuses one it doesn't use.
                  ExpressionAttributeValues: {
                    ...set.values,
                    ...(from.status === "PENDING" ? { ":pending": "PENDING" } : { ":active": "ACTIVE", ...(from.cognitoDeviceKey ? { ":previous": from.cognitoDeviceKey } : {}) }),
                  },
                },
              },
              // The code entered is the one read, with no wrong attempt counted since.
              { Delete: { TableName: tableName, Key: codeKey(userId, installationId), ConditionExpression: "codeHash = :hash AND attempts = :seen", ExpressionAttributeValues: { ":hash": codeHash, ":seen": attempts } } },
            ],
          }),
        ),
      );
    },
    async touchDevice(userId, installationId, { cognitoDeviceKey, at, details }) {
      const set = setting({ lastSeenAt: at, ...details });
      return written(
        client.send(
          new UpdateCommand({
            TableName: tableName,
            Key: deviceKey(userId, installationId),
            UpdateExpression: `SET ${set.expression}`,
            ConditionExpression: "#status = :active AND #cognitoDeviceKey = :key",
            ExpressionAttributeNames: { ...set.names, "#status": "status", "#cognitoDeviceKey": "cognitoDeviceKey" },
            ExpressionAttributeValues: { ...set.values, ":active": "ACTIVE", ":key": cognitoDeviceKey },
          }),
        ),
      );
    },
    async removeDevice(userId, { version, installationId, from, at, recentSwaps }) {
      const pinned = versionIs(version);
      return written(
        client.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Update: {
                  TableName: tableName,
                  Key: deviceKey(userId, installationId),
                  UpdateExpression: "SET #status = :removed, removedAt = :at",
                  ConditionExpression: "#status = :from",
                  ExpressionAttributeNames: { "#status": "status" },
                  ExpressionAttributeValues: { ":removed": "REMOVED", ":at": at, ":from": from },
                },
              },
              {
                Update: {
                  TableName: tableName,
                  Key: accountKey(userId),
                  UpdateExpression: "SET activeDevices = activeDevices - :one, recentSwaps = :swaps, #version = :next",
                  // The swaps left were counted from `recentSwaps` as of this version: none since.
                  ConditionExpression: `attribute_exists(PK) AND ${pinned.condition} AND activeDevices >= :one`,
                  ExpressionAttributeNames: pinned.names,
                  ExpressionAttributeValues: { ...pinned.values, ":one": 1, ":swaps": recentSwaps, ":next": version + 1 },
                },
              },
              { Delete: { TableName: tableName, Key: codeKey(userId, installationId) } },
            ],
          }),
        ),
      );
    },
    async claimProfile(userId, { key, at, installationId, maxProfiles }) {
      try {
        await client.send(
          new TransactWriteCommand({
            TransactItems: [
              { Put: { TableName: tableName, Item: { ...profileKey(userId, key), claimedAt: at, ...(installationId ? { installationId } : {}) }, ConditionExpression: "attribute_not_exists(PK)" } },
              {
                Update: {
                  TableName: tableName,
                  Key: accountKey(userId),
                  UpdateExpression: "SET activeProfiles = if_not_exists(activeProfiles, :zero) + :one",
                  ConditionExpression: "attribute_exists(PK) AND (attribute_not_exists(activeProfiles) OR activeProfiles < :max)",
                  ExpressionAttributeValues: { ":zero": 0, ":one": 1, ":max": maxProfiles },
                },
              },
            ],
          }),
        );
        return "claimed";
      } catch (err) {
        if (conditionFailed(err, 0)) return "exists";
        if (conditionFailed(err, 1)) return "limit";
        // Two claims at once: the caller asks again, and the other's claim answers.
        if (err instanceof TransactionCanceledException && err.CancellationReasons?.some((reason) => reason.Code === "TransactionConflict")) return "exists";
        throw err;
      }
    },
    async profileSalt(userId, salt) {
      try {
        const { Attributes } = (await client.send(
          new UpdateCommand({
            TableName: tableName,
            Key: accountKey(userId),
            UpdateExpression: "SET profileSalt = if_not_exists(profileSalt, :salt)",
            ConditionExpression: "attribute_exists(PK)",
            ExpressionAttributeValues: { ":salt": salt },
            ReturnValues: "UPDATED_NEW",
          }),
        )) as { Attributes?: { profileSalt?: string } };
        return Attributes?.profileSalt ?? salt;
      } catch (err) {
        if ((err as { name?: string }).name === "ConditionalCheckFailedException") return null;
        throw err;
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
