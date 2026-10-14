/**
 * The API's requests and answers, as docs/api-contract.md defines them: the one place the app's
 * services take their shapes from. Answers only ever gain fields, so every field a phase adds
 * later is optional here, and a service reads only what it knows.
 */

/** An account's state, as the backend works it out (docs/aws-architecture.md, "Account states"). */
export const ACCOUNT_STATES = ["TRIAL", "ACTIVE", "PAST_DUE", "CANCELLED", "EXPIRED", "DISABLED"] as const;
export type AccountState = (typeof ACCOUNT_STATES)[number];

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
  | "session_required"
  | "session_in_use"
  | "session_lost"
  | "profile_limit_reached"
  | "signature_invalid"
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

/** GET /me. Today only `userId`; the rest comes with Phases 3 to 6. */
export interface Me {
  userId: string;
  account?: { status?: AccountState; plan?: string; trialEndsAt?: string | null; currentPeriodEnd?: string | null; reviewRequired?: boolean };
  terms?: { current: string; accepted: string | null };
  entitlements?: { maxDevices: number; maxProfiles: number; swapsPer30Days: number };
  /** The installation named by X-Installation-Id. */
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
}

/** POST /devices/register's answer: 202 with `codeSentTo` while the code is awaited, 200 once active. */
export interface DeviceRegistered {
  device: Device;
  codeSentTo?: string;
}

/** GET /devices. */
export interface DeviceList {
  devices: Device[];
  limits: { maxDevices: number; swapsPer30Days: number; swapsLeft: number };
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

/** GET /sites: the current site catalog, signed, for a device holding the session. */
export interface SiteCatalog {
  catalog: { version: string; sha256: string; size: number; signature: string; url: string; expiresAt: string };
}

/** POST /profiles/claim. */
export interface ProfileClaimed {
  profile: { new: boolean };
  profiles: { used: number; max: number };
}
