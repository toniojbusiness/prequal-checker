import { randomUUID } from "node:crypto";
import type { AccountRecord, LeaseItem } from "./accounts.ts";
import type { AccountStatus } from "./accountState.ts";
import type { Caller } from "./caller.ts";
import { deviceOf } from "./devices.ts";
import { json, timestamp, type Response } from "./http.ts";
import { BUSINESS_PLAN } from "./plans.ts";

/**
 * The account's one session at a time (docs/aws-architecture.md, "Licensing and sharing", measure
 * 3): a lease one installation holds, renewed while the app runs, which runs out by itself when it
 * isn't (a closed or crashed app). Every process of the installation (the app, a spool runner,
 * command-line runs) shares it: it is the installation's, not a process's. Another of the
 * account's computers may take it over when its user asks; the one that held it is told so at its
 * next request. Pure: the same items and time always give the same answer; the handlers write what
 * these decide.
 *
 * OneProfile Business is the exception (severalSessions): each of its computers holds a session of
 * its own, all at once, so none is ever in use elsewhere, and none is written.
 */

/** How long a lease lasts unless renewed. */
export const LEASE_SECONDS = 300;
/** How often the app renews it: well within its length, so a late renewal or two doesn't lose it. */
export const RENEW_EVERY_SECONDS = 120;
/** How long a run-out lease is kept before the table's time to live tidies it away. */
const KEPT_SECONDS = 86_400;

/**
 * Whether the account's computers each hold a session of their own, all at once: OneProfile
 * Business's, while it may use the app. The one lease doesn't apply to it: every route that needs
 * the session takes any of its active devices, and POST /sessions/lease grants each its own.
 */
export function severalSessions(status: Pick<AccountStatus, "plan" | "access">): boolean {
  return status.plan === BUSINESS_PLAN && status.access.allowed;
}

/** A session of `installationId`'s own (severalSessions), from `now` for LEASE_SECONDS: the holding it renews (`sessionId`), or a new one. Never written. */
export function ownLease(installationId: string, sessionId: string | undefined, now: Date): LeaseItem {
  const until = new Date(now.getTime() + LEASE_SECONDS * 1000);
  return { installationId, sessionId: sessionId ?? randomUUID(), acquiredAt: timestamp(now), renewedAt: timestamp(now), leaseUntil: timestamp(until), expiresAt: Math.floor(until.getTime() / 1000) + KEPT_SECONDS };
}

/** Where the session stands for the asking installation: held by it, by another (until its lease runs out), or by none. */
export type SessionState = "HELD" | "HELD_ELSEWHERE" | "NONE";

/** The lease, if one is held at `now`: `leaseUntil` still ahead. */
export function heldLease(record: Pick<AccountRecord, "lease">, now: Date): LeaseItem | null {
  const lease = record.lease;
  return lease && typeof lease.leaseUntil === "string" && Date.parse(lease.leaseUntil) > now.getTime() ? lease : null;
}

/** Where the session stands for `caller`'s installation at `now`. */
export function sessionState(record: Pick<AccountRecord, "lease">, caller: Pick<Caller, "installationId">, now: Date): SessionState {
  const held = heldLease(record, now);
  if (!held) return "NONE";
  return caller.installationId && held.installationId === caller.installationId ? "HELD" : "HELD_ELSEWHERE";
}

/** Whether the session held now was taken over from `caller`'s installation: it is told so, rather than that the session is in use. */
export function takenOverFrom(record: Pick<AccountRecord, "lease">, caller: Pick<Caller, "installationId">, now: Date): boolean {
  const held = heldLease(record, now);
  return !!held && !!caller.installationId && held.installationId !== caller.installationId && held.takenOverFrom === caller.installationId;
}

/** The computer holding the lease, as the answers name it: its name and platform as it registered, when it took the session, and when it was last seen. */
export function holder(record: Pick<AccountRecord, "devices">, lease: LeaseItem) {
  const device = deviceOf(record, lease.installationId);
  return {
    ...(device?.label ? { label: device.label } : {}),
    ...(device?.platform ? { platform: device.platform } : {}),
    since: lease.acquiredAt,
    lastSeenAt: lease.renewedAt,
  };
}

/**
 * The lease `installationId` holds from `now` for LEASE_SECONDS: the one it holds, renewed (its
 * holding and when it took it kept, and whom it took it over from), or a new holding.
 */
export function leaseFor(record: Pick<AccountRecord, "lease">, installationId: string, now: Date): LeaseItem {
  const until = new Date(now.getTime() + LEASE_SECONDS * 1000);
  const times = { renewedAt: timestamp(now), leaseUntil: timestamp(until), expiresAt: Math.floor(until.getTime() / 1000) + KEPT_SECONDS };
  const held = heldLease(record, now);
  if (held && held.installationId === installationId) return { ...held, ...times };
  return { installationId, sessionId: randomUUID(), acquiredAt: timestamp(now), ...times };
}

/** The lease as POST /sessions/lease answers it. */
export function leaseView(lease: LeaseItem) {
  return { session: { sessionId: lease.sessionId, leaseUntil: lease.leaseUntil, renewEverySeconds: RENEW_EVERY_SECONDS } };
}

/**
 * Why `caller` may not use a route that needs the session (docs/api-contract.md, "session"), as the
 * answer that says so, or null when its installation holds it: 409 session_taken_over, with who took
 * it and when, where another computer took it from this one; 403
 * session_required otherwise (none holds it, or another computer does), which the app answers by
 * taking it (POST /sessions/lease).
 */
export function sessionRefusal(record: Pick<AccountRecord, "lease" | "devices">, caller: Pick<Caller, "installationId">, now: Date): Response | null {
  const state = sessionState(record, caller, now);
  if (state === "HELD") return null;
  if (takenOverFrom(record, caller, now)) return takenOver(record, record.lease as LeaseItem);
  return json(403, { error: "session_required", message: "This computer doesn't hold the account's session: take it with POST /sessions/lease" });
}

/** 409 session_taken_over: another computer took the session from this one. */
export function takenOver(record: Pick<AccountRecord, "devices">, lease: LeaseItem): Response {
  const { since: _, lastSeenAt: __, ...computer } = holder(record, lease);
  return json(409, { error: "session_taken_over", takenBy: { ...computer, at: lease.takenOverAt ?? lease.acquiredAt }, message: "Another computer took over the account's session" });
}

/** GET /me's `session`, for the asking installation (null without one): held, for an active device of an account whose computers each hold their own (`own`, severalSessions). */
export function sessionView(record: Pick<AccountRecord, "lease" | "devices">, caller: Pick<Caller, "installationId">, now: Date, own = false) {
  if (!caller.installationId) return null;
  if (own) return { state: "HELD" as const };
  const state = sessionState(record, caller, now);
  const lease = record.lease as LeaseItem;
  if (state === "HELD") return { state, leaseUntil: lease.leaseUntil };
  if (state === "HELD_ELSEWHERE") return { state, heldBy: holder(record, lease), ...(takenOverFrom(record, caller, now) ? { takenOver: true } : {}) };
  return { state };
}
