import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, route } from "../lib/http.ts";
import { promotionView } from "../lib/promotions.ts";
import { promotionDeps, type PromotionRouteOptions } from "../lib/promotionRoutes.ts";
import { ownerRoute } from "../lib/testers.ts";

/**
 * GET /admin/promotions (docs/api-contract.md), the owner's alone: every promo code the owner made
 * (promotions.ts), newest first, as Stripe has it now, each with how many times it was redeemed:
 * Stripe's own at checkouts, and OneProfile Run's runs (the table's count), together against its
 * most.
 */
export function listHandler(accounts: () => Accounts, options: PromotionRouteOptions = {}) {
  const { now, log, provider, rewards } = promotionDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(
      accounts,
      async () => {
        const at = now();
        const promotions = await provider().promotions();
        const runs = await rewards().promotionRedemptions(promotions.map((promotion) => promotion.id));
        const views = promotions.map((promotion) => promotionView(promotion, runs.get(promotion.id) ?? 0, at));
        views.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.code.localeCompare(b.code));
        return json(200, { promotions: views });
      },
      { now, log },
    ),
  );
}

export const handler = listHandler(accountsFromEnvironment);
