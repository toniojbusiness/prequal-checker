import { DynamoDBClient, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { randomUUID } from "node:crypto";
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
  /** The payment provider's customer for the account (Stripe's cus_...), made at its first checkout; GSI1 finds the account by it. */
  providerCustomerId?: string;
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

/**
 * The account's LEASE item: its one session at a time (docs/aws-architecture.md, access pattern 8),
 * held by one installation until `leaseUntil`, renewed while the app runs. Held past then by none.
 */
export interface LeaseItem {
  installationId: string;
  /** The holding's id: the same while one installation keeps it, a new one when another takes it. */
  sessionId: string;
  /** When this installation took it, ISO 8601. */
  acquiredAt: string;
  /** When it was last renewed: when the computer was last seen. */
  renewedAt: string;
  /** When it runs out unless renewed, ISO 8601 (the API's format, so its times compare as text). */
  leaseUntil: string;
  /** The table's time to live, in seconds since 1970: a day after `leaseUntil`. */
  expiresAt: number;
  /** The installation it was taken over from with an emailed code, and when: that one is told so at its next request. */
  takenOverFrom?: string;
  takenOverAt?: string;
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

/**
 * The account's TESTER item: the owner's grant of free Pro-level access (roles.ts), until `endsAt`
 * (none: until cancelled) or `cancelledAt`. In GSI1 under TESTERS, which lists them for the owner.
 */
export interface TesterItem {
  /** The owner's user id. */
  grantedBy: string;
  grantedAt: string;
  endsAt?: string;
  cancelledAt?: string;
  /** The owner's user id. */
  cancelledBy?: string;
}

/** What the record of an administrative action says was done (an AUDIT item). */
export const AUDIT_ACTIONS = ["tester.invite", "tester.grant", "tester.cancel", "owner.add", "owner.remove"] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/**
 * An AUDIT item: who did what to which account, and when, kept as the record of every change to
 * an account's role, whether the owner's from the app or an operator's with the admin script.
 */
export interface AuditEntry {
  /** The server's time, ISO 8601. */
  at: string;
  /** Who: the owner's user id, or the operator's AWS identity (its ARN), for the admin script's. */
  actor: string;
  action: AuditAction;
  /** The account acted on: its user id. */
  target: string;
  /** A tester's end, as granted ("none": until cancelled). */
  endsAt?: string;
  /** Whether Cognito emailed an invite with a temporary password. */
  invited?: boolean;
}

/** Everything about an account the request is authorized with, from one query on its partition. */
export interface AccountRecord {
  account: AccountItem | null;
  trial: TrialItem | null;
  subscription: SubscriptionItem | null;
  /** The owner's grant of tester access, running or ended; null for an account never made a tester. */
  tester: TesterItem | null;
  /** The account's ENTITLEMENTS item: its overrides of the plan's limits, if support granted any. */
  entitlements: Record<string, unknown> | null;
  /** Its DEVICE# items, removed ones too. */
  devices: DeviceItem[];
  /** Its VERIFY# items: the codes emailed for new devices and not yet entered. */
  codes: CodeItem[];
  /** Its PROFILE# claims. */
  profiles: ProfileClaimItem[];
  /** Its LEASE: the session, whoever holds it, or held it last. */
  lease: LeaseItem | null;
  /** Its TAKEOVER# items: the codes emailed to move the session to an installation, not yet entered. */
  takeovers: CodeItem[];
}

/** The record of an account that has no items. */
export const EMPTY_RECORD: Readonly<AccountRecord> = { account: null, trial: null, subscription: null, tester: null, entitlements: null, devices: [], codes: [], profiles: [], lease: null, takeovers: [] };

/** A new record to sort an account's items into. */
export const emptyRecord = (): AccountRecord => ({ account: null, trial: null, subscription: null, tester: null, entitlements: null, devices: [], codes: [], profiles: [], lease: null, takeovers: [] });

/** What an emailed code is for: a new device (VERIFY#), or moving the session to an installation (TAKEOVER#). */
export type CodeKind = "device" | "takeover";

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
  /** The plan's devices; null for no limit (the owner's). */
  maxDevices: number | null;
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

/**
 * A code that couldn't be emailed (a device's or a takeover's), taken back: its item deleted, if it is still the one written,
 * and the account's `recentCodes` set back to what they were before it, if nothing changed the
 * account since its write (`version`, the version that write left). A code never sent counts
 * against no limit, and leaves no code for the device to wait on.
 */
export interface CodeWithdrawal {
  version: number;
  installationId: string;
  codeHash: string;
  recentCodes: string[];
  /** A device's code (VERIFY#), by default, or a session takeover's (TAKEOVER#). */
  kind?: CodeKind;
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

/** A code emailed to move the session to an installation (TAKEOVER#), kept as the account's code sends allow at its `version`. */
export interface TakeoverCodeSend {
  version: number;
  code: CodeItem;
  recentCodes: string[];
}

/**
 * The session moved to the installation whose takeover code was entered rightly: the LEASE put, on
 * condition that it is still the holding read (`fromSessionId`), or none, or run out; and the code
 * taken, as read. Both or neither.
 */
export interface Takeover {
  lease: LeaseItem;
  fromSessionId: string | null;
  /** The server's time, ISO 8601: a lease run out by then may be taken whoever held it. */
  now: string;
  codeHash: string;
  attempts: number;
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

/** A tester as the owner's list has it: the grant, and whose account it is. */
export type TesterGrant = TesterItem & { userId: string };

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
  /** Takes back a code that couldn't be emailed (CodeWithdrawal). */
  withdrawCode(userId: string, withdrawal: CodeWithdrawal): Promise<Written>;
  /** Counts a wrong code against the installation's code of `kind` (a device's, by default), only if `attempts` is still what was read. */
  countAttempt(userId: string, installationId: string, attempts: number, kind?: CodeKind): Promise<Written>;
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
  claimProfile(userId: string, claim: { key: string; at: string; installationId: string | null; maxProfiles: number | null }): Promise<ClaimOutcome>;
  /** The account's profile salt: `salt` kept the first time, the one kept after. Null for an account with no ACCOUNT item. */
  profileSalt(userId: string, salt: string): Promise<string | null>;
  /**
   * Makes the account a tester (roles.ts), from `grant.grantedAt` until `grant.endsAt` (none: until
   * cancelled), replacing any grant it had (a new end, or one cancelled given again), and records
   * the action: both or neither.
   */
  grantTester(userId: string, grant: TesterItem, audit: AuditEntry): Promise<void>;
  /** Cancels the account's tester grant at `at`, and records it: "conflict" where there is none, or it is cancelled already. */
  cancelTester(userId: string, cancel: { at: string; by: string }, audit: AuditEntry): Promise<Written>;
  /** Every tester the owner made, running or ended, from GSI1 (TESTERS): eventually consistent, as an index is. */
  testers(): Promise<TesterGrant[]>;
  /**
   * Takes or renews the session for `lease.installationId` (access pattern 8): the LEASE put on
   * condition that there is none, it is that installation's, or it ran out by `now`.
   */
  putLease(userId: string, lease: LeaseItem, now: string): Promise<Written>;
  /** Keeps a takeover code for an installation (TakeoverCodeSend), replacing any it had. */
  sendTakeoverCode(userId: string, send: TakeoverCodeSend): Promise<Written>;
  /** Moves the session to the installation whose takeover code was entered (Takeover). */
  takeOver(userId: string, takeover: Takeover): Promise<Written>;
  /** Gives the session up, if `installationId` holds it: "conflict" when it doesn't. */
  releaseLease(userId: string, installationId: string): Promise<Written>;
}

/** What the table is sent through: the document client, or a test's stand-in. */
export interface Sender {
  send(command: DeleteCommand | GetCommand | PutCommand | QueryCommand | TransactWriteCommand | UpdateCommand): Promise<unknown>;
}

export const userKey = (userId: string) => `USER#${userId}`;
export const accountKey = (userId: string) => ({ PK: userKey(userId), SK: "ACCOUNT" });
export const planKey = (plan: PlanId) => ({ PK: `PLAN#${plan}`, SK: "ENTITLEMENTS" });
/** A computer's trial claim: keyed by the backend's own HMAC of the app's machine key (computers.ts), never the machine's id. */
export const trialComputerKey = (computer: string) => ({ PK: `TRIALCOMPUTER#${computer}`, SK: "CLAIM" });
export const deviceKey = (userId: string, installationId: string) => ({ PK: userKey(userId), SK: `DEVICE#${installationId}` });
export const codeKey = (userId: string, installationId: string) => ({ PK: userKey(userId), SK: `VERIFY#${installationId}` });
export const profileKey = (userId: string, key: string) => ({ PK: userKey(userId), SK: `PROFILE#${key}` });
export const leaseKey = (userId: string) => ({ PK: userKey(userId), SK: "LEASE" });
export const takeoverKey = (userId: string, installationId: string) => ({ PK: userKey(userId), SK: `TAKEOVER#${installationId}` });
/** The key of an installation's code of `kind`. */
const codeKeyOf = (kind: CodeKind) => (kind === "takeover" ? takeoverKey : codeKey);
export const testerKey = (userId: string) => ({ PK: userKey(userId), SK: "TESTER" });
/** Every tester, in GSI1: the owner's list. */
export const TESTERS_INDEX = "TESTERS";
/** The records of administrative actions: one partition, sorted by time (the id after it keeps two at one second apart). */
export const auditKey = (entry: Pick<AuditEntry, "at">, id: string) => ({ PK: "AUDIT", SK: `${entry.at}#${id}` });

/** The condition that the account's version is still `version` (an account never changed has none), and the names and values it uses. */
function versionIs(version: number) {
  return version === 0
    ? { condition: "attribute_not_exists(#version)", names: { "#version": "version" }, values: {} }
    : { condition: "#version = :version", names: { "#version": "version" }, values: { ":version": version } };
}

/** An item's attributes with its keys, as the document client takes it. */
const codeItem = (userId: string, code: CodeItem, kind: CodeKind = "device") => ({ ...codeKeyOf(kind)(userId, code.installationId), ...code });

/** Files `item`, of sort key `sk`, into its place in `record`; items of other kinds (TERMS#, SIGNAL#) are left out. */
export function sortInto(record: AccountRecord, sk: string, item: Record<string, unknown>): void {
  if (sk === "ACCOUNT") record.account = item as AccountItem;
  else if (sk === "TRIAL") record.trial = item as unknown as TrialItem;
  else if (sk === "SUBSCRIPTION") record.subscription = item as unknown as SubscriptionItem;
  else if (sk === "TESTER") record.tester = item as unknown as TesterItem;
  else if (sk === "ENTITLEMENTS") record.entitlements = item;
  // The installation, code and claim are their sort keys': what an item says of itself can't name another.
  else if (sk.startsWith("DEVICE#")) record.devices.push({ ...item, installationId: sk.slice("DEVICE#".length) } as DeviceItem);
  else if (sk.startsWith("VERIFY#")) record.codes.push({ ...item, installationId: sk.slice("VERIFY#".length) } as CodeItem);
  else if (sk.startsWith("PROFILE#")) record.profiles.push({ ...item, key: sk.slice("PROFILE#".length) } as ProfileClaimItem);
  else if (sk === "LEASE") record.lease = item as unknown as LeaseItem;
  else if (sk.startsWith("TAKEOVER#")) record.takeovers.push({ ...item, installationId: sk.slice("TAKEOVER#".length) } as CodeItem);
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
      const record = emptyRecord();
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
                  // With none (the owner's), the devices are still counted, should the account have one later.
                  ConditionExpression: `attribute_exists(PK) AND ${pinned.condition}${maxDevices === null ? "" : " AND (attribute_not_exists(activeDevices) OR activeDevices < :max)"}`,
                  ExpressionAttributeNames: pinned.names,
                  ExpressionAttributeValues: { ...pinned.values, ":zero": 0, ":one": 1, ":codes": recentCodes, ":next": version + 1, ...(maxDevices === null ? {} : { ":max": maxDevices }) },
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
    async withdrawCode(userId, { version, installationId, codeHash, recentCodes, kind = "device" }) {
      const pinned = versionIs(version);
      return written(
        client.send(
          new TransactWriteCommand({
            TransactItems: [
              { Delete: { TableName: tableName, Key: codeKeyOf(kind)(userId, installationId), ConditionExpression: "codeHash = :hash", ExpressionAttributeValues: { ":hash": codeHash } } },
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
    async countAttempt(userId, installationId, attempts, kind = "device") {
      return written(
        client.send(
          new UpdateCommand({
            TableName: tableName,
            Key: codeKeyOf(kind)(userId, installationId),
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
                  ConditionExpression: `attribute_exists(PK)${maxProfiles === null ? "" : " AND (attribute_not_exists(activeProfiles) OR activeProfiles < :max)"}`,
                  ExpressionAttributeValues: { ":zero": 0, ":one": 1, ...(maxProfiles === null ? {} : { ":max": maxProfiles }) },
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
    async grantTester(userId, grant, audit) {
      await client.send(
        new TransactWriteCommand({
          TransactItems: [
            // In GSI1 under TESTERS: the owner's list (access pattern 12).
            { Put: { TableName: tableName, Item: { ...testerKey(userId), GSI1PK: TESTERS_INDEX, GSI1SK: userKey(userId), ...grant } } },
            auditPut(audit),
          ],
        }),
      );
    },
    async cancelTester(userId, { at, by }, audit) {
      return written(
        client.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Update: {
                  TableName: tableName,
                  Key: testerKey(userId),
                  UpdateExpression: "SET cancelledAt = :at, cancelledBy = :by",
                  ConditionExpression: "attribute_exists(PK) AND attribute_not_exists(cancelledAt)",
                  ExpressionAttributeValues: { ":at": at, ":by": by },
                },
              },
              auditPut(audit),
            ],
          }),
        ),
      );
    },
    async testers() {
      const found: TesterGrant[] = [];
      let start: Record<string, unknown> | undefined;
      do {
        const page = (await client.send(
          new QueryCommand({ TableName: tableName, IndexName: "GSI1", KeyConditionExpression: "GSI1PK = :testers", ExpressionAttributeValues: { ":testers": TESTERS_INDEX }, ...(start ? { ExclusiveStartKey: start } : {}) }),
        )) as { Items?: Record<string, unknown>[]; LastEvaluatedKey?: Record<string, unknown> };
        for (const item of page.Items ?? []) {
          const { PK, SK, GSI1PK, GSI1SK, ...grant } = item;
          // The account is its key's: what an item says of itself can't name another.
          if (typeof PK === "string" && PK.startsWith("USER#") && SK === "TESTER") found.push({ ...(grant as unknown as TesterItem), userId: PK.slice("USER#".length) });
        }
        start = page.LastEvaluatedKey;
      } while (start);
      return found;
    },
    async putLease(userId, lease, now) {
      // Every process of one installation renews the same lease: each passes this condition, so
      // none conflicts with another. Another installation's passes only once the lease ran out.
      return written(
        client.send(
          new PutCommand({
            TableName: tableName,
            Item: { ...leaseKey(userId), ...lease },
            ConditionExpression: "attribute_not_exists(PK) OR installationId = :installation OR leaseUntil <= :now",
            ExpressionAttributeValues: { ":installation": lease.installationId, ":now": now },
          }),
        ),
      );
    },
    async sendTakeoverCode(userId, { version, code, recentCodes }) {
      const pinned = versionIs(version);
      return written(
        client.send(
          new TransactWriteCommand({
            TransactItems: [
              { Put: { TableName: tableName, Item: codeItem(userId, code, "takeover") } },
              {
                Update: {
                  TableName: tableName,
                  Key: accountKey(userId),
                  // The account's code sends, device and takeover codes alike, at its version.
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
    async takeOver(userId, { lease, fromSessionId, now, codeHash, attempts }) {
      return written(
        client.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Put: {
                  TableName: tableName,
                  Item: { ...leaseKey(userId), ...lease },
                  // The holding the code was asked against (its renewals keep its sessionId), or none left by now.
                  ConditionExpression: `attribute_not_exists(PK) OR leaseUntil <= :now${fromSessionId ? " OR sessionId = :from" : ""}`,
                  ExpressionAttributeValues: { ":now": now, ...(fromSessionId ? { ":from": fromSessionId } : {}) },
                },
              },
              { Delete: { TableName: tableName, Key: takeoverKey(userId, lease.installationId), ConditionExpression: "codeHash = :hash AND attempts = :seen", ExpressionAttributeValues: { ":hash": codeHash, ":seen": attempts } } },
            ],
          }),
        ),
      );
    },
    async releaseLease(userId, installationId) {
      return written(
        client.send(new DeleteCommand({ TableName: tableName, Key: leaseKey(userId), ConditionExpression: "installationId = :installation", ExpressionAttributeValues: { ":installation": installationId } })),
      );
    },
  };

  /** The Put of `audit`'s AUDIT item, made once: its key's id keeps it apart from any other. */
  function auditPut(audit: AuditEntry) {
    return { Put: { TableName: tableName, Item: { ...auditKey(audit, randomUUID()), ...audit }, ConditionExpression: "attribute_not_exists(PK)" } };
  }
}

let fromEnvironment: Accounts | undefined;

/** The accounts in the table the infrastructure names (TABLE_NAME), made at the first request. */
export function accountsFromEnvironment(env: NodeJS.ProcessEnv = process.env): Accounts {
  if (fromEnvironment) return fromEnvironment;
  if (!env.TABLE_NAME) throw new Error("TABLE_NAME isn't set: the infrastructure gives it to each function that reads the table");
  fromEnvironment = tableAccounts(env.TABLE_NAME);
  return fromEnvironment;
}
