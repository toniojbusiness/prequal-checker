import { type CfnSecret, Secret } from "aws-cdk-lib/aws-secretsmanager";
import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Data } from "./data.ts";
import type { FeatureProps } from "./feature.ts";

/**
 * Payments, with Stripe (Phase 8): POST /webhooks/stripe and the checkout and portal routes
 * (docs/api-contract.md). Today only the secret Stripe's webhook signing secret goes in.
 */
export class Payments extends Construct {
  readonly webhookSecret: Secret;

  constructor(scope: Construct, id: string, { config }: FeatureProps & { api: Api; data: Data }) {
    super(scope, id);
    // A random value no webhook can match until Stripe's is put in it (docs/deployment.md). No
    // function may read it yet; the webhook's will be the only one granted it.
    this.webhookSecret = new Secret(this, "WebhookSecret", {
      description: `Prequal Checker (${config.name}): Stripe's webhook signing secret`,
      generateSecretString: { passwordLength: 64, excludePunctuation: true },
      removalPolicy: config.dataRemovalPolicy,
    });
    (this.webhookSecret.node.defaultChild as CfnSecret).overrideLogicalId("PaymentWebhookSecret");
  }
}
