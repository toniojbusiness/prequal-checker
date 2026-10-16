import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, jsonBody, route } from "../lib/http.ts";
import { promotionRequestOf, promotionView } from "../lib/promotions.ts";
import { promotionDeps, type PromotionRouteOptions } from "../lib/promotionRoutes.ts";
import { ownerRoute } from "../lib/testers.ts";

/**
 * POST /admin/promotions {code, percentOff | amountOffCents, duration, months?, expiresAt?,
 * maxRedemptions?} (docs/api-contract.md), the owner's alone: a promo code (promotions.ts), made in
 * Stripe as a coupon of a percent or an amount off, once or repeating for some months, and its
 * promotion code of the owner's words, which may expire and be redeemed a most number of times.
 * Stripe's checkouts of Pro and Business take it, and a OneProfile Run account may redeem it for
 * its runs (POST /promotions/redeem). A code that an active promotion code in Stripe is already,
 * whoever's, is refused (409 promotion_code_taken).
 */
export function createHandler(accounts: () => Accounts, options: PromotionRouteOptions = {}) {
  const { now, log, provider } = promotionDeps(options);
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    ownerRoute(
      accounts,
      async ({ event }) => {
        const at = now();
        const asked = promotionRequestOf(jsonBody(event), at);
        if ("problem" in asked) return json(400, { error: "bad_request", message: `The body is {"code", "percentOff" | "amountOffCents", "duration": "once" | "repeating", "months"?, "expiresAt"?, "maxRedemptions"?}: ${asked.problem}` });
        const made = await provider().createPromotion(asked);
        if (made === "code_taken") return json(409, { error: "promotion_code_taken", message: "A promo code that is still active is that code already" });
        log.info("promotion made", { duration: asked.duration, percent: asked.percentOff !== null, expires: asked.expiresAt !== null, maxRedemptions: asked.maxRedemptions });
        return json(200, { promotion: promotionView(made, 0, at) });
      },
      { now, log },
    ),
  );
}

export const handler = createHandler(accountsFromEnvironment);
