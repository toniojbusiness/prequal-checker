import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { type DashboardOptions, everythingFromEnvironment, overviewOf } from "../lib/dashboard.ts";
import { json, route } from "../lib/http.ts";
import { log as defaultLog } from "../lib/log.ts";
import { peopleFromEnvironment } from "../lib/people.ts";
import { billedFromEnvironment } from "../lib/stripe.ts";
import { ownerRoute } from "../lib/testers.ts";

/**
 * GET /admin/overview (docs/api-contract.md), the owner's alone: how many accounts there are, by
 * state and by plan; the new ones a day for the last 30 days; and the monthly recurring revenue of
 * the Pro and Business subscriptions paid now, each one's amount Stripe's (or, Stripe unreachable,
 * the backend's own prices: `amountsFrom`), with OneProfile Run's charges this month from the
 * backend's run records (dashboard.ts).
 */
export function overviewHandler(accounts: () => Accounts, options: DashboardOptions = {}) {
  const now = options.now ?? (() => new Date());
  const everything = options.everything ?? everythingFromEnvironment;
  const people = options.people ?? (() => peopleFromEnvironment());
  const billed = options.billed ?? billedFromEnvironment;
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(
      accounts,
      async () => {
        const amounts = billed()
          .monthlyAmounts()
          .catch((err: unknown) => {
            log.warn("stripe subscriptions not read", { error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
            return null;
          });
        const [snapshot, listed, owners, billing] = await Promise.all([everything().snapshot(), people().list(), people().owners(), amounts]);
        return json(200, overviewOf(snapshot, listed, owners, billing, now()));
      },
      { now, log },
    ),
  );
}

export const handler = overviewHandler(accountsFromEnvironment);
