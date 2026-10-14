import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, route } from "../lib/http.ts";
import { ownerRoute, testerDeps, type TesterRouteOptions, testerView } from "../lib/testers.ts";

/**
 * GET /admin/testers (docs/api-contract.md), the owner's alone: every tester the owner made, newest
 * grant first, running, ended or cancelled, each with its email from the user pool (the table keeps
 * none) and whether it has signed in yet.
 */
export function listHandler(accounts: () => Accounts, options: TesterRouteOptions = {}) {
  const { now, directory, log } = testerDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(
      accounts,
      async () => {
        const at = now();
        const grants = await accounts().testers();
        const testers = await Promise.all(grants.map(async (grant) => testerView(grant, await directory.describe(grant.userId), at)));
        testers.sort((a, b) => b.grantedAt.localeCompare(a.grantedAt) || a.userId.localeCompare(b.userId));
        return json(200, { testers });
      },
      { now, log },
    ),
  );
}

export const handler = listHandler(accountsFromEnvironment);
