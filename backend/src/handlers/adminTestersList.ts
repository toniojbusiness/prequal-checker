import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, route } from "../lib/http.ts";
import { defaultsOf, limitsOfAccount } from "../lib/limits.ts";
import { ownerRoute, testerDeps, type TesterRouteOptions, testerView } from "../lib/testers.ts";

/**
 * GET /admin/testers (docs/api-contract.md), the owner's alone: every tester the owner made, newest
 * grant first, running, ended or cancelled, each with its email from the user pool (the table keeps
 * none), whether it has signed in yet, and its limits; and a new tester's limits with none set.
 */
export function listHandler(accounts: () => Accounts, options: TesterRouteOptions = {}) {
  const { now, directory, log } = testerDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(
      accounts,
      async () => {
        const at = now();
        const table = accounts();
        const grants = await table.testers();
        const testers = await Promise.all(grants.map(async (grant) => testerView(grant, await directory.describe(grant.userId), at, await limitsOfAccount(table, await table.record(grant.userId), at))));
        testers.sort((a, b) => b.grantedAt.localeCompare(a.grantedAt) || a.userId.localeCompare(b.userId));
        // A new tester's limits with none set, for the invite's "Plan default".
        return json(200, { testers, defaults: defaultsOf("tester", null) });
      },
      { now, log },
    ),
  );
}

export const handler = listHandler(accountsFromEnvironment);
