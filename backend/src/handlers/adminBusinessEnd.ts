import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { businessRuns, businessSubscription, businessView } from "../lib/business.ts";
import { businessDeps, type BusinessRouteOptions, noBusiness, retire } from "../lib/businessRoutes.ts";
import { USER_ID } from "../lib/caller.ts";
import { json, jsonBody, route, timestamp } from "../lib/http.ts";
import { limitsOfAccount } from "../lib/limits.ts";
import { stillOn } from "../lib/payments.ts";
import { ownerRoute } from "../lib/testers.ts";

/**
 * POST /admin/business/{userId}/end {when: "period_end" | "now"} (docs/api-contract.md), the owner's
 * alone: ends a Business account's access. At the period's end, its subscription is set to end
 * then, nothing prorated, and its access runs until then; now, its subscription is cancelled at
 * once, nothing prorated or refunded (a refund owed is the owner's to give, in Stripe's Dashboard),
 * and its access ends at its next request. An invitation not yet paid for ends now either way.
 * The end and its record are written together, and the account's price archived; once its access
 * is over, it may subscribe to another plan like anyone. Ending one ended, or ending at the
 * period's end one ending then already, answers as it is, recording nothing; one ending at the
 * period's end may still be ended now.
 */
export function endHandler(accounts: () => Accounts, options: BusinessRouteOptions = {}) {
  const { now, directory, provider, log } = businessDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(
      accounts,
      async ({ event, caller }) => {
        const target = event.pathParameters?.userId?.toLowerCase();
        if (!target || !USER_ID.test(target)) return noBusiness();
        const when = jsonBody(event)?.when;
        if (when !== "now" && when !== "period_end") return json(400, { error: "bad_request", message: 'The body is {"when": "period_end" | "now"}' });
        const table = accounts();
        const at = now();
        let record = await table.record(target);
        if (!record.business) return noBusiness();
        const view = async () => {
          const invite = record.business!;
          return json(200, { business: businessView({ ...invite, userId: target }, record.subscription, await directory.describe(target), at, await limitsOfAccount(table, record, at)) });
        };
        if (!businessRuns(record.business, at) || (record.business.endedAt && when === "period_end")) return view();

        const on = businessSubscription(record.subscription);
        const subscriptionId = on?.providerSubscriptionId && stillOn(on, at) ? on.providerSubscriptionId : null;
        const stamp = timestamp(at);
        // Nothing paid for to run on: ended now, whichever was asked.
        const ending = subscriptionId ? when : "now";
        const endsAt = subscriptionId ? (await provider().endSubscription(subscriptionId, when)).endsAt : stamp;
        const written = await table.endBusiness(target, { at: stamp, endsAt, by: caller.userId }, { at: stamp, actor: caller.userId, action: "business.end", target, ending });
        record = await table.record(target);
        if (written === "conflict") return view();
        await retire(provider(), record.business!.priceId, log);
        log.info("business ended", { ending, subscription: !!subscriptionId });
        return view();
      },
      { now, log },
    ),
  );
}

export const handler = endHandler(accountsFromEnvironment);
