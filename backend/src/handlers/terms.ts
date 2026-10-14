import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { signedIn } from "../lib/caller.ts";
import { json, jsonBody, route, timestamp } from "../lib/http.ts";
import { CURRENT_TERMS } from "../lib/terms.ts";

/**
 * POST /terms {version}, behind the API's Cognito JWT authorizer: the caller accepts the terms of
 * service and privacy policy of `version`, which must be the current one. The backend keeps the
 * acceptance with its own time, the installation and the network it came from (docs/api-contract.md).
 * Accepting a version again changes nothing and answers as the first time.
 */
export function termsHandler(accounts: () => Accounts, now: () => Date = () => new Date()) {
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    signedIn(async ({ event, caller }) => {
      const version = jsonBody(event)?.version;
      if (typeof version !== "string") return json(400, { error: "bad_request", message: 'The body is {"version": "<the terms version accepted>"}' });
      if (version !== CURRENT_TERMS) return json(400, { error: "terms_version_unknown", current: CURRENT_TERMS });
      const acceptedAt = await accounts().acceptTerms(caller.userId, { version, at: timestamp(now()), installationId: caller.installationId, network: caller.network });
      return json(200, { terms: { current: CURRENT_TERMS, accepted: version, acceptedAt } });
    }),
  );
}

export const handler = termsHandler(accountsFromEnvironment);
