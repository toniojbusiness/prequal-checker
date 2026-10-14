import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { signedIn } from "../lib/caller.ts";
import { json, route } from "../lib/http.ts";
import { termsOf } from "../lib/terms.ts";

/**
 * GET /me, behind the API's Cognito JWT authorizer: who the signed-in caller is, and their account
 * as far as the backend knows it yet: whether they accepted the current terms. It answers before
 * they have, so the app can ask for them; the account's state, trial and devices join it.
 */
export function meHandler(accounts: () => Accounts) {
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    signedIn(async ({ caller }) => {
      const account = await accounts().account(caller.userId);
      return json(200, { userId: caller.userId, terms: termsOf(account?.termsVersion) });
    }),
  );
}

export const handler = meHandler(accountsFromEnvironment);
