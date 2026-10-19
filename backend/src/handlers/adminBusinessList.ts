import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { businessView } from "../lib/business.ts";
import { businessDeps, type BusinessRouteOptions } from "../lib/businessRoutes.ts";
import { json, route } from "../lib/http.ts";
import { defaultsOf, limitsOfAccount } from "../lib/limits.ts";
import { BUSINESS_PLAN } from "../lib/plans.ts";
import { ownerRoute } from "../lib/testers.ts";

/**
 * GET /admin/business (docs/api-contract.md), the owner's alone: every account the owner invited to
 * OneProfile Business, newest invitation first, invited, active, past due or cancelled, each with
 * its price and note, its email from the user pool (the table keeps none), whether it has signed in
 * yet, its subscription's paid period as the table has it, and its limits; and a new account's
 * limits with none set.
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
        const business = await Promise.all(
          invites.map(async (invite) => {
            const record = await table.record(invite.userId);
            return businessView(invite, record.subscription, await directory.describe(invite.userId), at, await limitsOfAccount(table, record, at));
          }),
        );
        business.sort((a, b) => b.invitedAt.localeCompare(a.invitedAt) || a.userId.localeCompare(b.userId));
        // A new account's limits with none set, for the invite's "Plan default".
        return json(200, { business, defaults: defaultsOf("business", await table.planItem(BUSINESS_PLAN)) });
      },
      { now, log },
    ),
  );
}

export const handler = listHandler(accountsFromEnvironment);
