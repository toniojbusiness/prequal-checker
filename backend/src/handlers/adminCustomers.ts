import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { customersOf, type DashboardOptions, everythingFromEnvironment } from "../lib/dashboard.ts";
import { json, route } from "../lib/http.ts";
import { log as defaultLog } from "../lib/log.ts";
import { peopleFromEnvironment } from "../lib/people.ts";
import { ownerRoute } from "../lib/testers.ts";

/**
 * GET /admin/customers (docs/api-contract.md), the owner's alone: every account in the user pool,
 * newest first, with its email and when it signed up (the user pool's), and its state, plan and
 * computers as its own requests have them (dashboard.ts), from one read of the table.
 */
export function customersHandler(accounts: () => Accounts, options: DashboardOptions = {}) {
  const now = options.now ?? (() => new Date());
  const everything = options.everything ?? everythingFromEnvironment;
  const people = options.people ?? (() => peopleFromEnvironment());
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(
      accounts,
      async () => {
        const [snapshot, listed, owners] = await Promise.all([everything().snapshot(), people().list(), people().owners()]);
        return json(200, { customers: customersOf(snapshot, listed, owners, now()) });
      },
      { now, log },
    ),
  );
}

export const handler = customersHandler(accountsFromEnvironment);
