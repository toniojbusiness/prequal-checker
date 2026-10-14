import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { settled } from "../lib/deviceRoutes.ts";
import { json, route, timestamp } from "../lib/http.ts";
import { noTester, ownerRoute, testerDeps, type TesterRouteOptions, testerView } from "../lib/testers.ts";

/** A Cognito user id: a UUID. */
const USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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
          const { tester } = await table.record(target);
          if (!tester) return noTester();
          const view = async (grant: typeof tester) => testerView({ ...grant, userId: target }, await directory.describe(target), at);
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

export const handler = cancelHandler(accountsFromEnvironment);
