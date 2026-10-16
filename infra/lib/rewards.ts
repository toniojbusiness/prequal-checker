import { Duration } from "aws-cdk-lib";
import { Secret } from "aws-cdk-lib/aws-secretsmanager";
import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Data } from "./data.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * Promo codes and referrals (docs/api-contract.md): POST /referrals/claim, where a new account
 * enters a friend's referral code; POST /promotions/redeem, where a OneProfile Run account redeems
 * a promo code for its runs; and the owner's /admin/promotions routes, which make, list and end
 * promo codes in Stripe (each refuses any account but the owner's, as its token says). What credits
 * a referral, takes a code or credits off a charge, or puts credits on an invoice is the payment
 * functions' (payments.ts). Each function is granted only the calls it makes.
 */
export class Rewards extends Construct {
  constructor(scope: Construct, id: string, props: FeatureProps & { api: Api; data: Data }) {
    super(scope, id);
    const { config, api, data } = props;
    const stripeKey = Secret.fromSecretNameV2(this, "StripeSecretKey", config.stripeSecretKey);
    const environment = { TABLE_NAME: data.table.tableName, STRIPE_SECRET_KEY_NAME: config.stripeSecretKey };
    // A few of Stripe's calls in a row (a code looked up, a coupon and its code made), each with its own time limit and retries.
    const timeout = Duration.seconds(25);
    // A person's clicks: a request a second or two is plenty, and a script can't guess codes quickly.
    const throttle = { rateLimit: 2, burstLimit: 5 };
    const owner = { rateLimit: 1, burstLimit: 3 };

    // Reads the account's partition, the code's REFERRALCODE# item and the friend's partition (its
    // computers, keyed with the fingerprint secret); puts the account's REFERRED item. Nothing of Stripe's.
    const claim = new BackendFunction(this, "ReferralsClaim", {
      ...props,
      handler: "referralsClaim",
      description: "POST /referrals/claim: a new account enters a friend's referral code",
      environment: { TABLE_NAME: data.table.tableName, FINGERPRINT_SECRET_ARN: data.fingerprintSecret.secretArn },
    });
    data.grant(claim.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem");
    data.fingerprintSecret.grantRead(claim.role);
    api.route("POST", "/referrals/claim", claim.function, { throttle });

    // Reads the account's partition and the code's count; looks the code up in Stripe (ending it
    // there once used up); puts the account's PROMOTION# item and raises the count (a transaction).
    const redeem = new BackendFunction(this, "PromotionsRedeem", { ...props, handler: "promotionsRedeem", description: "POST /promotions/redeem: a OneProfile Run account redeems a promo code for its runs", environment, timeout });
    data.grant(redeem.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem");
    stripeKey.grantRead(redeem.role);
    api.route("POST", "/promotions/redeem", redeem.function, { throttle });

    // Reads the owner's partition; makes a coupon and its promotion code in Stripe.
    const create = new BackendFunction(this, "PromotionsCreate", { ...props, handler: "adminPromotionsCreate", description: "POST /admin/promotions: the owner makes a promo code", environment, timeout });
    data.grant(create.role, "dynamodb:Query");
    stripeKey.grantRead(create.role);
    api.route("POST", "/admin/promotions", create.function, { throttle: owner });

    // Reads the owner's partition and each code's count; lists the codes in Stripe.
    const list = new BackendFunction(this, "PromotionsList", { ...props, handler: "adminPromotionsList", description: "GET /admin/promotions: the owner's promo codes", environment, timeout });
    data.grant(list.role, "dynamodb:Query", "dynamodb:GetItem");
    stripeKey.grantRead(list.role);
    api.route("GET", "/admin/promotions", list.function);

    // Reads the owner's partition and the code's count; ends the code in Stripe.
    const end = new BackendFunction(this, "PromotionsEnd", { ...props, handler: "adminPromotionsEnd", description: "POST /admin/promotions/{promotionId}/end: the owner ends a promo code", environment, timeout });
    data.grant(end.role, "dynamodb:Query", "dynamodb:GetItem");
    stripeKey.grantRead(end.role);
    api.route("POST", "/admin/promotions/{promotionId}/end", end.function, { throttle: owner });
  }
}
