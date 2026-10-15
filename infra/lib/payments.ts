import { Duration } from "aws-cdk-lib";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { type CfnSecret, Secret } from "aws-cdk-lib/aws-secretsmanager";
import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Auth } from "./auth.ts";
import type { Data } from "./data.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * Payments, with Stripe (Phase 8, docs/api-contract.md): POST /billing/checkout and /billing/portal,
 * which open Stripe's pages for the signed-in account; POST /runs, which bills a OneProfile Run
 * account's runs as they start; and POST /webhooks/stripe, open to the internet as Stripe calls it,
 * its signature checked, the only writer of an account's subscription.
 *
 * Two secrets, each read as the functions run and never by a deploy: Stripe's secret key, which the
 * owner puts in Secrets Manager under the environment's `stripeSecretKey` name (the four functions
 * read it), and the webhook endpoint's signing secret, this stack's PaymentWebhookSecret, which
 * the setup script puts Stripe's in (the webhook alone reads it).
 */
export class Payments extends Construct {
  readonly webhookSecret: Secret;

  constructor(scope: Construct, id: string, props: FeatureProps & { api: Api; data: Data; auth: Auth; downloadsUrl: string }) {
    super(scope, id);
    const { config, api, data, auth } = props;
    // A random value no webhook can match until Stripe's is put in it (docs/deployment.md, section 9).
    // Its properties stay as they are: a changed GenerateSecretString would have CloudFormation
    // generate a new value over the one Stripe's was put in.
    this.webhookSecret = new Secret(this, "WebhookSecret", {
      description: `Prequal Checker (${config.name}): Stripe's webhook signing secret`,
      generateSecretString: { passwordLength: 64, excludePunctuation: true },
      removalPolicy: config.dataRemovalPolicy,
    });
    (this.webhookSecret.node.defaultChild as CfnSecret).overrideLogicalId("PaymentWebhookSecret");
    const stripeKey = Secret.fromSecretNameV2(this, "StripeSecretKey", config.stripeSecretKey);
    const environment = { TABLE_NAME: data.table.tableName, STRIPE_SECRET_KEY_NAME: config.stripeSecretKey, DOWNLOADS_URL: props.downloadsUrl };
    // Stripe's calls, a few in a row (a customer, the open checkouts, the price, the session), each with its own time limit and retries.
    const timeout = Duration.seconds(25);
    // Opened by a person's click, a request a second at most on dev (its access log, 2026-10-14), but
    // each makes up to five calls of Stripe's, which allows the account 25 a second in test mode and
    // 100 live, the webhook's reads included: one account's script can't spend them all.
    const throttle = { rateLimit: 2, burstLimit: 5 };

    // Reads the account's partition and, for a move between the plans, the plan moved to (seeding it
    // the first time); links the account to its Stripe customer (an update); asks the user pool for
    // the account's verified email, for receipts.
    const checkout = new BackendFunction(this, "Checkout", {
      ...props,
      handler: "billingCheckout",
      description: "POST /billing/checkout: a Stripe Checkout page for the plan, or the portal for a subscription on",
      environment: { ...environment, USER_POOL_ID: auth.userPool.userPoolId },
      timeout,
    });
    data.grant(checkout.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem");
    stripeKey.grantRead(checkout.role);
    checkout.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["cognito-idp:AdminGetUser"], resources: [auth.userPool.userPoolArn] }));
    api.route("POST", "/billing/checkout", checkout.function, { throttle });

    // Reads the account's partition.
    const portal = new BackendFunction(this, "Portal", { ...props, handler: "billingPortal", description: "POST /billing/portal: Stripe's customer portal for the account", environment, timeout });
    data.grant(portal.role, "dynamodb:Query");
    stripeKey.grantRead(portal.role);
    api.route("POST", "/billing/portal", portal.function, { throttle });

    // Reads the account's partition, a run's record and its runs' sites of the last day (its own
    // partition) and the period's count; puts a run's record, then for a billed one, once Stripe has
    // it, marks it billed, puts its sites and counts it (a transaction of an update and two puts).
    const runs = new BackendFunction(this, "Runs", {
      ...props,
      handler: "runsStart",
      description: "POST /runs: a run starting; on OneProfile Run, told to Stripe once and counted, unless a retry",
      environment: { TABLE_NAME: data.table.tableName, STRIPE_SECRET_KEY_NAME: config.stripeSecretKey },
      timeout,
    });
    data.grant(runs.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem");
    stripeKey.grantRead(runs.role);
    api.route("POST", "/runs", runs.function);

    // Finds the account by its customer (GSI1) or reads it; links it to its customer (an update);
    // reads the subscription and an event's id, and writes them together (a transaction of two puts).
    const webhook = new BackendFunction(this, "Webhook", {
      ...props,
      handler: "stripeWebhook",
      description: "POST /webhooks/stripe: Stripe's signed events, the only writer of a subscription",
      environment: { TABLE_NAME: data.table.tableName, STRIPE_SECRET_KEY_NAME: config.stripeSecretKey, PAYMENT_WEBHOOK_SECRET_ARN: this.webhookSecret.secretArn },
      timeout,
    });
    data.grant(webhook.role, "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem");
    data.grantIndexQuery(webhook.role);
    stripeKey.grantRead(webhook.role);
    this.webhookSecret.grantRead(webhook.role);
    api.route("POST", "/webhooks/stripe", webhook.function, { open: true });
  }
}

