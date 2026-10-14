/**
 * The API's requests and answers, as docs/api-contract.md defines them: the one place the app's
 * services take their shapes from. Answers only ever gain fields, so every field a phase adds
 * later is optional here, and a service reads only what it knows.
 */

/** An account's state, as the backend works it out (docs/aws-architecture.md, "Account states"). */
export const ACCOUNT_STATES = ["TRIAL", "ACTIVE", "PAST_DUE", "CANCELLED", "EXPIRED", "DISABLED"] as const;
export type AccountState = (typeof ACCOUNT_STATES)[number];

export const PLANS = ["starter", "pro"] as const;
export type Plan = (typeof PLANS)[number];

/**
 * Why the account may use the app, or may not: GET /me's `account.access.reason`, and an
 * `account_expired` refusal's `reason`. New reasons may come: one the app doesn't know is shown as
 * the state alone.
 */
export type AccessReason =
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

/** What a plan allows. */
export interface Entitlements {
  maxDevices: number;
  maxProfiles: number;
  swapsPer30Days: number;
  trialHours: number;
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
  | "profile_limit_reached"
  | "signature_invalid"
  | "catalog_unavailable"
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

/** GET /me: `userId` (Phase 1), `terms` (3), `account` and `entitlements` (4), `device` and `profiles` (5); `session` comes with step 9. */
export interface Me {
  userId: string;
  account?: {
    state: AccountState;
    plan: Plan | null;
    access: { allowed: boolean; reason: AccessReason };
    trial: { plan: Plan | null; startedAt: string; endsAt: string; remainingSeconds: number } | null;
    subscription: { status: string; plan: Plan | null; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean; graceEndsAt: string | null } | null;
  };
  terms?: { current: string; accepted: string | null };
  /** What the account's plan allows it; null with no plan. */
  entitlements?: Entitlements | null;
  /** The installation named by X-Installation-Id, for this sign-in: REMOVED means it is signed out. */
  device?: { status: DeviceStatus | "UNREGISTERED"; swapsLeft: number };
  session?: { state: "HELD" | "HELD_ELSEWHERE" | "NONE"; leaseUntil?: string };
  profiles?: { used: number; max: number; salt: string };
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

/** GET /devices. */
export interface DeviceList {
  devices: Device[];
  limits: { maxDevices: number; used?: number; swapsPer30Days: number; swapsLeft: number; nextSwapAt?: string | null };
}

/** DELETE /devices/{installationId}. */
export interface DeviceRemoved {
  device: Device;
  swapsLeft: number;
}

/** POST /sessions/lease: taken (no `sessionId` sent) or renewed. */
export interface Lease {
  session: { sessionId: string; leaseUntil: string; renewEverySeconds: number };
}

/** A 409 session_in_use's body: who holds the session. */
export interface SessionInUse extends ErrorBody {
  heldBy: { label?: string; platform?: string; since: string };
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

/** POST /profiles/claim. */
export interface ProfileClaimed {
  profile: { new: boolean };
  profiles: { used: number; max: number };
}
