import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { USER_ID } from "../lib/caller.ts";
import { settled } from "../lib/deviceRoutes.ts";
import { json, route, timestamp } from "../lib/http.ts";
import { LIMITS_ROUTE, limitsHandler } from "../lib/limitsRoute.ts";
import { limitsOfAccount } from "../lib/limits.ts";
import { noTester, ownerRoute, testerDeps, type TesterRouteOptions, testerView } from "../lib/testers.ts";

/**
 * DELETE /admin/testers/{userId} (docs/api-contract.md), the owner's alone: cancels a tester's
 * grant, and records it (who, when). Its access ends at its next request, which the account checks
 * refuse (403 account_expired, tester_ended); the account stays, signed in, to say why. Cancelling
 * one cancelled before answers as the first time, recording nothing.
 */
export function cancelHandler(accounts: () => Accounts, options: TesterRouteOptions = {}) {
  const { now, directory, log } = testerDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(
      accounts,
      async ({ event, caller }) => {
        const target = event.pathParameters?.userId?.toLowerCase();
        if (!target || !USER_ID.test(target)) return noTester();
        const table = accounts();
        return settled(async () => {
          const at = now();
          const record = await table.record(target);
          const { tester } = record;
          if (!tester) return noTester();
          const view = async (grant: typeof tester) => testerView({ ...grant, userId: target }, await directory.describe(target), at, await limitsOfAccount(table, { ...record, tester: grant }, at));
          if (tester.cancelledAt) return json(200, { tester: await view(tester) });
          const stamp = timestamp(at);
          if ((await table.cancelTester(target, { at: stamp, by: caller.userId }, { at: stamp, actor: caller.userId, action: "tester.cancel", target })) === "conflict") return "conflict";
          log.info("tester cancelled", {});
          return json(200, { tester: await view({ ...tester, cancelledAt: stamp, cancelledBy: caller.userId }) });
        });
      },
      { now, log },
    ),
  );
}

/** This function serves POST /admin/accounts/{userId}/limits too (limitsRoute.ts), with the grants both need. */
const cancel = cancelHandler(accountsFromEnvironment);
const limits = limitsHandler(accountsFromEnvironment);
export const handler = (event: APIGatewayProxyEventV2WithJWTAuthorizer) => (event.requestContext.routeKey === LIMITS_ROUTE ? limits(event) : cancel(event));
