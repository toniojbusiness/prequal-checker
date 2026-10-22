import { DynamoDBClient, TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { randomUUID } from "node:crypto";
import type { LimitSettings } from "./limits.ts";
import { OWNER_LIMITS, PLAN_DEFAULTS, type PlanId } from "./plans.ts";

/** An account's ACCOUNT item (docs/aws-architecture.md, "DynamoDB design"), as far as the backend reads it. */
export interface AccountItem {
  createdAt?: string;
  termsVersion?: string;
  termsAcceptedAt?: string;
  /** Set by an administrator (the admin script): the account may do nothing until it is cleared. */
  disabledAt?: string;
  /**
   * When the account's password was last reset (postConfirmation.ts): every sign-in from before then
   * is over, its access tokens refused (signedOutRefusal) as Cognito's own sign-out revoked its
   * refresh tokens.
   */
  signedOutAt?: string;
  /**
   * When its owner deleted the account (DELETE /account, accountData.ts): all that is left of it is
   * this item, with `expiresAt` a day on, so every route refuses its access tokens that are still
   * valid to API Gateway's authorizer (signedOutRefusal) until the table's time to live tidies it.
   */
  deletedAt?: string;
  /** On a deleted account's mark, until its deletion has seen to them: the installations it had, whose problem reports go with it. */
  installations?: Set<string> | string[];
  disabledReason?: string;
  /** The devices that hold one of the plan's: ACTIVE ones (and PENDING ones left from before codes were dropped). */
  activeDevices?: number;
  /** The people (PROFILE# claims) the account has. */
  activeProfiles?: number;
  /** When each device removal of the last 30 days was made, ISO 8601: the swaps used. */
  recentSwaps?: string[];
  /** When each person swap of the last 30 days was made (POST /profiles/claim `swap`), ISO 8601. */
  recentPersonSwaps?: string[];
  /** When each correction of a person of the last 30 days was made (POST /profiles/claim, a name changed with the same `anchor`), ISO 8601. */
  recentCorrections?: string[];
  /** When each site request of the last day was made (POST /site-requests), ISO 8601: the day's used. */
  recentSiteRequests?: string[];
  /** The random salt the app derives its profile fingerprints with (POST /profiles/claim), base64url. */
  profileSalt?: string;
  /** The payment provider's customer for the account (Stripe's cus_...), made at its first checkout; GSI1 finds the account by it. */
  providerCustomerId?: string;
  /** The account's own referral code (referrals.ts), made at its first GET /me with the terms accepted; its REFERRALCODE# item names the account. */
  referralCode?: string;
  /**
   * The TRIALCOMPUTER# keys (computers.ts) of every computer the account asked GET /me from, the
   * backend's HMAC of each machine key, never the machine's id: a referral between two accounts
   * that share one is refused (referrals.ts).
   */
  computers?: Set<string> | string[];
  /** Raised by every change that decides on what the item said: a write conditioned on it fails if another came between. */
  version?: number;
}

/**
 * A device's status. PENDING is left from before codes were dropped (a new device then waited on
 * one): none is made now, and one left becomes ACTIVE at its next registration, as it holds one of
 * the plan's devices already.
 */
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
  /** The Cognito device (the access token's device_key) of the sign-in that last registered it: the only one that may use it. */
  cognitoDeviceKey?: string;
  /**
   * The TRIALCOMPUTER# key (computers.ts) of the computer it last registered from: the backend's
   * HMAC of the app's machine key, never the machine's id. None on a device from before they were
   * kept, until it registers again, and where the app sent no machine key.
   */
  computer?: string;
  /** For one removed as another installation on the same computer registered (Registration's `replacing`, or a Retirement), that installation. */
  replacedBy?: string;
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
  /** The installation it was taken over from, and when: that one is told so at its next request. */
  takenOverFrom?: string;
  takenOverAt?: string;
}

/** A PROFILE#<key> item: a person the account claimed against its plan's (POST /profiles/claim). */
export interface ProfileClaimItem {
  /** The backend's HMAC of the app's fingerprint of the person (profiles.ts). */
  key: string;
  claimedAt: string;
  installationId?: string;
  /** Claimed by a fingerprint of the profile's name and address without its SSN or date of birth, or one of them: moved once it has more (moveProfile). */
  partial?: true;
  /** For a partial claim, which of the date of birth and SSN its fingerprint holds (profiles.ts PARTS). */
  parts?: string[];
  /** The app's code of the profile that claimed it last (POST /runs's `profile`): none on a claim from before they were kept. */
  profile?: string;
  /** The person's id, kept by every move of the claim (profiles.ts personOf): none on a claim from before, whose person is its key. */
  person?: string;
  /** The backend's HMAC of the app's fingerprint of the person's date of birth and SSN, for a whole identity's claim: the same person with a corrected name has the same. */
  anchor?: string;
  /**
   * The backend's HMACs of the app's fingerprints of the name with the date of birth, and of the
   * name with the SSN, for a whole identity's claim: the same person with a corrected SSN, or date
   * of birth, has one of them (docs/profile-limits.md). None on a claim from before they were kept.
   */
  anchors?: string[];
  /**
   * Claimed by a save of the profile's details (docs/profile-limits.md), and not run since: the
   * profile's removal gives it back (POST /profiles/release). Its person's first run, or a claim
   * for one, clears it.
   */
  draft?: true;
}

/**
 * The account's one trial, started by the server at its first GET /me with the current terms
 * accepted: its sign-ups (TRIAL_SIGNUPS, plans.ts), taken one a site and profile as each starts
 * (POST /trial/signups). A TRIAL from the 24-hour trial (`endsAt`, no `signups`) is a trial of
 * TRIAL_SIGNUPS, none used: its end is never read.
 */
export interface TrialItem {
  plan: string;
  /** The server's time it started, ISO 8601. */
  startedAt: string;
  /** How many sign-ups it has: TRIAL_SIGNUPS when it started. */
  signups?: number;
  /** How many it has taken. */
  signupsUsed?: number;
  /** When the last of them was taken (ISO 8601): the account is let in TRIAL_FINISH_MINUTES more. */
  usedUpAt?: string;
  /** The code of the one profile it is for (the app's, runs.ts), set by its first sign-up. */
  profile?: string;
  /** The 24-hour trial's end, on a TRIAL from before: never read. */
  endsAt?: string;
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
  /** How often its price bills ("month", "year": payments.ts's INTERVALS); none on an item written before yearly Pro, all monthly, and on Run's. */
  interval?: string;
  currentPeriodEnd?: string;
  cancelAtPeriodEnd?: boolean;
  /** When the first payment failed, for PAST_DUE: its grace runs from it. */
  pastDueSince?: string;
  provider?: string;
  providerSubscriptionId?: string;
  lastEventAt?: string;
  /** For a CANCELLED subscription, the plan that follows it once it ends: OneProfile Run, where the account moved to it (payments.ts, subscriptionItemFor). */
  followedBy?: string;
  /** For an ACTIVE one, the discount on its renewals from the next (payments.ts, ProviderDiscount), null for none; absent on an item written before discounts were, which GET /me fills in (billing.ts, withDiscount). */
  discount?: { percentOff: number | null; amountOffCents: number | null; until: string | null } | null;
  /** For an ACTIVE one with a discount, what its next renewal (at `currentPeriodEnd`) charges, in US cents, as Stripe previewed it; none where it couldn't be read. */
  nextChargeCents?: number;
}

/**
 * The account's USAGE item: how many of OneProfile Run's runs charged in a calendar month (UTC)
 * went on to start their first site (runs.ts), and what they were charged, for the Account card's
 * count. Stripe holds the payments; this is the backend's own count of the runs it kept them for.
 */
export interface UsageItem {
  /** The month counted, by its end: the first moment of the next month (UTC). */
  periodEnd: string;
  runs: number;
  /** What they were charged, in US cents, after any promo code and credit; none on a month counted before runs could be charged less than Run's price. */
  cents?: number;
  /** When the last of them started. */
  lastRunAt?: string;
}

/**
 * The account's REFERRED item (referrals.ts): the friend's referral code it entered before choosing
 * a plan, whose account (`referrerId`) is credited once this one makes its first payment, unless
 * the two share a computer or a card. PENDING until then, CREDITED or REFUSED after.
 */
export interface ReferredItem {
  referrerId: string;
  code: string;
  referredAt: string;
  state: "PENDING" | "CREDITED" | "REFUSED";
  /** When its first payment was kept: a Pro or Business invoice paid, or a Run run whose first site started. */
  paidAt?: string;
  /** When it was CREDITED or REFUSED, and why it was refused. */
  settledAt?: string;
  reason?: string;
}

/**
 * The account's CREDITS item (referrals.ts): its referral credits, in US cents, never paid out as
 * cash. `balanceCents` is what is left, taken from each Run charge before it is made and put on the
 * Stripe customer's balance for each Pro or Business invoice before it is paid; `earnedCents` and
 * `referrals` count every credit it earned.
 */
export interface CreditsItem {
  balanceCents: number;
  earnedCents?: number;
  referrals?: number;
}

/**
 * A PROMOTION#<promotionCodeId> item (promotions.ts): a promo code the account redeemed for
 * OneProfile Run's runs, as Stripe's promotion code and coupon said then. One that is `once` takes
 * off one run (`usedBy` it, given back where that run's money was); one `repeating` takes off every
 * run until `until`.
 */
export interface PromotionItem {
  promotionCodeId: string;
  code: string;
  percentOff?: number;
  amountOffCents?: number;
  duration: "once" | "repeating";
  months?: number;
  redeemedAt: string;
  until?: string;
  usedBy?: string;
  usedAt?: string;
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

/**
 * The account's BUSINESS item: the owner's invitation to OneProfile Business (business.ts), at the
 * monthly price agreed for the account, which Stripe holds as a price of the account's own. Only
 * an account with one may check out Business, and its Business subscription gives access only
 * while the invitation runs: until the owner ends it (`endsAt`, at once or at the paid period's
 * end). In GSI1 under BUSINESS, which lists them for the owner.
 */
export interface BusinessItem {
  /** The owner's user id. */
  invitedBy: string;
  invitedAt: string;
  /** The monthly price agreed, in US cents. */
  priceCents: number;
  /** Stripe's price of it (price_...), made for this account alone: a new one each time the price changes. */
  priceId: string;
  /** The owner's own note on the account (who it is), never shown to the customer. */
  note?: string;
  /** When the price last changed: from the next billing period. */
  priceChangedAt?: string;
  /** When the owner ended its access, and when that access ends: then, or at the paid period's end. */
  endedAt?: string;
  endsAt?: string;
  /** The owner's user id. */
  endedBy?: string;
}

/** What the record of an administrative action says was done (an AUDIT item). */
export const AUDIT_ACTIONS = ["tester.invite", "tester.grant", "tester.cancel", "owner.add", "owner.remove", "business.invite", "business.price", "business.end", "limits.set"] as const;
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
  /** Whether a temporary password was made for the account (shown once to the owner or the operator, never kept). */
  invited?: boolean;
  /** A Business invitation's monthly price, in US cents, as invited or changed to. */
  priceCents?: number;
  /** When a Business invitation's access was ended: at once, or at the paid period's end. */
  ending?: "now" | "period_end";
  /** The account's limits as the owner set them (limits.ts): a number, "none" for any number, or "plan" for its plan's. */
  maxProfiles?: number | "none" | "plan";
  maxDevices?: number | "none" | "plan";
}

/** The owner's limits for an account (limits.ts), set at `at` by the owner `by`: written to its ENTITLEMENTS item, "plan" removing an override. */
export interface LimitsSet {
  settings: LimitSettings;
  at: string;
  by: string;
}

/** Everything about an account the request is authorized with, from one query on its partition. */
export interface AccountRecord {
  account: AccountItem | null;
  trial: TrialItem | null;
  subscription: SubscriptionItem | null;
  /** The owner's grant of tester access, running or ended; null for an account never made a tester. */
  tester: TesterItem | null;
  /** The owner's invitation to OneProfile Business, running or ended; null for an account never invited. */
  business: BusinessItem | null;
  /** The account's ENTITLEMENTS item: its overrides of the plan's limits, if support granted any. */
  entitlements: Record<string, unknown> | null;
  /** Its DEVICE# items, removed ones too. */
  devices: DeviceItem[];
  /** Its PROFILE# claims. */
  profiles: ProfileClaimItem[];
  /** Its LEASE: the session, whoever holds it, or held it last. */
  lease: LeaseItem | null;
  /** Its USAGE: its OneProfile Run runs of the month. */
  usage: UsageItem | null;
  /** The friend's referral code it entered, and how that stands; null for none. */
  referred: ReferredItem | null;
  /** Its referral credits; null for none ever earned. */
  credits: CreditsItem | null;
  /** The promo codes it redeemed for OneProfile Run. */
  promotions: PromotionItem[];
}

/** The record of an account that has no items. */
export const EMPTY_RECORD: Readonly<AccountRecord> = { account: null, trial: null, subscription: null, tester: null, business: null, entitlements: null, devices: [], profiles: [], lease: null, usage: null, referred: null, credits: null, promotions: [] };

/** A new record to sort an account's items into. */
export const emptyRecord = (): AccountRecord => ({ account: null, trial: null, subscription: null, tester: null, business: null, entitlements: null, devices: [], profiles: [], lease: null, usage: null, referred: null, credits: null, promotions: [] });

/** How a write conditioned on what was read went: made, or not, as something changed since (read again and decide again). */
export type Written = "written" | "conflict";

/**
 * A device registering, as one transaction (access pattern 3): the DEVICE# item put ACTIVE (new, or
 * a removed one coming back), and on the account one more of the plan's devices taken, on condition
 * that fewer than `maxDevices` are, and that its `version` is still the one decided on.
 */
export interface Registration {
  version: number;
  device: DeviceItem;
  /** The device's status before: none (a new installation), or REMOVED (it comes back). */
  was: null | "REMOVED";
  /** The plan's devices; null for no limit (the owner's). */
  maxDevices: number | null;
  /**
   * The account's ACTIVE devices on the same computer (DeviceItem.computer) that this one replaces:
   * each REMOVED in the same transaction (at the device's `registeredAt`), if still ACTIVE, replaced by it. With any, the plan's
   * devices taken stay as they were (fewer, for more than one): the computer was one of them
   * already, so its limit isn't the condition, and none is one of the swaps.
   */
  replacing?: string[];
}

/**
 * A device that holds one of the plan's taken by this sign-in: ACTIVE, bound to `cognitoDeviceKey`,
 * only if its status and Cognito device are still as read (`from`).
 */
export interface Rebinding {
  installationId: string;
  /** The device's status and Cognito device before: ACTIVE, another sign-in's, which this one replaces; or PENDING, left from before codes were dropped. */
  from: { status: "PENDING" | "ACTIVE"; cognitoDeviceKey: string | null };
  cognitoDeviceKey: string;
  at: string;
  details: DeviceDetails;
  /** The computer it registers from (DeviceItem.computer), where the app sent its machine key. */
  computer?: string;
}

/** What a device says of itself each time it registers. */
export interface DeviceDetails {
  platform: string;
  appVersion: string;
  label?: string;
}

/**
 * Devices on the same computer as another the account keeps (devices.ts, duplicatesOf): each
 * REMOVED, if still ACTIVE, replaced by its `keptBy`, and the account's devices taken lowered by as
 * many, on condition that its `version` is still the one decided on. None is one of the swaps.
 */
export interface Retirement {
  version: number;
  devices: Array<{ installationId: string; keptBy: string }>;
  at: string;
}

/**
 * A device removed (access pattern 4): REMOVED with the time, and on the account one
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

/**
 * The session moved to the installation that asked to take it over: the LEASE put, on condition
 * that it is still the holding read (`fromSessionId`), or none, or run out.
 */
export interface Takeover {
  lease: LeaseItem;
  fromSessionId: string | null;
  /** The server's time, ISO 8601: a lease run out by then may be taken whoever held it. */
  now: string;
}

/** How a profile claim went: claimed now, claimed before (nothing used), or the plan's people all claimed. */
export type ClaimOutcome = "claimed" | "exists" | "limit";

/**
 * A claim moved to another key, as one transaction (access pattern 9): PROFILE#<from> deleted, on
 * condition it is still as read (partial or not, and the profile that claimed it), and `to` put, if
 * there is none, keeping the plan's people count as it is. A correction or a swap is also counted
 * in the account's list of them (`counted`: the last 30 days' times, with this one), on condition
 * that the account's version is still the one decided on.
 */
export interface ProfileMove {
  from: Pick<ProfileClaimItem, "key" | "partial" | "profile">;
  to: ProfileClaimItem;
  counted?: { version: number; field: "recentCorrections" | "recentPersonSwaps"; times: string[] };
}

/** A terms acceptance, as POST /terms records it. */
export interface Acceptance {
  version: string;
  /** The server's time, ISO 8601. */
  at: string;
  installationId: string | null;
  network: string | null;
}

/** A trial to start: its time is the server's. */
export interface TrialStart {
  plan: PlanId;
  startedAt: string;
  /** Its sign-ups: TRIAL_SIGNUPS. */
  signups: number;
  installationId: string | null;
  /** The computer's TRIALCOMPUTER# key (computers.ts). */
  computer: string;
}

/** How starting a trial went: started; the account had one already (another request started it); or the computer had one, for another account. */
export type TrialOutcome = "started" | "exists" | "computer_used";

/**
 * One of a trial's sign-ups to take (POST /trial/signups): the site's and profile's codes (the
 * app's, runs.ts), on condition the TRIAL still has `seen` taken (another request's since means
 * deciding again), and whether it is the trial's last.
 */
export interface TrialSignup {
  profile: string;
  site: string;
  /** The person it is for (profiles.ts personOf): a site is taken once a person, so another person run in the profile takes its own. */
  person: string;
  at: string;
  seen: number;
  last: boolean;
}

/** How taking a trial's sign-up went: taken now; taken before, for this site and profile (nothing used); or the TRIAL changed since it was read. */
export type TrialSignupOutcome = "taken" | "exists" | "conflict";

/** A tester as the owner's list has it: the grant, and whose account it is. */
export type TesterGrant = TesterItem & { userId: string };

/** A Business invitation as the owner's list has it: the invitation, and whose account it is. */
export type BusinessInvite = BusinessItem & { userId: string };

/** A Business price change: the new price, on condition the invitation still has the one read (`seenPriceId`) and hasn't been ended. */
export interface BusinessPriceChange {
  priceCents: number;
  priceId: string;
  at: string;
  seenPriceId: string;
}

/** A Business invitation's end: when the owner ended it, and when its access ends (then, or the paid period's end). */
export interface BusinessEnd {
  at: string;
  endsAt: string;
  by: string;
}

/** The accounts in the table: what the routes read and write of them. */
export interface Accounts {
  /** The account's ACCOUNT item, read consistently (a write a moment ago is seen), or null before its first write. */
  account(userId: string): Promise<AccountItem | null>;
  /**
   * The account's items, from one consistent query on its partition (access pattern 1): the
   * account, trial, subscription and entitlement overrides, each null where there is none.
   */
  record(userId: string): Promise<AccountRecord>;
  /** The PLAN#<plan> item, as it is: null where it was never seeded (the code's defaults, plans.ts, are the plan's then). */
  planItem(plan: PlanId): Promise<Record<string, unknown> | null>;
  /** The PLAN#<plan> item's entitlements, seeding it from the code's defaults (plans.ts) the first time it is asked for. */
  plan(plan: PlanId): Promise<Record<string, unknown>>;
  /**
   * Starts the account's trial, once an account and once a computer (access pattern 2): the TRIAL
   * item and the computer's TRIALCOMPUTER# claim, both or neither, each only if there is none.
   */
  startTrial(userId: string, trial: TrialStart): Promise<TrialOutcome>;
  /**
   * Takes one of the trial's sign-ups for a site, profile and person (access pattern 2b): the
   * TRIALSIGNUP#<site>#<person> item put in the account's RUNS# partition, if there is none, and the
   * TRIAL's count raised from `seen` (when it was used up, for the last), for any of the account's
   * profiles; both or neither.
   */
  takeTrialSignup(userId: string, signup: TrialSignup): Promise<TrialSignupOutcome>;
  /** Whether the trial took a sign-up for the site `site` (its code) and the person `person`, read consistently. */
  trialSignupTaken(userId: string, site: string, person: string): Promise<boolean>;
  /**
   * Records `acceptance`: its TERMS#<version> item, kept as the record, and the account's
   * termsVersion and termsAcceptedAt, making the ACCOUNT item the first time. A version already
   * accepted changes nothing. Resolves to when the version was accepted: `acceptance.at`, or the
   * first acceptance's time.
   */
  acceptTerms(userId: string, acceptance: Acceptance): Promise<string>;
  /** Registers a device within the plan's limit (Registration). */
  registerDevice(userId: string, registration: Registration): Promise<Written>;
  /** Binds a device that holds one of the plan's to this sign-in (Rebinding). */
  rebindDevice(userId: string, rebinding: Rebinding): Promise<Written>;
  /** An ACTIVE device's details, its computer where known, and when it was last seen, while it is still bound to `cognitoDeviceKey`. */
  touchDevice(userId: string, installationId: string, change: { cognitoDeviceKey: string; at: string; details: DeviceDetails; computer?: string }): Promise<Written>;
  /** Removes a device (Removal). */
  removeDevice(userId: string, removal: Removal): Promise<Written>;
  /** Removes the devices that are on the same computer as another the account keeps (Retirement). */
  retireDevices(userId: string, retirement: Retirement): Promise<Written>;
  /**
   * Claims a person (access pattern 9): the PROFILE#<key> item put, if there is none, and one more
   * of the plan's people taken, on condition that fewer than `maxProfiles` are; both or neither.
   */
  claimProfile(userId: string, claim: ProfileClaimItem, maxProfiles: number | null): Promise<ClaimOutcome>;
  /** Moves a claim to another key (ProfileMove): a partial one completed, a person corrected, or one swapped for another. */
  moveProfile(userId: string, move: ProfileMove): Promise<Written>;
  /**
   * The claim `key` made the person of the profile `profile`, with its `anchor` and `anchors` where
   * it had none, and (`ran`) no longer a draft: "conflict" where the claim is gone.
   */
  rebindProfile(userId: string, key: string, set: { profile: string; anchor?: string; anchors?: string[]; ran?: boolean }): Promise<Written>;
  /** The claim `key` no longer a draft, as its person runs: "conflict" where it is gone, or isn't one. */
  ranProfile(userId: string, key: string): Promise<Written>;
  /**
   * Gives back `drafts` (the profile's, as read: draftsOf), as its removal does, with as many of the
   * plan's people: all or none, "conflict" where any is gone or ran since.
   */
  releaseProfiles(userId: string, drafts: readonly ProfileClaimItem[]): Promise<Written>;
  /** The account's profile salt: `salt` kept the first time, the one kept after. Null for an account with no ACCOUNT item. */
  profileSalt(userId: string, salt: string): Promise<string | null>;
  /** Ends every sign-in of the account from before `at` (a password reset): its signedOutAt, where it has an ACCOUNT item ("conflict" where it hasn't). */
  signOutBefore(userId: string, at: string): Promise<Written>;
  /**
   * Makes `code` the account's referral code (referrals.ts), with the REFERRALCODE# item that names
   * the account, unless it has one: resolves to its code now; "taken" where `code` is another
   * account's (make another); null for an account with no ACCOUNT item.
   */
  assignReferralCode(userId: string, code: string, at: string): Promise<string | "taken" | null>;
  /** Adds `computer` (a TRIALCOMPUTER# key) to the account's computers, where it has an ACCOUNT item. */
  recordComputer(userId: string, computer: string): Promise<void>;
  /**
   * Makes the account a tester (roles.ts), from `grant.grantedAt` until `grant.endsAt` (none: until
   * cancelled), replacing any grant it had (a new end, or one cancelled given again), and records
   * the action: both or neither.
   */
  grantTester(userId: string, grant: TesterItem, audit: AuditEntry, limits?: LimitsSet): Promise<void>;
  /** Sets the account's limits (LimitsSet), and records it: both or neither. */
  setLimits(userId: string, limits: LimitsSet, audit: AuditEntry): Promise<void>;
  /** Cancels the account's tester grant at `at`, and records it: "conflict" where there is none, or it is cancelled already. */
  cancelTester(userId: string, cancel: { at: string; by: string }, audit: AuditEntry): Promise<Written>;
  /** Every tester the owner made, running or ended, from GSI1 (TESTERS): eventually consistent, as an index is. */
  testers(): Promise<TesterGrant[]>;
  /** The account's BUSINESS item, read consistently, or null for an account never invited. */
  business(userId: string): Promise<BusinessItem | null>;
  /**
   * Invites the account to OneProfile Business (business.ts), and records the action: both or
   * neither, on condition it has no invitation whose access still runs at `invite.invitedAt` (an
   * ended one is replaced). "conflict" where it has.
   */
  inviteBusiness(userId: string, invite: BusinessItem, audit: AuditEntry, limits?: LimitsSet): Promise<Written>;
  /** Changes the invitation's price (BusinessPriceChange), and records it: "conflict" where it changed or was ended since it was read. */
  priceBusiness(userId: string, change: BusinessPriceChange, audit: AuditEntry): Promise<Written>;
  /**
   * Ends the invitation's access at `end.endsAt` (BusinessEnd), and records it: "conflict" where
   * there is none, or it ends by then already. An end at the period's end may be made sooner.
   */
  endBusiness(userId: string, end: BusinessEnd, audit: AuditEntry): Promise<Written>;
  /** Every Business invitation the owner made, running or ended, from GSI1 (BUSINESS): eventually consistent, as an index is. */
  businesses(): Promise<BusinessInvite[]>;
  /**
   * Takes or renews the session for `lease.installationId` (access pattern 8): the LEASE put on
   * condition that there is none, it is that installation's, or it ran out by `now`.
   */
  putLease(userId: string, lease: LeaseItem, now: string): Promise<Written>;
  /** Moves the session to the installation that asked to take it over (Takeover). */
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
/** A trial's sign-up of a site for a person: in the account's runs partition (runs.ts), which the account's query never reads. */
export const trialSignupKey = (userId: string, site: string, person: string) => ({ PK: `RUNS#${userId}`, SK: `TRIALSIGNUP#${site}#${person}` });
export const deviceKey = (userId: string, installationId: string) => ({ PK: userKey(userId), SK: `DEVICE#${installationId}` });
export const profileKey = (userId: string, key: string) => ({ PK: userKey(userId), SK: `PROFILE#${key}` });
export const leaseKey = (userId: string) => ({ PK: userKey(userId), SK: "LEASE" });
export const testerKey = (userId: string) => ({ PK: userKey(userId), SK: "TESTER" });
export const entitlementsKey = (userId: string) => ({ PK: userKey(userId), SK: "ENTITLEMENTS" });

/** What an ENTITLEMENTS item the Admin panels wrote says of why: its owner's limits (docs/profile-limits.md). */
export const LIMITS_REASON = "set from the Admin panel";
/** A REFERRALCODE#<code> item: the account whose referral code it is (referrals.ts). */
export const referralCodeKey = (code: string) => ({ PK: `REFERRALCODE#${code}`, SK: "CODE" });
/** Every tester, in GSI1: the owner's list. */
export const TESTERS_INDEX = "TESTERS";
export const businessKey = (userId: string) => ({ PK: userKey(userId), SK: "BUSINESS" });
/** Every Business invitation, in GSI1: the owner's list. */
export const BUSINESS_INDEX = "BUSINESS";
/** The records of administrative actions: one partition, sorted by time (the id after it keeps two at one second apart). */
export const auditKey = (entry: Pick<AuditEntry, "at">, id: string) => ({ PK: "AUDIT", SK: `${entry.at}#${id}` });

/** The condition that the account's version is still `version` (an account never changed has none), and the names and values it uses. */
function versionIs(version: number) {
  return version === 0
    ? { condition: "attribute_not_exists(#version)", names: { "#version": "version" }, values: {} }
    : { condition: "#version = :version", names: { "#version": "version" }, values: { ":version": version } };
}

/**
 * Files `item`, of sort key `sk`, into its place in `record`; items of other kinds (TERMS#, SIGNAL#,
 * and the VERIFY# and TAKEOVER# codes left from before codes were dropped, which the table's time to
 * live tidies away) are left out.
 */
export function sortInto(record: AccountRecord, sk: string, item: Record<string, unknown>): void {
  if (sk === "ACCOUNT") record.account = item as AccountItem;
  else if (sk === "TRIAL") record.trial = item as unknown as TrialItem;
  else if (sk === "SUBSCRIPTION") record.subscription = item as unknown as SubscriptionItem;
  else if (sk === "TESTER") record.tester = item as unknown as TesterItem;
  else if (sk === "BUSINESS") record.business = item as unknown as BusinessItem;
  else if (sk === "ENTITLEMENTS") record.entitlements = item;
  // The installation and claim are their sort keys': what an item says of itself can't name another.
  else if (sk.startsWith("DEVICE#")) record.devices.push({ ...item, installationId: sk.slice("DEVICE#".length) } as DeviceItem);
  else if (sk.startsWith("PROFILE#")) record.profiles.push({ ...item, key: sk.slice("PROFILE#".length) } as ProfileClaimItem);
  else if (sk === "LEASE") record.lease = item as unknown as LeaseItem;
  else if (sk === "USAGE") record.usage = item as unknown as UsageItem;
  else if (sk === "REFERRED") record.referred = item as unknown as ReferredItem;
  else if (sk === "CREDITS") record.credits = item as unknown as CreditsItem;
  // One whose run was given back after it was replaced has its key alone: nothing to read.
  else if (sk.startsWith("PROMOTION#") && typeof item.code === "string") record.promotions.push({ ...item, promotionCodeId: sk.slice("PROMOTION#".length) } as unknown as PromotionItem);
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

/** The update that removes the ACTIVE device `installationId`, replaced by the installation `by` on the same computer. */
function retiring(tableName: string, userId: string, installationId: string, by: string, at: string) {
  return {
    TableName: tableName,
    Key: deviceKey(userId, installationId),
    UpdateExpression: "SET #status = :removed, removedAt = :at, replacedBy = :by",
    ConditionExpression: "#status = :active",
    ExpressionAttributeNames: { "#status": "status" },
    ExpressionAttributeValues: { ":removed": "REMOVED", ":at": at, ":by": by, ":active": "ACTIVE" },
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
  const planItem = async (plan: PlanId): Promise<Record<string, unknown> | null> => {
    const { Item } = (await client.send(new GetCommand({ TableName: tableName, Key: planKey(plan) }))) as { Item?: Record<string, unknown> };
    return Item ?? null;
  };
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
    planItem,
    async plan(plan) {
      const Item = await planItem(plan);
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
    async startTrial(userId, { plan, startedAt, signups, installationId, computer }) {
      try {
        await client.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Put: {
                  TableName: tableName,
                  Item: { PK: userKey(userId), SK: "TRIAL", plan, startedAt, signups, signupsUsed: 0, computer, ...(installationId ? { installationId } : {}) },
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
    async takeTrialSignup(userId, { profile, site, person, at, seen, last }) {
      // The count as read: none on a TRIAL from the 24-hour trial, which has no count.
      const counted = seen === 0 ? "(attribute_not_exists(signupsUsed) OR signupsUsed = :seen)" : "signupsUsed = :seen";
      try {
        await client.send(
          new TransactWriteCommand({
            TransactItems: [
              { Put: { TableName: tableName, Item: { ...trialSignupKey(userId, site, person), profile, person, takenAt: at }, ConditionExpression: "attribute_not_exists(PK)" } },
              {
                Update: {
                  TableName: tableName,
                  Key: { PK: userKey(userId), SK: "TRIAL" },
                  UpdateExpression: `SET signupsUsed = :next${last ? ", usedUpAt = :at" : ""}`,
                  ConditionExpression: `attribute_exists(PK) AND ${counted}`,
                  ExpressionAttributeValues: { ":seen": seen, ":next": seen + 1, ...(last ? { ":at": at } : {}) },
                },
              },
            ],
          }),
        );
        return "taken";
      } catch (err) {
        if (conditionFailed(err, 0)) return "exists";
        if (conditionFailed(err, 1)) return "conflict";
        // Two at once: the caller reads again, and the other's answers.
        if (err instanceof TransactionCanceledException && err.CancellationReasons?.some((reason) => reason.Code === "TransactionConflict")) return "conflict";
        throw err;
      }
    },
    async trialSignupTaken(userId, site, person) {
      const { Item } = (await client.send(new GetCommand({ TableName: tableName, Key: trialSignupKey(userId, site, person), ConsistentRead: true }))) as { Item?: Record<string, unknown> };
      return !!Item;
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
    async registerDevice(userId, { version, device, was, maxDevices, replacing = [] }) {
      const pinned = versionIs(version);
      const { installationId, ...attributes } = device;
      // Replacing devices on its computer, it takes none more of the plan's: one fewer for each beyond the first.
      const account =
        replacing.length === 0
          ? {
              UpdateExpression: "SET activeDevices = if_not_exists(activeDevices, :zero) + :one, #version = :next",
              // The plan's limit is the transaction's own condition: two installations registering at once can't both pass it.
              // With none (the owner's), the devices are still counted, should the account have one later.
              ConditionExpression: `attribute_exists(PK) AND ${pinned.condition}${maxDevices === null ? "" : " AND (attribute_not_exists(activeDevices) OR activeDevices < :max)"}`,
              ExpressionAttributeNames: pinned.names,
              ExpressionAttributeValues: { ...pinned.values, ":zero": 0, ":one": 1, ":next": version + 1, ...(maxDevices === null ? {} : { ":max": maxDevices }) },
            }
          : {
              UpdateExpression: `SET ${replacing.length > 1 ? "activeDevices = activeDevices - :fewer, " : ""}#version = :next`,
              ConditionExpression: `attribute_exists(PK) AND ${pinned.condition} AND activeDevices >= :replaced`,
              ExpressionAttributeNames: pinned.names,
              ExpressionAttributeValues: { ...pinned.values, ":replaced": replacing.length, ":next": version + 1, ...(replacing.length > 1 ? { ":fewer": replacing.length - 1 } : {}) },
            };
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
              { Update: { TableName: tableName, Key: accountKey(userId), ...account } },
              ...replacing.map((replaced) => ({ Update: retiring(tableName, userId, replaced, installationId, device.registeredAt ?? "") })),
            ],
          }),
        ),
      );
    },
    async rebindDevice(userId, { installationId, from, cognitoDeviceKey, at, details, computer }) {
      const set = setting({ status: "ACTIVE", cognitoDeviceKey, verifiedAt: at, lastSeenAt: at, ...details, computer });
      const condition =
        from.status === "PENDING" ? "#status = :pending" : from.cognitoDeviceKey === null ? "#status = :active AND attribute_not_exists(#cognitoDeviceKey)" : "#status = :active AND #cognitoDeviceKey = :previous";
      return written(
        client.send(
          new UpdateCommand({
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
          }),
        ),
      );
    },
    async touchDevice(userId, installationId, { cognitoDeviceKey, at, details, computer }) {
      const set = setting({ lastSeenAt: at, ...details, computer });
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
            ],
          }),
        ),
      );
    },
    async retireDevices(userId, { version, devices, at }) {
      const pinned = versionIs(version);
      return written(
        client.send(
          new TransactWriteCommand({
            TransactItems: [
              ...devices.map(({ installationId, keptBy }) => ({ Update: retiring(tableName, userId, installationId, keptBy, at) })),
              {
                Update: {
                  TableName: tableName,
                  Key: accountKey(userId),
                  UpdateExpression: "SET activeDevices = activeDevices - :retired, #version = :next",
                  ConditionExpression: `attribute_exists(PK) AND ${pinned.condition} AND activeDevices >= :retired`,
                  ExpressionAttributeNames: pinned.names,
                  ExpressionAttributeValues: { ...pinned.values, ":retired": devices.length, ":next": version + 1 },
                },
              },
            ],
          }),
        ),
      );
    },
    async claimProfile(userId, claim, maxProfiles) {
      try {
        await client.send(
          new TransactWriteCommand({
            TransactItems: [
              { Put: { TableName: tableName, Item: claimItem(userId, claim), ConditionExpression: "attribute_not_exists(PK)" } },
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
    async moveProfile(userId, { from, to, counted }) {
      // As read: partial or not, and claimed last by the same profile (or by none, from before profiles were kept).
      // `partial` and `profile` are names DynamoDB reserves: always aliased.
      const asRead = [
        "attribute_exists(PK)",
        from.partial ? "#partial = :true" : "attribute_not_exists(#partial)",
        from.profile ? "#profile = :from" : "attribute_not_exists(#profile)",
      ];
      const pinned = counted ? versionIs(counted.version) : null;
      return written(
        client.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Delete: {
                  TableName: tableName,
                  Key: profileKey(userId, from.key),
                  ConditionExpression: asRead.join(" AND "),
                  ExpressionAttributeNames: { "#partial": "partial", "#profile": "profile" },
                  ...(from.partial || from.profile ? { ExpressionAttributeValues: { ...(from.partial ? { ":true": true } : {}), ...(from.profile ? { ":from": from.profile } : {}) } } : {}),
                },
              },
              { Put: { TableName: tableName, Item: claimItem(userId, to), ConditionExpression: "attribute_not_exists(PK)" } },
              ...(counted && pinned
                ? [
                    {
                      Update: {
                        TableName: tableName,
                        Key: accountKey(userId),
                        UpdateExpression: "SET #counted = :times, #version = :next",
                        // The times left were counted from the list as of this version: none since.
                        ConditionExpression: `attribute_exists(PK) AND ${pinned.condition}`,
                        ExpressionAttributeNames: { ...pinned.names, "#counted": counted.field },
                        ExpressionAttributeValues: { ...pinned.values, ":times": counted.times, ":next": counted.version + 1 },
                      },
                    },
                  ]
                : []),
            ],
          }),
        ),
      );
    },
    async rebindProfile(userId, key, { profile, anchor, anchors, ran }) {
      const anchored = !!anchors?.length;
      return written(
        client.send(
          new UpdateCommand({
            TableName: tableName,
            Key: profileKey(userId, key),
            UpdateExpression: `SET #profile = :profile${anchor ? ", #anchor = if_not_exists(#anchor, :anchor)" : ""}${anchored ? ", #anchors = if_not_exists(#anchors, :anchors)" : ""}${ran ? " REMOVE #draft" : ""}`,
            ConditionExpression: "attribute_exists(PK)",
            ExpressionAttributeNames: { "#profile": "profile", ...(anchor ? { "#anchor": "anchor" } : {}), ...(anchored ? { "#anchors": "anchors" } : {}), ...(ran ? { "#draft": "draft" } : {}) },
            ExpressionAttributeValues: { ":profile": profile, ...(anchor ? { ":anchor": anchor } : {}), ...(anchored ? { ":anchors": anchors } : {}) },
          }),
        ),
      );
    },
    async ranProfile(userId, key) {
      return written(
        client.send(
          new UpdateCommand({
            TableName: tableName,
            Key: profileKey(userId, key),
            UpdateExpression: "REMOVE #draft",
            ConditionExpression: "attribute_exists(PK) AND attribute_exists(#draft)",
            ExpressionAttributeNames: { "#draft": "draft" },
          }),
        ),
      );
    },
    async releaseProfiles(userId, drafts) {
      if (!drafts.length) return "written";
      return written(
        client.send(
          new TransactWriteCommand({
            TransactItems: [
              // Each still the profile's draft: one that ran since, or was moved, stays.
              ...drafts.map((draft) => ({
                Delete: {
                  TableName: tableName,
                  Key: profileKey(userId, draft.key),
                  ConditionExpression: "attribute_exists(PK) AND #draft = :true AND #profile = :profile",
                  ExpressionAttributeNames: { "#draft": "draft", "#profile": "profile" },
                  ExpressionAttributeValues: { ":true": true, ":profile": draft.profile },
                },
              })),
              {
                Update: {
                  TableName: tableName,
                  Key: accountKey(userId),
                  UpdateExpression: "SET activeProfiles = activeProfiles - :n",
                  ConditionExpression: "attribute_exists(PK) AND activeProfiles >= :n",
                  ExpressionAttributeValues: { ":n": drafts.length },
                },
              },
            ],
          }),
        ),
      );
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
    async signOutBefore(userId, at) {
      return written(
        client.send(
          new UpdateCommand({
            TableName: tableName,
            Key: accountKey(userId),
            UpdateExpression: "SET signedOutAt = :at",
            ConditionExpression: "attribute_exists(PK)",
            ExpressionAttributeValues: { ":at": at },
          }),
        ),
      );
    },
    async assignReferralCode(userId, code, at) {
      try {
        await client.send(
          new TransactWriteCommand({
            TransactItems: [
              { Put: { TableName: tableName, Item: { ...referralCodeKey(code), userId, createdAt: at }, ConditionExpression: "attribute_not_exists(PK)" } },
              { Update: { TableName: tableName, Key: accountKey(userId), UpdateExpression: "SET referralCode = :code", ConditionExpression: "attribute_exists(PK) AND attribute_not_exists(referralCode)", ExpressionAttributeValues: { ":code": code } } },
            ],
          }),
        );
        return code;
      } catch (err) {
        if (conditionFailed(err, 0)) return "taken";
        // A code made a moment ago by another request, or no account: what it has now.
        if (conditionFailed(err, 1) || (err instanceof TransactionCanceledException && err.CancellationReasons?.some((reason) => reason.Code === "TransactionConflict"))) return (await account(userId))?.referralCode ?? null;
        throw err;
      }
    },
    async recordComputer(userId, computer) {
      await written(
        client.send(
          new UpdateCommand({ TableName: tableName, Key: accountKey(userId), UpdateExpression: "ADD computers :computer", ConditionExpression: "attribute_exists(PK)", ExpressionAttributeValues: { ":computer": new Set([computer]) } }),
        ),
      );
    },
    async grantTester(userId, grant, audit, limits) {
      await client.send(
        new TransactWriteCommand({
          TransactItems: [
            // In GSI1 under TESTERS: the owner's list (access pattern 12).
            { Put: { TableName: tableName, Item: { ...testerKey(userId), GSI1PK: TESTERS_INDEX, GSI1SK: userKey(userId), ...grant } } },
            ...(limits ? [limitsUpdate(userId, limits)] : []),
            auditPut(audit),
          ],
        }),
      );
    },
    async setLimits(userId, limits, audit) {
      await client.send(new TransactWriteCommand({ TransactItems: [limitsUpdate(userId, limits), auditPut(audit)] }));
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
      return (await indexed(TESTERS_INDEX, "TESTER")).map(({ userId, item }) => ({ ...(item as unknown as TesterItem), userId }));
    },
    async business(userId) {
      const { Item } = (await client.send(new GetCommand({ TableName: tableName, Key: businessKey(userId), ConsistentRead: true }))) as { Item?: Record<string, unknown> };
      if (!Item) return null;
      const { PK: _pk, SK: _sk, GSI1PK: _gpk, GSI1SK: _gsk, ...invite } = Item;
      return invite as unknown as BusinessItem;
    },
    async inviteBusiness(userId, invite, audit, limits) {
      return written(
        client.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                // In GSI1 under BUSINESS: the owner's list. An invitation whose access ended may be replaced; one still running may not.
                Put: {
                  TableName: tableName,
                  Item: { ...businessKey(userId), GSI1PK: BUSINESS_INDEX, GSI1SK: userKey(userId), ...invite },
                  ConditionExpression: "attribute_not_exists(PK) OR endsAt <= :at",
                  ExpressionAttributeValues: { ":at": invite.invitedAt },
                },
              },
              ...(limits ? [limitsUpdate(userId, limits)] : []),
              auditPut(audit),
            ],
          }),
        ),
      );
    },
    async priceBusiness(userId, { priceCents, priceId, at, seenPriceId }, audit) {
      return written(
        client.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Update: {
                  TableName: tableName,
                  Key: businessKey(userId),
                  UpdateExpression: "SET priceCents = :cents, priceId = :price, priceChangedAt = :at",
                  ConditionExpression: "priceId = :seen AND attribute_not_exists(endedAt)",
                  ExpressionAttributeValues: { ":cents": priceCents, ":price": priceId, ":at": at, ":seen": seenPriceId },
                },
              },
              auditPut(audit),
            ],
          }),
        ),
      );
    },
    async endBusiness(userId, { at, endsAt, by }, audit) {
      return written(
        client.send(
          new TransactWriteCommand({
            TransactItems: [
              {
                Update: {
                  TableName: tableName,
                  Key: businessKey(userId),
                  UpdateExpression: "SET endedAt = :at, endsAt = :ends, endedBy = :by",
                  ConditionExpression: "attribute_exists(PK) AND (attribute_not_exists(endsAt) OR endsAt > :ends)",
                  ExpressionAttributeValues: { ":at": at, ":ends": endsAt, ":by": by },
                },
              },
              auditPut(audit),
            ],
          }),
        ),
      );
    },
    async businesses() {
      return (await indexed(BUSINESS_INDEX, "BUSINESS")).map(({ userId, item }) => ({ ...(item as unknown as BusinessItem), userId }));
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
    async takeOver(userId, { lease, fromSessionId, now }) {
      return written(
        client.send(
          new PutCommand({
            TableName: tableName,
            Item: { ...leaseKey(userId), ...lease },
            // The holding the takeover was decided against (its renewals keep its sessionId), or none left by now.
            ConditionExpression: `attribute_not_exists(PK) OR leaseUntil <= :now${fromSessionId ? " OR sessionId = :from" : ""}`,
            ExpressionAttributeValues: { ":now": now, ...(fromSessionId ? { ":from": fromSessionId } : {}) },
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

  /** The items of sort key `sk` under `index` in GSI1, each with the account whose it is: its key's, as what an item says of itself can't name another. */
  async function indexed(index: string, sk: string): Promise<Array<{ userId: string; item: Record<string, unknown> }>> {
    const found: Array<{ userId: string; item: Record<string, unknown> }> = [];
    let start: Record<string, unknown> | undefined;
    do {
      const page = (await client.send(
        new QueryCommand({ TableName: tableName, IndexName: "GSI1", KeyConditionExpression: "GSI1PK = :index", ExpressionAttributeValues: { ":index": index }, ...(start ? { ExclusiveStartKey: start } : {}) }),
      )) as { Items?: Record<string, unknown>[]; LastEvaluatedKey?: Record<string, unknown> };
      for (const { PK, SK, GSI1PK: _pk, GSI1SK: _sk, ...item } of page.Items ?? []) {
        if (typeof PK === "string" && PK.startsWith("USER#") && SK === sk) found.push({ userId: PK.slice("USER#".length), item });
      }
      start = page.LastEvaluatedKey;
    } while (start);
    return found;
  }

  /** A claim's PROFILE# item: its key the sort key's, never an attribute of its own. */
  function claimItem(userId: string, { key, ...claim }: ProfileClaimItem) {
    return { ...profileKey(userId, key), ...claim };
  }

  /**
   * The Update of the account's ENTITLEMENTS item that sets the owner's `limits`: each number or
   * null (any number) set, each "plan" removed, the swaps and anything else it holds left as they
   * are, with who set them and when.
   */
  function limitsUpdate(userId: string, { settings, at, by }: LimitsSet) {
    const removed = OWNER_LIMITS.filter((name) => settings[name] === "plan");
    const set = setting({ ...Object.fromEntries(OWNER_LIMITS.filter((name) => settings[name] !== "plan").map((name) => [name, settings[name]])), grantedBy: by, grantedAt: at, reason: LIMITS_REASON });
    return {
      Update: {
        TableName: tableName,
        Key: entitlementsKey(userId),
        UpdateExpression: `SET ${set.expression}${removed.length ? ` REMOVE ${removed.map((name) => `#${name}`).join(", ")}` : ""}`,
        ExpressionAttributeNames: { ...set.names, ...Object.fromEntries(removed.map((name) => [`#${name}`, name])) },
        ExpressionAttributeValues: set.values,
      },
    };
  }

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
