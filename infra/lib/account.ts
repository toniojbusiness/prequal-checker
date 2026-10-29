import { Duration } from "aws-cdk-lib";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { Secret } from "aws-cdk-lib/aws-secretsmanager";
import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Auth } from "./auth.ts";
import type { Data } from "./data.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * The signed-in account (docs/api-contract.md): GET /me, who the caller is, their terms (with where
 * the documents are: `downloadsUrl`, the stack's distribution, under which config/terms.json places
 * them), their account's state, trial and plan, starting the trial; POST /trial/signups, which
 * takes one of the trial's sign-ups; POST /terms, which records an acceptance; and POST
 * /account/email, the account's email changed, in GET /me's function (no function more: the
 * stack's resources are few). Each function is granted only the calls it makes on the table.
 */
export class Account extends Construct {
  constructor(scope: Construct, id: string, props: FeatureProps & { api: Api; data: Data; auth: Auth; downloadsUrl: string }) {
    super(scope, id);
    const { api, data, auth } = props;
    const environment = { TABLE_NAME: data.table.tableName };

    // Queries the account's partition and reads its plan; seeds a plan's item the first time,
    // starts the trial (its TRIAL item and the computer's claim, one transaction of two puts), with
    // the computer keyed by the fingerprint secret, and sets the account's profile salt (an update).
    // Reads a subscription written before discounts were from Stripe, with the environment's key,
    // and fills its discount in (an update): time for Stripe's calls, as the payment functions have.
    // For POST /account/email, asks the user pool which account has an email (AdminGetUser, by the
    // alias), makes the user's own calls with their access token (no grant: Cognito takes the
    // token), and sets the Stripe customer's email.
    const me = new BackendFunction(this, "Me", {
      ...props,
      handler: "me",
      timeout: Duration.seconds(25),
      description: "GET /me: the signed-in caller and their account; POST /account/email: its email changed",
      environment: { ...environment, DOWNLOADS_URL: props.downloadsUrl, FINGERPRINT_SECRET_ARN: data.fingerprintSecret.secretArn, STRIPE_SECRET_KEY_NAME: props.config.stripeSecretKey, USER_POOL_ID: auth.userPool.userPoolId },
    });
    data.grant(me.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem");
    data.fingerprintSecret.grantRead(me.role);
    Secret.fromSecretNameV2(this, "StripeSecretKey", props.config.stripeSecretKey).grantRead(me.role);
    me.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["cognito-idp:AdminGetUser"], resources: [auth.userPool.userPoolArn] }));
    api.route("GET", "/me", me.function);
    // Opened by a click, now and then, and each emails a code: one account's script can't send many.
    api.route("POST", "/account/email", me.function, { throttle: { rateLimit: 1, burstLimit: 3 } });

    // Queries the account's partition; keys the sign-up's person with the fingerprint secret, to
    // find their claim, a draft of which it makes a run's (an update); reads whether a site's trial
    // sign-up was taken for them (the account's runs partition), and takes one: a transaction of a
    // put and an update.
    const trialSignups = new BackendFunction(this, "TrialSignups", {
      ...props,
      handler: "trialSignups",
      description: "POST /trial/signups: a sign-up starting on the free trial takes one of its 30",
      environment: { ...environment, FINGERPRINT_SECRET_ARN: data.fingerprintSecret.secretArn },
    });
    data.grant(trialSignups.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem");
    data.fingerprintSecret.grantRead(trialSignups.role);
    api.route("POST", "/trial/signups", trialSignups.function);

    // Reads the account to answer a repeat acceptance as the first; writes the record and the account in one transaction.
    const terms = new BackendFunction(this, "Terms", { ...props, handler: "terms", description: "POST /terms: the caller accepts the current terms", environment });
    data.grant(terms.role, "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem");
    api.route("POST", "/terms", terms.function);
  }
}
