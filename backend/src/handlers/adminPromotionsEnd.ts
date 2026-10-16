import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, route } from "../lib/http.ts";
import { promotionView } from "../lib/promotions.ts";
import { noPromotion, promotionDeps, type PromotionRouteOptions } from "../lib/promotionRoutes.ts";
import { ownerRoute } from "../lib/testers.ts";

/** A Stripe promotion code's id. */
const PROMOTION_ID = /^promo_[A-Za-z0-9]{1,64}$/;

/**
 * POST /admin/promotions/{promotionId}/end (docs/api-contract.md), the owner's alone: ends a promo
 * code (promotions.ts), so no checkout takes it and no Run account redeems it from now. What it
 * gave already stays: a subscription's discount runs its course, as a Run account's code does.
 * Said again, the same answer. 404 promotion_not_found for an id that is no code of the owner's.
 */
export function endHandler(accounts: () => Accounts, options: PromotionRouteOptions = {}) {
  const { now, log, provider, rewards } = promotionDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(
      accounts,
      async ({ event }) => {
        const id = event.pathParameters?.promotionId;
        if (!id || !PROMOTION_ID.test(id)) return noPromotion();
        const ended = await provider().endPromotion(id);
        if (!ended) return noPromotion();
        log.info("promotion ended");
        const runs = (await rewards().promotionRedemptions([id])).get(id) ?? 0;
        return json(200, { promotion: promotionView(ended, runs, now()) });
      },
      { now, log },
    ),
  );
}

export const handler = endHandler(accountsFromEnvironment);
