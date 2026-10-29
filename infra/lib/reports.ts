import { Duration } from "aws-cdk-lib";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import { BlockPublicAccess, Bucket, BucketEncryption, type CfnBucket, ObjectOwnership } from "aws-cdk-lib/aws-s3";
import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Auth } from "./auth.ts";
import type { Data } from "./data.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/** How long a report is kept: backend/src/lib/reports.ts' REPORT_DAYS, which its index item goes after. */
export const REPORT_DAYS = 90;

/**
 * The problems customers report from the app (docs/api-contract.md, POST /reports, POST
 * /reports/signed-out and the /admin/reports routes): from any screen, signed in or out, from any
 * app version; the owner lists them and reads one whole. And how their runs' sites ended (POST
 * /site-outcomes), counted a site a day for the owner's Site problems panel. Each report is kept in a private bucket of
 * its own for REPORT_DAYS, its index item in the table as long. The owner's routes refuse any
 * account but the owner's, as its token says (backend/src/lib/roles.ts).
 */
export class Reports extends Construct {
  readonly bucket: Bucket;

  constructor(scope: Construct, id: string, props: FeatureProps & { api: Api; data: Data; auth: Auth }) {
    super(scope, id);
    const { config, api, data, auth } = props;

    this.bucket = new Bucket(this, "Bucket", {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      objectOwnership: ObjectOwnership.BUCKET_OWNER_ENFORCED,
      encryption: BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      // A report is never overwritten: its key is its own new id.
      lifecycleRules: [{ id: "reports", prefix: "reports/", expiration: Duration.days(REPORT_DAYS), abortIncompleteMultipartUploadAfter: Duration.days(1) }],
      removalPolicy: config.dataRemovalPolicy,
    });
    (this.bucket.node.defaultChild as CfnBucket).overrideLogicalId("ReportsBucket");
    const environment = { TABLE_NAME: data.table.tableName, REPORTS_BUCKET: this.bucket.bucketName };

    // Counts the report against its day's limits and puts its index item (a transaction of updates
    // and a put), puts the report in the bucket, and takes back an index item whose report couldn't be put;
    // reads the account's terms for POST /site-outcomes.
    const create = new BackendFunction(this, "Create", { ...props, handler: "reportsCreate", description: "POST /reports, POST /reports/signed-out: a problem reported from the app; POST /site-outcomes: how a run's sites ended", environment });
    data.grant(create.role, "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem");
    create.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["s3:PutObject"], resources: [this.bucket.arnForObjects("reports/*")] }));
    // A few a day an account or installation, which the table holds to; signed out, open to anyone, so kept slower.
    api.route("POST", "/reports", create.function, { anyVersion: true, throttle: { rateLimit: 2, burstLimit: 5 } });
    api.route("POST", "/reports/signed-out", create.function, { open: true, anyVersion: true, throttle: { rateLimit: 1, burstLimit: 3 } });
    // How customers' runs' sites ended (backend/src/lib/siteOutcomes.ts), in the same function as the
    // stack's resources are few: each site's day of counts updated (made where it is the day's
    // first), and the account's day of outcomes counted, once its terms say they are sent, with the same grants; through POST
    // /reports' integration, a resource fewer, with a throttle of its own (the stage's).
    api.route("POST", "/site-outcomes", create.function, { anyVersion: true, sharing: "POST /reports" });

    // Reads the owner's partition and the reports' index, and the user pool's accounts for their emails.
    const list = new BackendFunction(this, "List", { ...props, handler: "adminReportsList", description: "GET /admin/reports: the problems customers reported", environment: { TABLE_NAME: data.table.tableName, USER_POOL_ID: auth.userPool.userPoolId } });
    data.grant(list.role, "dynamodb:Query");
    list.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["cognito-idp:ListUsers"], resources: [auth.userPool.userPoolArn] }));
    api.route("GET", "/admin/reports", list.function);

    // Reads the owner's partition, and a report from the bucket.
    const get = new BackendFunction(this, "Get", { ...props, handler: "adminReportsGet", description: "GET /admin/reports/{reportId}: a problem report whole", environment });
    data.grant(get.role, "dynamodb:Query");
    get.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["s3:GetObject"], resources: [this.bucket.arnForObjects("reports/*")] }));
    api.route("GET", "/admin/reports/{reportId}", get.function);
  }
}
