import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { checkedAccount } from "../lib/accountCheck.ts";
import { type Accounts, accountsFromEnvironment } from "../lib/accounts.ts";
import { json, jsonBody, route, timestamp } from "../lib/http.ts";
import { log as defaultLog, type Log } from "../lib/log.ts";
import type { PaymentProvider } from "../lib/payments.ts";
import { accountPromotionView, activePromotion, promoCodeOf, promotionItemOf, promotionState } from "../lib/promotions.ts";
import { type Rewards, rewardsFromEnvironment } from "../lib/rewards.ts";
import { runCustomer } from "../lib/runs.ts";
import { stripeFromEnvironment } from "../lib/stripe.ts";

export interface RedeemOptions {
  now?: () => Date;
  provider?: PaymentProvider;
  rewards?: Rewards;
  log?: Log;
}

/**
 * POST /promotions/redeem {code} (docs/api-contract.md), behind the account checks: a OneProfile
 * Run account redeems one of the owner's promo codes (promotions.ts) for its runs, which each run's
 * charge then takes off (POST /runs): once, its next run; repeating, every run for the code's months
 * from now. Pro's and Business's codes are entered on Stripe's checkout page instead (409
 * promotion_not_for_plan for any account but a Run one).
 *
 * The code is read from Stripe now: one that isn't the owner's (404 promotion_not_found); expired
 * or ended (409 promotion_ended); redeemed its most times, Stripe's and the runs' together (409
 * promotion_used_up: the code is then ended in Stripe too, so no checkout takes it). Once an account
 * a code (409 promotion_redeemed), and one at a time: while a code still takes something off its
 * runs, another isn't taken (409 promotion_active).
 */
export function redeemHandler(accounts: () => Accounts, options: RedeemOptions = {}) {
  const now = options.now ?? (() => new Date());
  const log = options.log ?? defaultLog;
  return route<APIGatewayProxyEventV2WithJWTAuthorizer>(
    checkedAccount(
      accounts,
      async ({ event, caller, record, status }) => {
        const code = promoCodeOf(jsonBody(event)?.code);
        if (!code) return json(400, { error: "bad_request", message: 'The body is {"code": "<the promo code: 3 to 20 letters, digits or dashes>"}' });
        const refuse = (statusCode: number, error: string, message: string, more: Record<string, unknown> = {}) => {
          log.info("promotion refused", { reason: error });
          return json(statusCode, { error, message, ...more });
        };
        if (!runCustomer(record, status)) return refuse(409, "promotion_not_for_plan", "Promo codes are redeemed here for OneProfile Run's runs; Pro's and Business's are entered at checkout");
        const at = now();
        const current = activePromotion(record.promotions, at);
        if (current) return refuse(409, "promotion_active", "A promo code takes something off this account's runs already", { promotion: accountPromotionView(current) });
        const provider = options.provider ?? stripeFromEnvironment();
        const promotion = await provider.promotionByCode(code);
        if (!promotion) return refuse(404, "promotion_not_found", "That promo code isn't one");
        if (record.promotions.some((item) => item.promotionCodeId === promotion.id)) return refuse(409, "promotion_redeemed", "This account redeemed that promo code already");
        const rewards = options.rewards ?? rewardsFromEnvironment();
        const runs = (await rewards.promotionRedemptions([promotion.id])).get(promotion.id) ?? 0;
        const state = promotionState(promotion, runs, at);
        if (state === "USED_UP") return refuse(409, "promotion_used_up", "That promo code was redeemed as many times as it may be");
        if (state !== "ACTIVE") return refuse(409, "promotion_ended", "That promo code has ended");
        const room = promotion.maxRedemptions === null ? null : promotion.maxRedemptions - promotion.timesRedeemed;
        const item = promotionItemOf(promotion, timestamp(at));
        let outcome = await rewards.redeemPromotion(caller.userId, item, room);
        // Another redemption of the code at the same moment: once more, which its count decides.
        if (outcome === "conflict") outcome = await rewards.redeemPromotion(caller.userId, item, room);
        if (outcome === "redeemed_before") return refuse(409, "promotion_redeemed", "This account redeemed that promo code already");
        if (outcome === "used_up" || outcome === "conflict") {
          await endUsedUp(provider, promotion.id, log);
          return refuse(409, "promotion_used_up", "That promo code was redeemed as many times as it may be");
        }
        log.info("promotion redeemed", { duration: item.duration, ...(item.percentOff !== undefined ? { percentOff: item.percentOff } : { amountOffCents: item.amountOffCents }) });
        // The last one it may be redeemed: no checkout takes it from now.
        if (room !== null && runs + 1 >= room) await endUsedUp(provider, promotion.id, log);
        return json(200, { promotion: accountPromotionView(item) });
      },
      { now },
    ),
    log,
  );
}

/** Ends a promo code redeemed its most times in Stripe, so no checkout takes it: a failure is logged, as the runs' count refuses it anyway. */
async function endUsedUp(provider: PaymentProvider, id: string, log: Log): Promise<void> {
  try {
    await provider.endPromotion(id);
    log.info("promotion used up");
  } catch (err) {
    log.warn("used-up promotion not ended", { error: err instanceof Error ? `${err.name}: ${err.message}` : String(err) });
  }
}

export const handler = redeemHandler(accountsFromEnvironment);
