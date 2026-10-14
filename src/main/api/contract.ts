/**
 * The API's requests and answers, as docs/api-contract.md defines them: the one place the app's
 * services take their shapes from. Answers only ever gain fields, so every field a phase adds
 * later is optional here, and a service reads only what it knows.
 */

/** An account's state, as the backend works it out (docs/aws-architecture.md, "Account states"): OWNER and TESTER are the owner's and a tester's (step 7b). */
export const ACCOUNT_STATES = ["TRIAL", "ACTIVE", "PAST_DUE", "CANCELLED", "EXPIRED", "DISABLED", "OWNER", "TESTER"] as const;
export type AccountState = (typeof ACCOUNT_STATES)[number];

export const PLANS = ["starter", "pro"] as const;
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
  | "subscription_ended";

/** What a plan allows; null for no limit at all, as the owner's account has. */
export interface Entitlements {
  maxDevices: number | null;
  maxProfiles: number | null;
  swapsPer30Days: number | null;
  trialHours: number | null;
}

/** An error's body: `{ "error": "device_limit_reached", ... }`. */
export interface ErrorBody {
  error: ErrorCode;
  message?: string;
}

export type ErrorCode =
  | "bad_request"
  | "unauthorized"
  | "access_token_required"
  | "terms_required"
  | "terms_version_unknown"
  | "account_disabled"
  | "account_expired"
  | "review_required"
  | "device_unregistered"
  | "device_pending"
  | "device_removed"
  | "device_not_found"
  | "device_limit_reached"
  | "swap_limit_reached"
  | "code_invalid"
  | "code_expired"
  | "code_attempts_exceeded"
  | "code_rate_limited"
  | "code_not_sent"
  | "email_unverified"
  | "session_required"
  | "session_in_use"
  | "session_lost"
  | "session_taken_over"
  | "profile_limit_reached"
  | "owner_required"
  | "tester_not_found"
  | "tester_end_past"
  | "tester_email_invalid"
  | "tester_is_owner"
  | "signature_invalid"
  | "catalog_unavailable"
  | "billing_exempt"
  | "no_billing_account"
  | "internal_error";

/** GET /health. */
export interface Health {
  status: "ok";
  environment: string;
  version: string;
}

export type DeviceStatus = "PENDING" | "ACTIVE" | "REMOVED";

export interface Device {
  installationId: string;
  status: DeviceStatus;
  label?: string;
  platform?: string;
  appVersion?: string;
  registeredAt?: string;
  lastSeenAt?: string;
  removedAt?: string;
  /** Whether it is the installation that asked. */
  current?: boolean;
}

/** How the owner's grant of tester access stands: running, past its end, or cancelled. */
export type TesterState = "ACTIVE" | "ENDED" | "CANCELLED";

/** GET /me: `userId` (Phase 1), `terms` (3), `account` and `entitlements` (4), `device` and `profiles` (5), `account.role` and `account.tester` (7b), `session` (step 9). */
export interface Me {
  userId: string;
  account?: {
    state: AccountState;
    plan: Plan | null;
    access: { allowed: boolean; reason: AccessReason };
    trial: { plan: Plan | null; startedAt: string; endsAt: string; remainingSeconds: number } | null;
    subscription: { status: string; plan: Plan | null; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean; graceEndsAt: string | null } | null;
    /** The owner's account, or a tester's while its grant runs; null for a customer's. */
    role?: "owner" | "tester" | null;
    /** The owner's grant of tester access, running or over; null for an account never made one. */
    tester?: { state: TesterState; grantedAt: string; endsAt: string | null; cancelledAt: string | null } | null;
  };
  terms?: { current: string; accepted: string | null };
  /** What the account's plan allows it; null with no plan. */
  entitlements?: Entitlements | null;
  /** The installation named by X-Installation-Id, for this sign-in: REMOVED means it is signed out. */
  device?: { status: DeviceStatus | "UNREGISTERED"; swapsLeft: number | null };
  /** The installation named by X-Installation-Id and the account's session: held here, by another computer (taken over from this one, `takenOver`), or by none. */
  session?: { state: "HELD" | "HELD_ELSEWHERE" | "NONE"; leaseUntil?: string; heldBy?: SessionHolder; takenOver?: boolean };
  profiles?: { used: number; max: number | null; salt: string };
}

/** POST /terms. */
export interface TermsAccepted {
  terms: { current: string; accepted: string; acceptedAt: string };
}

/** POST /devices/register. */
export interface RegisterDevice {
  platform: string;
  appVersion: string;
  label?: string;
  /** The code emailed for a new installation, on the second call. */
  code?: string;
  /** Emails another code, in place of the one still open. */
  resend?: boolean;
}

/** POST /devices/register's answer: 202 with `codeSentTo` while the code is awaited, 200 once active. */
export interface DeviceRegistered {
  device: Device;
  codeSentTo?: string;
  /** When the code stops being accepted. */
  codeExpiresAt?: string;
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

/**
 * POST /sessions/lease: `{}` takes the session, `sessionId` renews it; `takeOver` asks for the code
 * that moves it here from another computer, and with `code` moves it; `resend` asks for another.
 */
export interface LeaseRequest {
  sessionId?: string;
  takeOver?: boolean;
  code?: string;
  resend?: boolean;
}

/** POST /sessions/lease: taken or renewed (200). */
export interface Lease {
  session: { sessionId: string; leaseUntil: string; renewEverySeconds: number };
}

/** POST /sessions/lease `{takeOver}`'s 202: the code emailed to move the session here, and who has it meanwhile. */
export interface TakeOverPending {
  takeOver: { codeSentTo?: string; codeExpiresAt: string };
  heldBy: SessionHolder;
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

/**
 * POST /billing/checkout's and POST /billing/portal's answer: Stripe's page to open in the browser,
 * Checkout to subscribe, or the customer portal (`opens`, for the checkout: an account with a
 * subscription on is sent to the portal, never sold a second one).
 */
export interface BillingLink {
  url: string;
  opens?: "checkout" | "portal";
}

/** POST /profiles/claim: `max` null for no limit (the owner's account). */
export interface ProfileClaimed {
  profile: { new: boolean };
  profiles: { used: number; max: number | null };
}

/** A tester, as the owner's routes answer it (GET, POST, DELETE /admin/testers). */
export interface Tester {
  userId: string;
  /** From the user pool; null for an account no longer in it. */
  email: string | null;
  state: TesterState;
  /** Whether it has signed in (chosen its own password), or still waits on its invite. */
  signedIn: boolean;
  grantedAt: string;
  endsAt: string | null;
  cancelledAt: string | null;
}

/** POST /admin/testers: the owner's alone. */
export interface InviteTester {
  email: string;
  /** When its access ends; none for until cancelled. */
  endsAt?: string;
}

/** POST /admin/testers's answer: `invited` when Cognito emailed a temporary password. */
export interface TesterGranted {
  tester: Tester;
  invited: boolean;
  /**
   * Where the environment's SES is in its sandbox (dev), the tester's address, which no code reaches
   * until it is verified there: "sent", SES emailed it the link; "verified", it is already; "failed",
   * SES couldn't be asked (inviting again asks again). None out of the sandbox.
   */
  addressApproval?: "sent" | "verified" | "failed";
}

/** GET /admin/testers. */
export interface TesterList {
  testers: Tester[];
}

/** DELETE /admin/testers/{userId}. */
export interface TesterCancelled {
  tester: Tester;
}
