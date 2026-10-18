import { Duration } from "aws-cdk-lib";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import type { Bucket } from "aws-cdk-lib/aws-s3";
import { Secret } from "aws-cdk-lib/aws-secretsmanager";
import { Construct } from "constructs";
import type { WebSocketStage } from "aws-cdk-lib/aws-apigatewayv2";
import type { Api } from "./api.ts";
import type { Auth } from "./auth.ts";
import type { Data } from "./data.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * The account's data, as its owner asks for it (docs/api-contract.md): GET /account/data, everything
 * the backend holds about the signed-in account, as a file to keep; and DELETE /account, the account
 * deleted, with a sign-in that just proved its password: its runs at stake settled, its Stripe
 * subscription cancelled and customer deleted, its items in the table, the problems it reported in
 * the reports bucket (`reports`, reports.ts), its backup in the backup bucket (`backups`, every
 * version, backups.ts), its connections to the phone relay (`relay`, phones.ts) told and closed,
 * and its user in the pool.
 */
export class DataRights extends Construct {
  constructor(scope: Construct, id: string, props: FeatureProps & { api: Api; data: Data; auth: Auth; reports: Bucket; backups: Bucket; relay: WebSocketStage }) {
    super(scope, id);
    const { config, api, data, auth, reports, backups, relay } = props;
    const environment = { TABLE_NAME: data.table.tableName, USER_POOL_ID: auth.userPool.userPoolId, REPORTS_BUCKET: reports.bucketName, BACKUP_BUCKET: backups.bucketName };

    // Queries the account's partitions and the shared ones that name it (its site requests, a
    // referral owed, its runs open, the records of its access changed), and reads its referral
    // code's item and its computers' trial claims; reads its problem reports' wholes from the
    // reports bucket; lists its backup's versions (their sizes and times); asks the user pool for
    // its sign-in and devices.
    const download = new BackendFunction(this, "Download", { ...props, handler: "accountData", description: "GET /account/data: everything the backend holds about the account", environment });
    data.grant(download.role, "dynamodb:Query", "dynamodb:GetItem");
    download.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["cognito-idp:AdminGetUser", "cognito-idp:AdminListDevices"], resources: [auth.userPool.userPoolArn] }));
    download.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["s3:GetObject"], resources: [reports.arnForObjects("reports/*")] }));
    download.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["s3:ListBucketVersions"], resources: [backups.bucketArn] }));
    // Opened by a click, now and then: one account's script can't keep the table busy with it.
    api.route("GET", "/account/data", download.function, { throttle: { rateLimit: 1, burstLimit: 3 } });

    // Reads what download reads; settles each of its runs at stake as the sweep does (its record
    // moved on, its cover and OPENRUNS item deleted, the promo code and credits it took given back:
    // transactions of updates, puts and deletes) with Stripe's refund; cancels its subscriptions and
    // deletes its customer in Stripe, archiving a Business account's own price; puts its ACCOUNT
    // item anew as the mark of the account deleted, then deletes its items and takes the account off
    // its computers' trial claims (updates), each problem report's whole in the bucket first; lists
    // and deletes every version of its backup; posts to and closes its connections to the phone
    // relay; and deletes its user from the pool.
    const remove = new BackendFunction(this, "Delete", {
      ...props,
      handler: "accountDelete",
      description: "DELETE /account: the account deleted by its owner, its Stripe subscription cancelled first",
      environment: { ...environment, STRIPE_SECRET_KEY_NAME: config.stripeSecretKey, RELAY_ENDPOINT: relay.callbackUrl },
      // Stripe's calls, then a few items at a time of what could be hundreds (a year of runs): within API Gateway's 30 seconds.
      timeout: Duration.seconds(25),
    });
    data.grant(remove.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem");
    Secret.fromSecretNameV2(this, "StripeSecretKey", config.stripeSecretKey).grantRead(remove.role);
    remove.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["cognito-idp:AdminDeleteUser"], resources: [auth.userPool.userPoolArn] }));
    remove.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["s3:DeleteObject"], resources: [reports.arnForObjects("reports/*")] }));
    remove.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["s3:ListBucketVersions"], resources: [backups.bucketArn] }));
    remove.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["s3:DeleteObject", "s3:DeleteObjectVersion"], resources: [backups.arnForObjects("backups/*")] }));
    relay.grantManagementApiAccess(remove.role);
    // A few of Stripe's calls each, as the billing routes' are.
    api.route("DELETE", "/account", remove.function, { throttle: { rateLimit: 2, burstLimit: 5 } });
  }
}
