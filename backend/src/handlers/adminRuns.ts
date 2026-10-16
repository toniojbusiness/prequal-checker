import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { type DashboardOptions, everythingFromEnvironment, runsOf } from "../lib/dashboard.ts";
import { json, route } from "../lib/http.ts";
import { log as defaultLog } from "../lib/log.ts";
import { ownerRoute } from "../lib/testers.ts";

/**
 * GET /admin/runs (docs/api-contract.md), the owner's alone: what the backend records of runs, a
 * day at a time for the last 30 days: OneProfile Run's runs started, their retries and their
 * charges, and the trial's sign-ups taken (dashboard.ts). No other plan's runs are recorded, and no
 * site's outcome: those stay on the customer's computer.
 */
export function runsHandler(accounts: () => Accounts, options: Pick<DashboardOptions, "now" | "everything" | "log"> = {}) {
  const now = options.now ?? (() => new Date());
  const everything = options.everything ?? everythingFromEnvironment;
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(accounts, async () => json(200, runsOf(await everything().snapshot(), now())), { now, log }),
  );
}

export const handler = runsHandler(accountsFromEnvironment);
