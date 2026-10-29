/**
 * The API's requests and answers, as docs/api-contract.md defines them: the one place the app's
 * services take their shapes from. Answers only ever gain fields, so every field a phase adds
 * later is optional here, and a service reads only what it knows.
 */

import type { SiteOutcomeCounts, SiteOutcomeKind, SiteProblem } from "../../shared/types";

/** An account's state, as the backend works it out (docs/aws-architecture.md, "Account states"): OWNER and TESTER are the owner's and a tester's (step 7b). */
export const ACCOUNT_STATES = ["TRIAL", "ACTIVE", "PAST_DUE", "CANCELLED", "EXPIRED", "DISABLED", "OWNER", "TESTER"] as const;
export type AccountState = (typeof ACCOUNT_STATES)[number];

export const PLANS = ["pro", "run", "business"] as const;
export type Plan = (typeof PLANS)[number];

/**
 * Why the account may use the app, or may not: GET /me's `account.access.reason`, and an
 * `account_expired` refusal's `reason`. New reasons may come: one the app doesn't know is shown as
 * the state alone.
 */
export type AccessReason =
  | "owner"
  | "tester"
  | "tester_ended"
  | "trial"
  | "subscription_active"
  | "past_due_grace"
  | "cancelled_until_period_end"
  | "terms_required"
  | "account_disabled"
  | "trial_ended"
  | "trial_used_on_this_computer"
  | "computer_unidentified"
  | "no_trial_or_subscription"
  | "payment_past_due"
  | "subscription_ended"
  | "business_invited"
  | "business_ended";

/** What a plan allows; null for no limit at all, as the owner's account has. */
export interface Entitlements {
  maxDevices: number | null;
  maxProfiles: number | null;
  swapsPer30Days: number | null;
}

/** An error's body: `{ "error": "device_limit_reached", ... }`. */
export interface ErrorBody {
  error: ErrorCode;
  message?: string;
}

export type ErrorCode =
  | "bad_request"
  | "access_token_required"
  | "terms_required"
  | "terms_version_unknown"
  | "account_disabled"
  | "account_expired"
  | "review_required"
  | "device_unregistered"
  | "device_removed"
  | "signed_out"
  | "account_deleted"
  | "owner_cannot_delete"
  | "recent_sign_in_required"
  | "device_not_found"
  | "device_limit_reached"
  | "swap_limit_reached"
  | "session_required"
  | "session_in_use"
  | "session_lost"
  | "session_taken_over"
  | "profile_limit_reached"
  | "trial_signups_used"
  | "owner_required"
  | "tester_not_found"
  | "tester_end_past"
  | "tester_email_invalid"
  | "tester_is_owner"
  | "limits_owner"
  | "account_not_found"
  | "business_not_found"
  | "business_email_invalid"
  | "business_is_owner"
  | "business_is_tester"
  | "business_exists"
  | "business_has_subscription"
  | "business_ended"
  | "business_changed"
  | "business_not_invited"
  | "business_invited"
  | "signature_invalid"
  | "catalog_unavailable"
  | "billing_exempt"
  | "no_billing_account"
  | "plan_too_small"
  | "payment_declined"
  | "payment_method_missing"
  | "payment_needs_authentication"
  | "run_refunded"
  | "run_ended"
  | "run_not_found"
  | "run_not_paid"
  | "run_begun"
  | "update_required"
  | "computer_unidentified"
  | "referral_exists"
  | "referral_too_late"
  | "referral_code_unknown"
  | "referral_own_code"
  | "referral_same_computer"
  | "referral_mutual"
  | "promotion_not_for_plan"
  | "promotion_active"
  | "promotion_not_found"
  | "promotion_redeemed"
  | "promotion_used_up"
  | "promotion_ended"
  | "promotion_code_taken"
  | "backup_too_large"
  | "backup_version_not_found"
  | "internal_error";

/** GET /health. */
export interface Health {
  status: "ok";
  environment: string;
  version: string;
  /** The oldest app version the environment serves; null for none. Absent from a backend from before it. */
  minimumAppVersion?: string | null;
}

/** A device's status: PENDING only for one left from before codes were dropped, which its next registration makes ACTIVE. */
export type DeviceStatus = "PENDING" | "ACTIVE" | "REMOVED";

export interface Device {
  installationId: string;
  status: DeviceStatus;
  label?: string;
  platform?: string;
  appVersion?: string;
  registeredAt?: string;
  /** When it became ACTIVE for the sign-in it is bound to: registered, or taken by a new sign-in. */
  verifiedAt?: string;
  lastSeenAt?: string;
  removedAt?: string;
  /** Whether it is the installation that asked. */
  current?: boolean;
}

/** How the owner's grant of tester access stands: running, past its end, or cancelled. */
export type TesterState = "ACTIVE" | "ENDED" | "CANCELLED";

/** How a OneProfile Business account stands: invited (no Business subscription on), active, past due, or cancelled (its access ended by the owner, or its subscription cancelled). */
export type BusinessState = "INVITED" | "ACTIVE" | "PAST_DUE" | "CANCELLED";

/** GET /me: `userId` (Phase 1), `terms` (3), `account` and `entitlements` (4), `device` and `profiles` (5), `account.role` and `account.tester` (7b), `session` (step 9), `account.usage` (OneProfile Run), `account.business` (OneProfile Business). */
export interface Me {
  userId: string;
  account?: {
    state: AccountState;
    plan: Plan | null;
    access: { allowed: boolean; reason: AccessReason };
    /** The free trial's sign-ups: how many it has, has taken and has left. */
    trial: TrialSignups | null;
    /**
     * `interval`: how often it bills (Pro monthly or yearly; null on Run); `followedBy`: the plan that
     * follows a cancelled one at its end (Run, where the account switched to it); `discount`: what an
     * active one's renewals take off from the next, until when; `nextChargeCents`: what its next
     * renewal charges, where it has a discount (none from a backend before discounts).
     */
    subscription: {
      status: string;
      plan: Plan | null;
      interval?: "month" | "year" | null;
      currentPeriodEnd: string | null;
      cancelAtPeriodEnd: boolean;
      graceEndsAt: string | null;
      followedBy?: Plan | null;
      discount?: { percentOff: number | null; amountOffCents: number | null; until: string | null } | null;
      nextChargeCents?: number | null;
    } | null;
    /** On OneProfile Run, the runs charged this month (UTC) that started, and what each costs, in US cents; null on any other plan. */
    usage?: RunUsage | null;
    /** The owner's account, or a tester's while its grant runs; null for a customer's. */
    role?: "owner" | "tester" | null;
    /** The owner's grant of tester access, running or over; null for an account never made one. */
    tester?: { state: TesterState; grantedAt: string; endsAt: string | null; cancelledAt: string | null } | null;
    /** The owner's invitation to OneProfile Business, running or over: its monthly price, in US cents; null for an account never invited. */
    business?: { state: BusinessState; priceCents: number; invitedAt: string; endsAt: string | null } | null;
    /** With the terms accepted: the account's referral code and link, its credits, the friend's code it entered, and whether it may still enter one; null for the owner's. */
    referral?: Referral | null;
    /** The promo code OneProfile Run's runs are charged with, while it takes something off; null for none. */
    promotion?: AccountPromotion | null;
  };
  terms?: { current: string; accepted: string | null };
  /** What the account's plan allows it; null with no plan. */
  entitlements?: Entitlements | null;
  /** The installation named by X-Installation-Id, for this sign-in: REMOVED means it is signed out. */
  device?: { status: DeviceStatus | "UNREGISTERED"; swapsLeft: number | null };
  /** The installation named by X-Installation-Id and the account's session: held here, by another computer (taken over from this one, `takenOver`), or by none. */
  session?: { state: "HELD" | "HELD_ELSEWHERE" | "NONE"; leaseUntil?: string; heldBy?: SessionHolder; takenOver?: boolean };
  /** The people claimed, the plan's, the salt fingerprints are derived with, and the person swaps (POST /profiles/claim `swap`) of 30 days: how many, how many left (null: no limit) and when the next frees up with none left. */
  profiles?: { used: number; max: number | null; salt: string; swapsPer30Days?: number | null; swapsLeft?: number | null; nextSwapAt?: string | null };
}

/** POST /terms. */
export interface TermsAccepted {
  terms: { current: string; accepted: string; acceptedAt: string };
}

/** POST /account/email {email}: its code emailed to the new address, where to as Cognito masks it ("w***@e***"). */
export interface EmailCodeSent {
  sentTo: string | null;
}

/** POST /account/email {code} or {}: the account's email now, and whether its Stripe customer's is too ("pending": Stripe didn't answer, asked again later with {}). */
export interface EmailChanged {
  email: string;
  billing: "updated" | "none" | "pending";
}

/** POST /devices/register. */
export interface RegisterDevice {
  platform: string;
  appVersion: string;
  label?: string;
}

/** POST /devices/register's answer: the device, ACTIVE for this sign-in. */
export interface DeviceRegistered {
  device: Device;
}

/** GET /devices: the limits null for none (the owner's account). */
export interface DeviceList {
  devices: Device[];
  limits: { maxDevices: number | null; used?: number; swapsPer30Days: number | null; swapsLeft: number | null; nextSwapAt?: string | null };
}

/** DELETE /devices/{installationId}. */
export interface DeviceRemoved {
  device: Device;
  swapsLeft: number | null;
}

/** POST /sessions/lease: `{}` takes the session, `sessionId` renews it; `takeOver` moves it here from another computer. */
export interface LeaseRequest {
  sessionId?: string;
  takeOver?: boolean;
}

/** POST /sessions/lease: taken, renewed or taken over (200). */
export interface Lease {
  session: { sessionId: string; leaseUntil: string; renewEverySeconds: number };
}

/** The computer holding the session: its name and platform as it registered, when it took it, and when it was last seen. */
export interface SessionHolder {
  label?: string;
  platform?: string;
  since: string;
  lastSeenAt?: string;
}

/** A 409 session_in_use's (and 410 session_lost's) body: who holds the session. */
export interface SessionInUse extends ErrorBody {
  heldBy: SessionHolder;
}

/** A 409 session_taken_over's body: the computer that took the session from this one, and when. */
export interface SessionTakenOver extends ErrorBody {
  takenBy: { label?: string; platform?: string; at: string };
}

/** GET /sites: the site catalog published now, for an account that may use the app (docs/api-contract.md). */
export interface SiteCatalog {
  catalog: {
    /** When it was built and what (src/main/catalog.ts's CATALOG_VERSION), as its manifest says. */
    version: string;
    format: number;
    builtAt: string;
    sha256: string;
    size: number;
    /** Its manifest's exact text, which `signature` signs. */
    manifest: string;
    /** Base64 DER: the environment's KMS key's ECDSA P-256 signature of `manifest`, over its SHA-256. */
    signature: string;
    /** Where its script downloads from, until `expiresAt`. */
    url: string;
    expiresAt: string;
  };
  access: SitesAccess;
}

/**
 * What GET /sites authorized, by the server's clock: the app may use its copy of the catalog until
 * `offlineUntil` (a day after `authorizedAt`) without reaching the backend again. A 304 answers it
 * as the headers X-Authorized-At and X-Offline-Until.
 */
export interface SitesAccess {
  authorizedAt: string;
  offlineUntil: string;
}

/** POST /billing/checkout. */
export interface CheckoutRequest {
  plan: Plan;
}

/** A 409 plan_too_small's body: the plan moved to allows fewer computers or people than the account has. */
export interface PlanTooSmall extends ErrorBody {
  plan: Plan;
  maxDevices: number;
  /** null: any number. */
  maxProfiles: number | null;
  /** The account's computers and people now. */
  devices: number;
  profiles: number;
}

/**
 * POST /billing/checkout's and POST /billing/portal's answer: Stripe's page to open in the browser,
 * Checkout to subscribe to Pro, save a card for Run or move to the other plan, or the customer
 * portal (`opens`, for the checkout: an account on the plan already, moving to it already, or with
 * a payment to fix, is sent to the portal).
 */
export interface BillingLink {
  url: string;
  opens?: "checkout" | "portal";
}

/** GET /billing/switch: what Pro's move to its other interval comes to now, in US cents (SwitchQuoteView). */
export interface SwitchQuote {
  interval: "month" | "year";
  priceCents: number;
  unusedCents: number;
  dueCents: number;
  creditCents: number;
  renewsAt: string;
  at: string;
}

/** OneProfile Run's runs charged this month that started, what each costs, and what they were charged after promo codes and credits, in US cents. */
export interface RunUsage {
  runs: number;
  centsPerRun: number;
  chargedCents?: number;
}

/** GET /me's `account.referral`: the account's referral code and link, its referrals' credits (earned, and left), and the friend's code it entered. */
export interface Referral {
  code: string | null;
  link: string | null;
  referrals: number;
  earnedCents: number;
  /** What is left of the credits, taken from the account's next charges. */
  creditCents: number;
  referredBy: { code: string; state: "PENDING" | "CREDITED" | "REFUSED" } | null;
  /** Whether a friend's code may still be entered: none entered yet, and no plan chosen. */
  canEnterCode: boolean;
}

/** POST /referrals/claim {code}'s answer. */
export interface ReferralClaimed {
  referral: { code: string; state: "PENDING" };
}

/** A promo code an account's OneProfile Run runs are charged with: a percent or an amount off, once (its next run) or repeating until `until`. */
export interface AccountPromotion {
  code: string;
  percentOff: number | null;
  amountOffCents: number | null;
  duration: "once" | "repeating";
  months: number | null;
  until: string | null;
}

/** POST /promotions/redeem {code}'s answer. */
export interface PromotionRedeemed {
  promotion: AccountPromotion;
}

/** How one of the owner's promo codes stands. */
export type PromotionState = "ACTIVE" | "EXPIRED" | "USED_UP" | "ENDED";

/** One of the owner's promo codes, as the /admin/promotions routes answer it. */
export interface Promotion {
  id: string;
  code: string;
  percentOff: number | null;
  amountOffCents: number | null;
  duration: "once" | "repeating" | "forever";
  months: number | null;
  expiresAt: string | null;
  maxRedemptions: number | null;
  /** Every redemption: Stripe's at checkouts, and OneProfile Run's (`runRedemptions`). */
  redemptions: number;
  runRedemptions: number;
  state: PromotionState;
  createdAt: string;
}

/** POST /admin/promotions: the owner's alone. */
export interface CreatePromotion {
  code: string;
  percentOff?: number;
  amountOffCents?: number;
  duration: "once" | "repeating";
  months?: number;
  expiresAt?: string;
  maxRedemptions?: number;
}

/** POST /admin/promotions, and POST /admin/promotions/{promotionId}/end's answer. */
export interface PromotionMade {
  promotion: Promotion;
}

/** GET /admin/promotions. */
export interface PromotionList {
  promotions: Promotion[];
}

/**
 * POST /runs: a run starting, by an id the app makes: a YOLO start, or a site run alone; with codes
 * of the profile and the site, made with a key that never leaves this computer (runService.ts).
 */
export interface RunStart {
  runId: string;
  kind: "yolo" | "site";
  profile: string;
  /** For a site run alone. */
  site?: string;
  /** The fingerprint of the person the profile is (profileService.ts), as claimed: one the account hasn't claimed is refused, 409 profile_not_claimed. */
  fingerprint: string;
}

/**
 * POST /runs's answer, for a run that may start: whether it was charged (and what), and why; and on
 * OneProfile Run, the month's runs. One that may not is refused: 402 payment_declined (`code`,
 * `declineMessage`), payment_method_missing, or payment_needs_authentication (`url`, `expiresAt`: Stripe's
 * page for the customer to confirm it, after which the same run id starts it); 409 run_refunded or
 * run_ended for one settled already.
 */
export interface RunStarted {
  run: { id: string; charged: boolean; reason: "new_run" | "retry" | "not_charged"; amountCents?: number; listCents?: number; promotion?: { code: string; offCents: number } | null; creditCents?: number };
  usage: RunUsage | null;
}

/** The free trial's sign-ups (GET /me's `account.trial`, POST /trial/signups's `trial`). */
export interface TrialSignups {
  plan?: Plan | null;
  startedAt?: string;
  signups: number;
  signupsUsed: number;
  signupsLeft: number;
}

/** POST /trial/signups {profile, site, fingerprint}: a sign-up starting on the free trial, the codes and the person's fingerprint as POST /runs's. */
export interface TrialSignupStart {
  profile: string;
  site: string;
  fingerprint: string;
}

/** POST /trial/signups's answer: whether a sign-up was taken now, and why; the trial's counts, null for an account not on it. */
export interface TrialSignupTaken {
  signup: { taken: boolean; reason: "new_site" | "taken_before" | "not_trial" };
  trial: TrialSignups | null;
}

/** POST /runs/{runId}/refund: the run failed to start before its first site. */
export interface RunFailed {
  reason: "start_failed";
  /** Why, in the app's words: at most 200 characters. */
  detail?: string;
}

/**
 * POST /profiles/claim: the person the profile `profile` (its code, as POST /runs's) is, by their
 * fingerprint (profileService.ts); `partial` with the `parts` of the date of birth and SSN it has;
 * `replaces`, its partial fingerprints with less; `anchor`, the fingerprint of the date of birth and
 * SSN, for a whole identity; `swap` to replace a person claimed before; `keep`, the codes of this
 * computer's other profiles, whose people a swap never gives up.
 */
export interface ProfileClaim {
  fingerprint: string;
  profile: string;
  partial?: true;
  parts?: Array<"dateOfBirth" | "ssn">;
  replaces?: string[];
  anchor?: string;
  /** A whole identity's name with its date of birth, and with its SSN (profileService.ts): one of them the same is a correction. */
  anchors?: string[];
  /** Asked by a save of the profile's details, not a run: a new person is a draft until it runs (docs/profile-limits.md). */
  draft?: true;
  swap?: true;
  keep?: string[];
}

/** POST /profiles/release: the profile removed on this computer, by its code. */
export interface ProfileRelease {
  profile: string;
}

/** POST /profiles/release's answer: how many of its drafts (people saved, never run) were given back, and the account's people after. */
export interface ProfileReleased {
  released: number;
  profiles: { used: number };
}

/** What the owner sets a limit to (POST /admin/accounts/{userId}/limits): a number from 1 to 999, null for any number, or "plan" for the plan's. */
export type LimitSetting = number | null | "plan";

/** An account's people's profiles and computers, as the owner sets them. */
export interface LimitSettings {
  maxProfiles: LimitSetting;
  maxDevices: LimitSetting;
}

/** An account's limits, as the owner's routes answer them (docs/profile-limits.md). */
export interface AccountLimits {
  /** What applies now (null: any number): the owner's settings over its plan's, or a tester's own. */
  maxProfiles: number | null;
  maxDevices: number | null;
  /** What the owner set. */
  set: LimitSettings;
  /** What applies with none set: its plan's, or a tester's own. */
  defaults: { maxProfiles: number | null; maxDevices: number | null };
  /** Its people, claimed on every computer, and its computers in use. */
  profiles: number;
  computers: number;
}

/** POST /admin/accounts/{userId}/limits's answer. */
export interface LimitsChanged {
  account: { userId: string; email: string | null; limits: AccountLimits };
}

/** How a claim went: a new person, the same, a partial claim completed, a name corrected, or a person swapped in. */
export type ClaimChange = "new" | "same" | "completed" | "corrected" | "swapped";

/**
 * POST /profiles/claim's answer: `max` null for no limit (the owner's account, and Run's); the
 * person swaps left of the plan's in 30 days (null: no limit). Past the plan's people it is 409
 * profile_limit_reached (`max`, `swapsLeft`, `swapsPer30Days`, `nextSwapAt`, and `replaceable`:
 * whether a swap could give one up); a swap with none left, 409 profile_swap_limit_reached.
 */
export interface ProfileClaimed {
  profile: { new: boolean; change?: ClaimChange };
  profiles: { used: number; max: number | null; swapsLeft?: number | null; swapsPer30Days?: number | null };
}

/** A tester, as the owner's routes answer it (GET, POST, DELETE /admin/testers). */
export interface Tester {
  userId: string;
  /** From the user pool; null for an account no longer in it. */
  email: string | null;
  state: TesterState;
  /** Whether it has signed in (chosen its own password), or its temporary password is still unused. */
  signedIn: boolean;
  grantedAt: string;
  endsAt: string | null;
  cancelledAt: string | null;
  /** Absent from a backend before limits. */
  limits?: AccountLimits;
}

/** POST /admin/testers: the owner's alone. */
export interface InviteTester {
  email: string;
  /** When its access ends; none for until cancelled. */
  endsAt?: string;
  /** Its people and computers; none for as they are. */
  limits?: LimitSettings;
}

/**
 * POST /admin/testers's answer: `invited` when the account was made now, with `temporaryPassword`,
 * answered this once for the owner to hand on and kept nowhere.
 */
export interface TesterGranted {
  tester: Tester;
  invited: boolean;
  temporaryPassword?: string;
}

/** GET /admin/testers. */
export interface TesterList {
  testers: Tester[];
  /** A new tester's limits with none set: absent from a backend before limits. */
  defaults?: { maxProfiles: number | null; maxDevices: number | null };
}

/** DELETE /admin/testers/{userId}. */
export interface TesterCancelled {
  tester: Tester;
}

/** A OneProfile Business account, as the owner's routes answer it (GET, POST /admin/business, and its price and end). */
export interface BusinessAccount {
  userId: string;
  /** From the user pool; null for an account no longer in it. */
  email: string | null;
  /** Whether it has signed in (chosen its own password), or its temporary password is still unused. */
  signedIn: boolean;
  state: BusinessState;
  /** Its monthly price, in US cents: from the next billing period, where it was just changed. */
  priceCents: number;
  /** The owner's own note on who it is. */
  note: string | null;
  invitedAt: string;
  /** Its subscription's paid period's end, while one is on: when it renews, or (cancelled) ends. */
  periodEnd: string | null;
  /** When the owner ended its access, and when that access ends (then, or at the period's end); null while they haven't. */
  endedAt: string | null;
  endsAt: string | null;
  /** Absent from a backend before limits. */
  limits?: AccountLimits;
}

/** POST /admin/business: the owner's alone. */
export interface InviteBusiness {
  email: string;
  /** The monthly price, in US cents: 100 or more. */
  priceCents: number;
  note?: string;
  /** Its people and computers; none for as they are. */
  limits?: LimitSettings;
}

/** POST /admin/business's answer: `invited` when the account was made now, with `temporaryPassword`, answered this once. */
export interface BusinessInvited {
  business: BusinessAccount;
  invited: boolean;
  temporaryPassword?: string;
}

/** GET /admin/business. */
export interface BusinessList {
  business: BusinessAccount[];
  /** A new Business account's limits with none set: absent from a backend before limits. */
  defaults?: { maxProfiles: number | null; maxDevices: number | null };
}

/** POST /admin/business/{userId}/price, and POST /admin/business/{userId}/end's answer. */
export interface BusinessChanged {
  business: BusinessAccount;
}

/** An account's state as the owner's Admin panels say it: its own, NEW before it accepted the terms, INVITED to a Business it hasn't subscribed to. */
export type CustomerState = "NEW" | "TRIAL" | "ACTIVE" | "PAST_DUE" | "CANCELLED" | "INVITED" | "EXPIRED" | "DISABLED" | "TESTER" | "OWNER";

/** What an account is on, as the owner's Admin panels say it. */
export type CustomerPlan = "trial" | "pro" | "run" | "business" | "tester" | "owner" | "none";

/** GET /admin/overview: the owner's alone. */
export interface AdminOverview {
  accounts: { total: number; byState: Partial<Record<CustomerState, number>>; byPlan: Partial<Record<CustomerPlan, number>> };
  /** New accounts a day, the last 30 days (UTC), oldest first. */
  newAccounts: { day: string; count: number }[];
  revenue: {
    monthlyCents: number;
    pro: { subscriptions: number; monthlyCents: number };
    business: { subscriptions: number; monthlyCents: number };
    run: { month: string; charges: number; chargedCents: number };
    /** Whether the subscriptions' amounts are Stripe's, or the backend's own prices (Stripe unreachable). */
    amountsFrom: "stripe" | "backend";
  };
}

/** GET /admin/runs: the owner's alone. */
export interface AdminRuns {
  days: { day: string; runStarted: number; runRetries: number; runCharged: number; trialSignups: number }[];
  totals: { runStarted: number; runRetries: number; runCharged: number; chargedCents: number; refunded: number; declined: number; trialSignups: number };
}

/** POST /site-outcomes: a run's sites, as each ended (src/main/siteOutcomes.ts). */
export interface SiteOutcomesBody {
  app: { version: string; platform: "darwin" | "win32" | "linux" };
  test: boolean;
  outcomes: { siteId: string; catalog: string | null; kind: SiteOutcomeKind; category?: SiteProblem; reason?: string }[];
}

/** Its answer: how many were taken. */
export interface SiteOutcomesTaken {
  accepted: number;
}

/** GET /admin/runs?view=sites: the owner's alone. */
export interface AdminSiteProblems {
  test: boolean;
  since: string;
  days: number;
  totals: SiteOutcomeCounts & { sites: number };
  sites: {
    siteId: string;
    week: SiteOutcomeCounts;
    recent: SiteOutcomeCounts;
    usual: SiteOutcomeCounts;
    recentRate: number | null;
    usualRate: number | null;
    changed: boolean;
    categories: { category: SiteProblem; count: number }[];
    samples: { at: string; kind: SiteOutcomeKind; category: SiteProblem; reason: string | null; appVersion: string; platform: string; catalog: string | null }[];
    lastProblemAt: string | null;
    lastCatalog: string | null;
  }[];
}

/** An account, as GET /admin/customers lists it. */
export interface Customer {
  userId: string;
  email: string | null;
  createdAt: string | null;
  signedIn: boolean;
  state: CustomerState;
  plan: CustomerPlan;
  computers: number;
  lastSeenAt: string | null;
  /** Absent from a backend before limits. */
  limits?: AccountLimits;
}

/** GET /admin/customers. */
export interface CustomerList {
  customers: Customer[];
}

/** Where a site customers asked for stands, as the owner sets it. */
export type SiteRequestStatus = "new" | "planned" | "added" | "declined";

/** A site customers asked for, by its domain, as GET /admin/site-requests lists it. */
export interface SiteRequestDomain {
  domain: string;
  name: string;
  status: SiteRequestStatus;
  /** How many accounts asked for it. */
  count: number;
  firstAt: string;
  lastAt: string;
  statusChangedAt: string | null;
  requests?: { userId: string; email: string | null; name: string; url: string; note: string | null; at: string }[];
}

/** GET /admin/site-requests. */
export interface SiteRequestList {
  domains: SiteRequestDomain[];
}

/** POST /admin/site-requests/{domain}'s answer. */
export interface SiteRequestChanged {
  domain: SiteRequestDomain;
}

/** POST /site-requests: any account that may use the app. */
export interface SuggestSite {
  name: string;
  url: string;
  note?: string;
}

/** POST /site-requests's answer: the request kept, whether the account asked for the domain before, and how many it may still make today. */
export interface SiteSuggested {
  request: { name: string; url: string; domain: string; note: string | null; at: string };
  again: boolean;
  left: number;
}

/** POST /reports and POST /reports/signed-out's answer: the report kept. */
export interface ReportSent {
  report: { reportId: string; at: string };
}

/** A report as GET /admin/reports lists it. */
export interface ReportListed {
  reportId: string;
  at: string;
  userId: string | null;
  /** From the user pool; null for one sent signed out, or by an account no longer in it. */
  email: string | null;
  installationId: string | null;
  version: string;
  environment: string | null;
  platform: string;
  os: string | null;
  note: string | null;
  bytes: number;
  logs: string[];
}

/** GET /admin/reports: the owner's alone, newest first. */
export interface ReportList {
  reports: ReportListed[];
}

/** GET /admin/reports/{reportId}: a report whole, as the app sent it, with who and when. */
export interface ReportWhole {
  report: {
    reportId: string;
    at: string;
    received: string | null;
    userId: string | null;
    installationId: string | null;
    note: string | null;
    app: { version: string; environment: string | null; build: string | null; platform: string; arch: string | null; os: string | null };
    logs: { name: string; text: string; truncated: boolean }[];
  };
}

/** One version of the account's backup (GET /backup/versions): the newest is `latest`. */
export interface BackupVersion {
  versionId: string;
  /** S3's ETag, quoted: what an upload names in `ifMatch` to replace this version. */
  etag: string;
  size: number;
  updatedAt: string;
  latest: boolean;
}

/** A version with a link to download it, for a few minutes (GET /backup, GET /backup/versions/{versionId}). */
export interface BackupLinked extends BackupVersion {
  url: string;
  expiresAt: string;
}

/** GET /backup. */
export interface BackupLatest {
  backup: BackupLinked | null;
  maxBytes: number;
}

/** GET /backup/versions. */
export interface BackupVersions {
  versions: BackupVersion[];
  maxBytes: number;
}

/** GET /backup/versions/{versionId}. */
export interface BackupVersionLinked {
  backup: BackupLinked;
}

/** POST /backup/upload's body. */
export interface BackupUploadRequest {
  size: number;
  /** The bytes' SHA-256, base64. */
  sha256: string;
  /** The ETag of the version it replaces, or null for the first. */
  ifMatch: string | null;
}

/** POST /backup/upload: where to PUT the bytes, with which headers, until when. */
export interface BackupUpload {
  upload: { url: string; method: "PUT"; headers: Record<string, string>; expiresAt: string };
}

/** DELETE /backup. */
export interface BackupDeleted {
  deleted: number;
}

/** A phone paired with this computer, as GET /phone/pairs lists it. */
export interface PairedPhone {
  pairId: string;
  phone: { label?: string; platform?: string };
  pairedAt: string;
  /** Connected to the relay now. */
  online: boolean;
}

/** POST /phone/pairing's body: the computer's half of a pairing. */
export interface PairingStart {
  pairId: string;
  /** Its ECDH P-256 public key and its proof of the code, base64url (src/shared/phoneCrypto.ts). */
  key: string;
  proof: string;
}

/** GET /phone/pairing: the computer's offer, and the phone's answer once it came. */
export interface PairingState {
  pairing: { pairId: string; expiresAt: string; phone: { key: string; proof: string; label: string; platform: string; answeredAt: string } | null };
}

/** GET /phone/pairs. */
export interface PairedPhones {
  pairs: PairedPhone[];
  max: number;
}

/** POST /phone/relay/ticket: the relay's address with a one-time ticket, until when. */
export interface RelayTicket {
  relay: { url: string; expiresAt: string };
}
