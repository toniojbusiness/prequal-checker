import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import type { AccountItem, AccountRecord, Accounts } from "./accounts.ts";
import { type AccessReason, type AccountStatus, accountStatus, type StatusInput } from "./accountState.ts";
import { type Caller, signedIn, signedOutRefusal } from "./caller.ts";
import { deviceRefusal, removed, standingOf } from "./devices.ts";
import { json, type Response } from "./http.ts";
import { entitlementsIn, entitlementsOf, type Limits, NO_LIMITS, type PlanId, TESTER_ENTITLEMENTS } from "./plans.ts";
import { severalSessions, sessionRefusal } from "./session.ts";
import { CURRENT_TERMS } from "./terms.ts";

/** Whether the account may use the app, and why: GET /me's `account.access`, and what every route that does something checks. */
export interface Access {
  allowed: boolean;
  reason: AccessReason | "terms_required";
}

/**
 * The access decision for an account in `status`: until the current terms are accepted, none,
 * however the account was made (so a new version is asked for at the next sign-in); then its
 * state's (accountState.ts).
 */
export function accessOf(record: Pick<AccountRecord, "account">, status: AccountStatus): Access {
  if (record.account?.termsVersion !== CURRENT_TERMS) return { allowed: false, reason: "terms_required" };
  return status.access;
}

/**
 * Why an account may not use a route that does something (docs/api-contract.md, "Account checks"),
 * as the answer that says so, or null when it may: 403 terms_required with the version to accept,
 * 403 account_disabled, or 403 account_expired with the reason (its trial's sign-ups used, its paid
 * period over, unpaid past the grace, or no trial to be had).
 */
export function accountRefusal(record: StatusInput, now: Date): Response | null {
  const access = accessOf(record, accountStatus(record, now));
  if (access.allowed) return null;
  if (access.reason === "terms_required") return json(403, { error: "terms_required", current: CURRENT_TERMS });
  if (access.reason === "account_disabled") return json(403, { error: "account_disabled" });
  return json(403, { error: "account_expired", reason: access.reason });
}

/** No plan, nothing allowed: what an account allowed in without one is given (a subscription's plan no rule knows). */
const NOTHING: Limits = { maxDevices: 0, maxProfiles: 0, swapsPer30Days: 0 };

/**
 * What an account in `status` may use: none of it limited for the owner's (roles.ts); otherwise its
 * plan's entitlements (the PLAN# item `planItem` reads, the account's own `overrides` over them),
 * a tester's its own (TESTER_ENTITLEMENTS, the overrides over them), a trial's its plan's; and nothing for an
 * account with no plan.
 */
export async function limitsOf(status: Pick<AccountStatus, "role" | "plan">, planItem: (plan: PlanId) => Promise<Record<string, unknown>>, overrides: Record<string, unknown> | null): Promise<Limits> {
  const plan = status.role === "owner" || status.role === "tester" ? null : status.plan;
  return limitsWith(status, plan ? await planItem(plan) : null, overrides);
}

/** limitsOf, with the plan's PLAN# item read already (`planItem`: null where none is needed, or the code's defaults are to be used). */
export function limitsWith(status: Pick<AccountStatus, "role" | "plan">, planItem: Record<string, unknown> | null, overrides: Record<string, unknown> | null): Limits {
  if (status.role === "owner") return NO_LIMITS;
  const plan = status.plan;
  if (!plan) return NOTHING;
  if (status.role === "tester") return { ...TESTER_ENTITLEMENTS, ...entitlementsIn(overrides) };
  return entitlementsOf(plan, planItem, overrides);
}

export interface CheckOptions {
  /**
   * What the route needs of the asking installation (docs/api-contract.md, "active device"): an
   * ACTIVE device, by default, or any: the device routes, through which a computer becomes one.
   * Either way a sign-in whose device was removed is refused (403 device_removed): it is signed out.
   */
  device?: "active" | "any";
  /**
   * Whether the route needs the asking installation to hold the account's session (docs/api-contract.md,
   * "session"): by default, every route that needs an active device does (403 session_required, or
   * 409 session_taken_over where another computer took it from this one). The device routes and the
   * lease's own don't.
   */
  session?: boolean;
  /** The server's clock. */
  now?: () => Date;
}

/**
 * A route that does something: `work`, for a signed-in caller whose account passes the checks at
 * the server's time, with the account's items read for it in one query: first that this sign-in's
 * device wasn't removed (403 device_removed), then the account's (accountRefusal), then that the
 * installation is an ACTIVE device of the account (deviceRefusal), unless the route takes any, and
 * then that it holds the account's session (sessionRefusal), unless the route doesn't need it or
 * the account's computers each hold their own (OneProfile Business, severalSessions).
 * Every route but /health, /me, /terms, the billing routes (billingRefusal), DELETE /sessions/lease
 * and the payment webhook is one, so none can be used before
 * the terms are accepted, by an account that is disabled or expired, from a computer that isn't
 * one of its devices, or (but the device and lease routes) from one that doesn't hold the session.
 * The owner's account (the caller's token's group, roles.ts) passes the
 * account's checks whatever its plan, but still needs the terms, an active device and the session. `limits` is
 * what the account may use (limitsOf), read once if asked.
 */
export function checkedAccount<E extends APIGatewayProxyEventV2WithJWTAuthorizer>(
  accounts: () => Accounts,
  work: (request: { event: E; caller: Caller; account: AccountItem; record: AccountRecord; status: AccountStatus; limits: () => Promise<Limits> }) => Response | Promise<Response>,
  options: CheckOptions = {},
) {
  const now = options.now ?? (() => new Date());
  return signedIn<E>(async ({ event, caller }) => {
    const table = accounts();
    const record = await table.record(caller.userId);
    const at = now();
    const signedOut = signedOutRefusal(record.account, caller);
    if (signedOut) return signedOut;
    if (standingOf(record, caller) === "REMOVED") return removed();
    const subject = { ...record, owner: caller.owner };
    const status = accountStatus(subject, at);
    const needsSession = (options.session ?? options.device !== "any") && !severalSessions(status);
    const refusal = accountRefusal(subject, at) ?? (options.device === "any" ? null : deviceRefusal(record, caller)) ?? (needsSession ? sessionRefusal(record, caller, at) : null);
    if (refusal) return refusal;
    let limits: Promise<Limits> | undefined;
    return work({ event, caller, account: record.account as AccountItem, record, status, limits: () => (limits ??= limitsOf(status, (plan) => table.plan(plan), record.entitlements)) });
  });
}
