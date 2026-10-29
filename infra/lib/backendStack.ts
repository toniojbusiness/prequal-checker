import { CfnOutput, Stack, type StackProps, Tags } from "aws-cdk-lib";
import type { Construct } from "constructs";
import { Account } from "./account.ts";
import { Admin } from "./admin.ts";
import { Api } from "./api.ts";
import { Auth } from "./auth.ts";
import type { BackendCode } from "./backendCode.ts";
import { Backups } from "./backups.ts";
import { Business } from "./business.ts";
import { Dashboard } from "./dashboard.ts";
import { Data } from "./data.ts";
import { DataRights } from "./dataRights.ts";
import { Devices } from "./devices.ts";
import { Distribution } from "./distribution.ts";
import type { EnvironmentConfig } from "./environments.ts";
import type { FeatureProps } from "./feature.ts";
import { Deployer, Releaser } from "./github.ts";
import { Payments } from "./payments.ts";
import { Phones } from "./phones.ts";
import { Reports } from "./reports.ts";
import { Rewards } from "./rewards.ts";
import { SiteRequests } from "./siteRequests.ts";
import { Sites } from "./sites.ts";

/**
 * What holds the environment's data, by its fixed logical id: the table, the user pool and its app
 * clients, the secrets, the buckets customers' apps update and load their sites from, the key
 * their apps check catalogs with, the bucket their problem reports are kept in, and the bucket
 * of their backups. A deploy from GitHub Actions refuses to replace or remove any of
 * them (scripts/changeSet.ts): such a change is deployed from a laptop, its diff read first.
 */
export const DATA_RESOURCES = ["Table", "UserPool", "DesktopClient", "PhoneClient", "PaymentWebhookSecret", "FingerprintSecret", "DownloadsBucket", "CatalogBucket", "CatalogKey", "ReportsBucket", "BackupBucket"] as const;

export interface BackendStackProps extends StackProps {
  config: EnvironmentConfig;
  code: BackendCode;
}

/**
 * One environment's backend, a construct a feature area, each in its own file: the table (data.ts),
 * signing in (auth.ts), the API and GET /health (api.ts), then the features that add their
 * functions and routes to it. docs/aws-architecture.md describes each and how the environments
 * differ.
 */
export class BackendStack extends Stack {
  constructor(scope: Construct, id: string, props: BackendStackProps) {
    const { config, code, ...stackProps } = props;
    super(scope, id, { ...stackProps, terminationProtection: config.terminationProtection, description: `Prequal Checker backend (${config.name})` });
    Tags.of(this).add("app", "prequal-checker");
    Tags.of(this).add("environment", config.name);
    const feature: FeatureProps = { config, code, prefix: `prequal-checker-${config.name}` };

    const data = new Data(this, "Data", feature);
    const auth = new Auth(this, "Auth", { ...feature, data });
    // Made before the API, whose CORS admits the phone app it serves, and the account, which links the terms' documents published on it.
    const distribution = new Distribution(this, "Distribution", feature);
    const api = new Api(this, "Api", { ...feature, auth, phoneOrigin: distribution.url });
    const features = { ...feature, api, data };
    new Account(this, "Account", { ...features, auth, downloadsUrl: distribution.url });
    // Made before the devices and the account's data, whose removal and deletion close connections to the phone relay.
    const phones = new Phones(this, "Phones", features);
    new Devices(this, "Devices", { ...features, auth, relay: phones.stage });
    const sites = new Sites(this, "Sites", features);
    new Admin(this, "Admin", { ...features, auth });
    new Business(this, "Business", { ...features, auth });
    new Dashboard(this, "Dashboard", { ...features, auth });
    new SiteRequests(this, "SiteRequests", { ...features, auth });
    const reports = new Reports(this, "Reports", { ...features, auth });
    const payments = new Payments(this, "Payments", { ...features, auth, downloadsUrl: distribution.url });
    new Rewards(this, "Rewards", features);
    // Made before the account's data, whose deletion deletes the account's backup.
    const backups = new Backups(this, "Backups", features);
    new DataRights(this, "DataRights", { ...features, auth, reports: reports.bucket, backups: backups.bucket, relay: phones.stage });
    const deployer = config.github ? new Deployer(this, "Deployer", { ...feature, github: config.github, downloads: distribution.bucket, catalogKey: sites.key }) : null;
    const releaser = config.github ? new Releaser(this, "Releaser", { ...feature, github: config.github, downloads: distribution.bucket, catalogKey: sites.key }) : null;

    // What the app's config (config/backend.json, made by infra/scripts/appConfig.ts) and an operator need: none of it secret.
    const output = (name: string, value: string, description: string) => new CfnOutput(this, name, { value, description });
    output("Environment", config.name, "The environment this stack is");
    output("Region", this.region, "The region it runs in");
    output("ApiUrl", api.httpApi.apiEndpoint, "The API's base URL");
    output("UserPoolId", auth.userPool.userPoolId, "The Cognito user pool");
    output("UserPoolClientId", auth.appClient.userPoolClientId, "The desktop app's Cognito app client (public, no secret)");
    output("PhoneClientId", auth.phoneClient.userPoolClientId, "The phone app's Cognito app client (public, no secret), which scripts/phone-app.mjs builds it with");
    output("RelayUrl", phones.url, "The phone relay's WebSocket address, which the phone app's page may connect to (its Content-Security-Policy)");
    output("TableName", data.table.tableName, "The DynamoDB table");
    output("PaymentWebhookSecretArn", payments.webhookSecret.secretArn, "The secret Stripe's webhook signing secret goes in");
    output("StripeSecretKeyName", config.stripeSecretKey, "Where in Secrets Manager the owner puts the environment's Stripe secret key");
    output("DownloadsUrl", distribution.url, "Where installers and the update feed are downloaded from (CloudFront)");
    output("DownloadsBucketName", distribution.bucket.bucketName, "The bucket a release uploads them to (scripts/release.mjs)");
    output("CatalogBucketName", sites.bucket.bucketName, "The bucket the site catalog is published to (scripts/catalog.mjs)");
    output("ReportsBucketName", reports.bucket.bucketName, "The bucket customers' problem reports are kept in (GET /admin/reports/{reportId} reads them)");
    output("CatalogKeyArn", sites.key.keyArn, "The KMS key that signs the site catalog: its public key is in the app (config/backend.json)");
    output("BackupBucketName", backups.bucket.bucketName, "The bucket the accounts' backups are in, each sealed on its computer (lib/backups.ts)");
    if (sites.publisher) output("CatalogPublisherRoleArn", sites.publisher.roleArn, "The role GitHub Actions publishes the site catalog with (.github/workflows/deploy.yml)");
    if (deployer) output("DeployerRoleArn", deployer.role.roleArn, "The role GitHub Actions deploys this stack with (.github/workflows/deploy.yml)");
    if (releaser) output("ReleaserRoleArn", releaser.role.roleArn, "The role GitHub Actions publishes the app's releases with (.github/workflows/release.yml)");
  }
}
