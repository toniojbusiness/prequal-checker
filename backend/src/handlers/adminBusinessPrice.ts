import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { businessOpen, businessSubscription, businessView, priceCentsOf } from "../lib/business.ts";
import { businessDeps, type BusinessRouteOptions, noBusiness, retire } from "../lib/businessRoutes.ts";
import { USER_ID } from "../lib/caller.ts";
import { json, jsonBody, route, timestamp } from "../lib/http.ts";
import { limitsOfAccount } from "../lib/limits.ts";
import { stillOn } from "../lib/payments.ts";
import { ownerRoute } from "../lib/testers.ts";

/**
 * POST /admin/business/{userId}/price {priceCents} (docs/api-contract.md), the owner's alone: changes
 * a Business account's monthly price from its next billing period. Stripe is given a new price of
 * the account's own (its lookup key moved to it), the invitation and its record are written
 * together, and a subscription on is moved to the new price with nothing prorated: the period paid
 * for stays as it was. The price before is archived. Refused for an invitation the owner ended (409
 * business_ended). The same price again changes nothing, but puts a subscription on it, should
 * moving it have failed the first time.
 */
export function priceHandler(accounts: () => Accounts, options: BusinessRouteOptions = {}) {
  const { now, directory, provider, log } = businessDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(
      accounts,
      async ({ event, caller }) => {
        const target = event.pathParameters?.userId?.toLowerCase();
        if (!target || !USER_ID.test(target)) return noBusiness();
        const priceCents = priceCentsOf(jsonBody(event)?.priceCents);
        if (priceCents === null) return json(400, { error: "bad_request", message: 'The body is {"priceCents": <the monthly price in US cents, 100 or more>}' });
        const table = accounts();
        const at = now();
        const record = await table.record(target);
        const invite = record.business;
        if (!invite) return noBusiness();
        const view = async (changed: typeof invite) => json(200, { business: businessView({ ...changed, userId: target }, record.subscription, await directory.describe(target), at, await limitsOfAccount(table, record, at)) });
        if (!businessOpen(invite, at)) return json(409, { error: "business_ended", message: "Its Business access was ended: invite it again for a new price" });
        const on = businessSubscription(record.subscription);
        const subscriptionId = on?.providerSubscriptionId && stillOn(on, at) ? on.providerSubscriptionId : null;
        if (invite.priceCents === priceCents) {
          if (subscriptionId) await provider().changeSubscriptionPrice(subscriptionId, invite.priceId);
          return view(invite);
        }

        const priceId = await provider().createBusinessPrice({ userId: target, amountCents: priceCents });
        const stamp = timestamp(at);
        const change = { priceCents, priceId, at: stamp, seenPriceId: invite.priceId };
        if ((await table.priceBusiness(target, change, { at: stamp, actor: caller.userId, action: "business.price", target, priceCents })) === "conflict") {
          await retire(provider(), priceId, log);
          return json(409, { error: "business_changed", message: "Its invitation changed meanwhile: look at it again" });
        }
        // The table first: a move that fails here is made by asking again, as the same price moves it.
        if (subscriptionId) await provider().changeSubscriptionPrice(subscriptionId, priceId);
        await retire(provider(), invite.priceId, log);
        log.info("business price changed", { priceCents, subscription: !!subscriptionId });
        return view({ ...invite, priceCents, priceId, priceChangedAt: stamp });
      },
      { now, log },
    ),
  );
}

export const handler = priceHandler(accountsFromEnvironment);
