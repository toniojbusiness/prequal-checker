import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import type { AccountItem, AccountRecord, Accounts } from "./accounts.ts";
import { type AccessReason, type AccountStatus, accountStatus } from "./accountState.ts";
import { type Caller, signedIn } from "./caller.ts";
import { json, type Response } from "./http.ts";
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
 * 403 account_disabled, or 403 account_expired with the reason (its trial or paid period over,
 * unpaid past the grace, or no trial to be had).
 */
export function accountRefusal(record: Pick<AccountRecord, "account" | "trial" | "subscription">, now: Date): Response | null {
  const access = accessOf(record, accountStatus(record, now));
  if (access.allowed) return null;
  if (access.reason === "terms_required") return json(403, { error: "terms_required", current: CURRENT_TERMS });
  if (access.reason === "account_disabled") return json(403, { error: "account_disabled" });
  return json(403, { error: "account_expired", reason: access.reason });
}

/**
 * A route that does something: `work`, for a signed-in caller whose account passes the checks
 * (accountRefusal) at the server's time, with the account's items read for it in one query. Every
 * route but /health, /me, /terms and the payment webhook is one, so none can be used before the
 * terms are accepted, or by an account that is disabled or expired.
 */
export function checkedAccount<E extends APIGatewayProxyEventV2WithJWTAuthorizer>(
  accounts: () => Accounts,
  work: (request: { event: E; caller: Caller; account: AccountItem; record: AccountRecord; status: AccountStatus }) => Response | Promise<Response>,
  now: () => Date = () => new Date(),
) {
  return signedIn<E>(async ({ event, caller }) => {
    const record = await accounts().record(caller.userId);
    const at = now();
    return accountRefusal(record, at) ?? work({ event, caller, account: record.account as AccountItem, record, status: accountStatus(record, at) });
  });
}
