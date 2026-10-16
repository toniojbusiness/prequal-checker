import { json, type Response } from "./http.ts";
import { log as defaultLog } from "./log.ts";
import type { PaymentProvider } from "./payments.ts";
import { type Rewards, rewardsFromEnvironment } from "./rewards.ts";
import { stripeFromEnvironment } from "./stripe.ts";
import type { TesterRouteOptions } from "./testers.ts";

/**
 * What the owner's promo code routes (docs/api-contract.md, the /admin/promotions routes;
 * promotions.ts) share: the clock and log, the payment provider, which holds the codes, and the
 * table's count of each code's runs redeemed.
 */

/** What the promo code routes are given. Tests give their own. */
export interface PromotionRouteOptions extends Pick<TesterRouteOptions, "now" | "log"> {
  provider?: PaymentProvider;
  rewards?: Rewards;
}

/** `options` with the infrastructure's for what it doesn't give, each made only when first used. */
export function promotionDeps(options: PromotionRouteOptions) {
  return {
    now: options.now ?? (() => new Date()),
    log: options.log ?? defaultLog,
    provider: () => options.provider ?? stripeFromEnvironment(),
    rewards: () => options.rewards ?? rewardsFromEnvironment(),
  };
}

/** The 404 for an id that is no promo code of the owner's. */
export function noPromotion(): Response {
  return json(404, { error: "promotion_not_found" });
}
