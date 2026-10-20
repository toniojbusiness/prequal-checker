import { Duration } from "aws-cdk-lib";
import { Alarm, ComparisonOperator, TreatMissingData } from "aws-cdk-lib/aws-cloudwatch";
import { SnsAction } from "aws-cdk-lib/aws-cloudwatch-actions";
import { Rule, Schedule } from "aws-cdk-lib/aws-events";
import { LambdaFunction } from "aws-cdk-lib/aws-events-targets";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { type CfnSecret, Secret } from "aws-cdk-lib/aws-secretsmanager";
import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Auth } from "./auth.ts";
import type { Data } from "./data.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * Payments, with Stripe (Phase 8, docs/api-contract.md): POST /billing/checkout and /billing/portal,
 * which open Stripe's pages for the signed-in account, and GET /billing/switch, what Pro's move
 * between monthly and yearly comes to; POST /runs, which charges a OneProfile Run
 * account's run as it starts, POST /runs/{runId}/begin and /refund, as its first site starts or it
 * fails to, and the hourly sweep, which refunds a charged run whose first site never started; and
 * POST /webhooks/stripe, open to the internet as Stripe calls it, its signature checked, the only
 * writer of an account's subscription.
 *
 * Two secrets, each read as the functions run and never by a deploy: Stripe's secret key, which the
 * owner puts in Secrets Manager under the environment's `stripeSecretKey` name (every function here
 * but the begin's reads it), and the webhook endpoint's signing secret, this stack's
 * PaymentWebhookSecret, which the setup script puts Stripe's in (the webhook alone reads it).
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

    // Reads the account's partition. Asked as the Account card shows a Pro plan's Switch to yearly or
    // monthly, and again as the pointer comes to it: more often than a page is opened, three of Stripe's calls each.
    const quote = new BackendFunction(this, "Switch", { ...props, handler: "billingSwitch", description: "GET /billing/switch: what Pro's move between monthly and yearly comes to now", environment, timeout });
    data.grant(quote.role, "dynamodb:Query");
    stripeKey.grantRead(quote.role);
    api.route("GET", "/billing/switch", quote.function, { throttle: { rateLimit: 5, burstLimit: 10 } });

    // Reads the account's partition (the run's person's claim among it, keyed with the fingerprint
    // secret, a draft of which it makes a run's: an update), a run's record, its runs' covers of the last day (its own partition), its promo codes
    // and credits, and the month's count; puts a run's record with its OPENRUNS item, taking the
    // code and credits its charge takes off (a transaction of a put and updates),
    // then moves it on as Stripe answers: its payment's id, then charged with its cover put, waiting
    // on the customer's bank, or refused with its OPENRUNS item deleted and what it took given back
    // (transactions of updates, a put or a delete). Stripe's page for a bank's confirmation comes back to the downloads pages.
    const runs = new BackendFunction(this, "Runs", {
      ...props,
      handler: "runsStart",
      description: "POST /runs: a run starting; on OneProfile Run, charged once on the saved card before it starts, unless a retry",
      environment: { ...environment, FINGERPRINT_SECRET_ARN: data.fingerprintSecret.secretArn },
      timeout,
    });
    data.grant(runs.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem");
    stripeKey.grantRead(runs.role);
    data.fingerprintSecret.grantRead(runs.role);
    api.route("POST", "/runs", runs.function);

    // Reads the account's partition, a run's record (and a retry's run) and the month's count;
    // marks the run begun, deletes its OPENRUNS item and counts it (a transaction of an update, a
    // delete and a put). For an account that entered a friend's referral code, marks its first
    // payment (an update and a put), reads the friend's partition and both accounts' cards in
    // Stripe, and settles it, crediting the friend (a transaction of updates and a delete).
    const begin = new BackendFunction(this, "RunsBegin", {
      ...props,
      handler: "runsBegin",
      description: "POST /runs/{runId}/begin: a charged run's first site starting, after which it is never refunded",
      environment: { TABLE_NAME: data.table.tableName, STRIPE_SECRET_KEY_NAME: config.stripeSecretKey },
      timeout,
    });
    data.grant(begin.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem");
    stripeKey.grantRead(begin.role);
    api.route("POST", "/runs/{runId}/begin", begin.function);

    // Reads the account's partition and a run's record; marks it refunding, refunds it in Stripe,
    // then marks it refunded, deletes its cover and OPENRUNS item and gives back the promo code
    // and credits it took (a transaction of updates and two deletes).
    const refund = new BackendFunction(this, "RunsRefund", {
      ...props,
      handler: "runsRefund",
      description: "POST /runs/{runId}/refund: a charged run that failed to start, refunded at once",
      environment: { TABLE_NAME: data.table.tableName, STRIPE_SECRET_KEY_NAME: config.stripeSecretKey },
      timeout,
    });
    data.grant(refund.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem");
    stripeKey.grantRead(refund.role);
    api.route("POST", "/runs/{runId}/refund", refund.function, { throttle });

    // Every hour: the OPENRUNS items of runs started a day ago and more (a query), each run read
    // and settled as the refund's are, a left-over item deleted; then the OWEDREFERRALS items
    // (a query), each referral settled as the begin's are. Up to 100 of each a sweep, a few of
    // Stripe's calls each; its failures alarm, as a refund or a credit is owed.
    const sweep = new BackendFunction(this, "RunsSweep", {
      ...props,
      handler: "runsSweep",
      description: "Hourly: refunds each charged OneProfile Run run whose first site never started within its day, and credits referrals owed",
      environment: { TABLE_NAME: data.table.tableName, STRIPE_SECRET_KEY_NAME: config.stripeSecretKey },
      timeout: Duration.minutes(5),
    });
    data.grant(sweep.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem");
    stripeKey.grantRead(sweep.role);
    new Rule(this, "RunsSweepSchedule", { description: `Prequal Checker (${config.name}): the hourly sweep of OneProfile Run's unstarted runs`, schedule: Schedule.rate(Duration.hours(1)), targets: [new LambdaFunction(sweep.function, { retryAttempts: 2 })] });
    new Alarm(this, "RunsSweepErrorAlarm", {
      alarmName: `${props.prefix}-runs-sweep-errors`,
      alarmDescription: "The hourly sweep couldn't settle a OneProfile Run run whose first site never started (a refund may be owed), or a referral owed its credit: its log says which",
      metric: sweep.function.metricErrors({ period: Duration.hours(1), statistic: "Sum" }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    }).addAlarmAction(new SnsAction(api.alarms));

    // Finds the account by its customer (GSI1) or reads it; links it to its customer (an update);
    // reads the subscription and an event's id, and writes them together (a transaction of two puts).
    // For an invoice drafted, takes the account's credits for it (a transaction of a put and an
    // update) and puts them on the customer's balance in Stripe; for one paid, settles the account's
    // referral as the begin does (its partition and the friend's read, an update, a put, a delete).
    const webhook = new BackendFunction(this, "Webhook", {
      ...props,
      handler: "stripeWebhook",
      description: "POST /webhooks/stripe: Stripe's signed events, the only writer of a subscription",
      environment: { TABLE_NAME: data.table.tableName, STRIPE_SECRET_KEY_NAME: config.stripeSecretKey, PAYMENT_WEBHOOK_SECRET_ARN: this.webhookSecret.secretArn },
      timeout,
    });
    data.grant(webhook.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem");
    data.grantIndexQuery(webhook.role);
    stripeKey.grantRead(webhook.role);
    this.webhookSecret.grantRead(webhook.role);
    api.route("POST", "/webhooks/stripe", webhook.function, { open: true, fromApp: false });
  }
}

