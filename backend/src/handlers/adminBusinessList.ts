import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { businessView } from "../lib/business.ts";
import { businessDeps, type BusinessRouteOptions } from "../lib/businessRoutes.ts";
import { json, route } from "../lib/http.ts";
import { ownerRoute } from "../lib/testers.ts";

/**
 * GET /admin/business (docs/api-contract.md), the owner's alone: every account the owner invited to
 * OneProfile Business, newest invitation first, invited, active, past due or cancelled, each with
 * its price and note, its email from the user pool (the table keeps none), whether it has signed in
 * yet, and its subscription's paid period as the table has it.
 */
export function listHandler(accounts: () => Accounts, options: BusinessRouteOptions = {}) {
  const { now, directory, log } = businessDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(
      accounts,
      async () => {
        const at = now();
        const table = accounts();
        const invites = await table.businesses();
        const business = await Promise.all(invites.map(async (invite) => businessView(invite, (await table.record(invite.userId)).subscription, await directory.describe(invite.userId), at)));
        business.sort((a, b) => b.invitedAt.localeCompare(a.invitedAt) || a.userId.localeCompare(b.userId));
        return json(200, { business });
      },
      { now, log },
    ),
  );
}

export const handler = listHandler(accountsFromEnvironment);
