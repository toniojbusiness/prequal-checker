import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import type { AccountItem, Accounts } from "./accounts.ts";
import { type Caller, signedIn } from "./caller.ts";
import { json, type Response } from "./http.ts";
import { CURRENT_TERMS } from "./terms.ts";

/**
 * Why an account may not use a route that does something (docs/api-contract.md, "Account checks"),
 * as the answer that says so, or null when it may. Until the current terms are accepted, that is
 * 403 terms_required with the version to accept, however the account was made, so a new version
 * is asked for at the next sign-in. The account's state (disabled, expired, under review) joins it
 * with the trials and plans.
 */
export function accountRefusal(account: AccountItem | null): Response | null {
  if (account?.termsVersion !== CURRENT_TERMS) return json(403, { error: "terms_required", current: CURRENT_TERMS });
  return null;
}

/**
 * A route that does something: `work`, for a signed-in caller whose account passes the checks
 * (accountRefusal), with the account read for it. Every route but /health, /me, /terms and the
 * payment webhook is one, so none can be used before the terms are accepted.
 */
export function checkedAccount<E extends APIGatewayProxyEventV2WithJWTAuthorizer>(accounts: () => Accounts, work: (request: { event: E; caller: Caller; account: AccountItem }) => Response | Promise<Response>) {
  return signedIn<E>(async ({ event, caller }) => {
    const account = await accounts().account(caller.userId);
    return accountRefusal(account) ?? work({ event, caller, account: account as AccountItem });
  });
}
