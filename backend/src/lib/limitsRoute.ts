import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import type { Accounts } from "./accounts.ts";
import { USER_ID } from "./caller.ts";
import { json, jsonBody, route, timestamp } from "./http.ts";
import { audited, limitSettingsOf, limitsOfAccount } from "./limits.ts";
import { ownerRoute, testerDeps, type TesterRouteOptions } from "./testers.ts";

/** The route, which the testers' DELETE's function serves too (adminTestersCancel.ts): the stack's resources are few (docs/deployment.md). */
export const LIMITS_ROUTE = "POST /admin/accounts/{userId}/limits";

/** What the body is: both limits, each a number, null or "plan". */
export const LIMITS_BODY = 'The body is {"maxProfiles": <1 to 999> | null | "plan", "maxDevices": <1 to 999> | null | "plan"}: null for any number, "plan" for the plan\'s';

/**
 * POST /admin/accounts/{userId}/limits {maxProfiles, maxDevices} (docs/api-contract.md), the owner's
 * alone: sets how many people's profiles, and how many computers, the account may have
 * (docs/profile-limits.md), over its plan's (or a tester's own), in its ENTITLEMENTS item, which
 * every one of its requests reads: a number, null for any number, or "plan" to remove the override.
 * Any account in the user pool but the owner's own (400 limits_owner, as it has none): a tester's,
 * a Business account's or a customer's on any plan. A limit lowered below what the account has
 * keeps every person and computer it has usable, and lets no new one in until it is under the
 * limit. The change and its record (who, what, when) are written together; the answer is the
 * account's limits after it.
 */
export function limitsHandler(accounts: () => Accounts, options: TesterRouteOptions = {}) {
  const { now, directory, log } = testerDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(
      accounts,
      async ({ event, caller }) => {
        const target = event.pathParameters?.userId?.toLowerCase();
        if (!target || !USER_ID.test(target)) return json(404, { error: "account_not_found" });
        const settings = limitSettingsOf(jsonBody(event));
        if (!settings) return json(400, { error: "bad_request", message: LIMITS_BODY });
        if (target === caller.userId) return json(400, { error: "limits_owner", message: "That's the owner's own account: it has no limits" });
        const user = await directory.describe(target);
        if (!user) return json(404, { error: "account_not_found" });

        const table = accounts();
        const at = now();
        const stamp = timestamp(at);
        await table.setLimits(target, { settings, at: stamp, by: caller.userId }, { at: stamp, actor: caller.userId, action: "limits.set", target, maxProfiles: audited(settings.maxProfiles), maxDevices: audited(settings.maxDevices) });
        const limits = await limitsOfAccount(table, await table.record(target), at);
        log.info("limits set", { maxProfiles: audited(settings.maxProfiles), maxDevices: audited(settings.maxDevices), over: (limits.maxProfiles !== null && limits.profiles > limits.maxProfiles) || (limits.maxDevices !== null && limits.computers > limits.maxDevices) });
        return json(200, { account: { userId: target, email: user.email, limits } });
      },
      { now, log },
    ),
  );
}

