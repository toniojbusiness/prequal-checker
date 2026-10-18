import { Duration } from "aws-cdk-lib";
import { AnyPrincipal, Effect, PolicyStatement } from "aws-cdk-lib/aws-iam";
import { BlockPublicAccess, Bucket, BucketEncryption, type CfnBucket, ObjectOwnership } from "aws-cdk-lib/aws-s3";
import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Data } from "./data.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * The accounts' backups of their profiles (docs/api-contract.md, the /backup routes;
 * docs/aws-architecture.md, "Backups, as built"): a private, versioned, encrypted bucket holding one
 * object an account, sealed on the computer with a key made from the user's backup passphrase, which
 * the backend never has. Its functions say where an account's backup is and hand out links to
 * upload and download it (signed with their own credentials, for a few minutes), list its
 * versions, and delete it. Every upload is a new version: one replaced is kept 30 days, and the 10
 * replaced last are kept however old, so a bad upload can be rolled back.
 */
export class Backups extends Construct {
  readonly bucket: Bucket;

  constructor(scope: Construct, id: string, props: FeatureProps & { api: Api; data: Data }) {
    super(scope, id);
    const { config, api, data } = props;

    this.bucket = new Bucket(this, "Bucket", {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      objectOwnership: ObjectOwnership.BUCKET_OWNER_ENFORCED,
      encryption: BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      versioned: true,
      lifecycleRules: [{ id: "replaced-backups", noncurrentVersionExpiration: Duration.days(30), noncurrentVersionsToRetain: 10, abortIncompleteMultipartUploadAfter: Duration.days(1), expiredObjectDeleteMarker: true }],
      // Customers' backups: kept as the table is, as a laptop lost may be restored from one any day.
      removalPolicy: config.dataRemovalPolicy,
    });
    (this.bucket.node.defaultChild as CfnBucket).overrideLogicalId("BackupBucket");
    // Every upload names the version it replaces, or that there is none (S3's conditional writes),
    // so none is ever written over another computer's unseen, whoever signed its link.
    this.bucket.addToResourcePolicy(
      new PolicyStatement({
        sid: "ConditionalWritesOnly",
        effect: Effect.DENY,
        principals: [new AnyPrincipal()],
        actions: ["s3:PutObject"],
        resources: [this.bucket.arnForObjects("*")],
        conditions: { Null: { "s3:if-match": "true", "s3:if-none-match": "true" } },
      }),
    );

    const objects = this.bucket.arnForObjects("backups/*");
    const environment = { TABLE_NAME: data.table.tableName, BACKUP_BUCKET: this.bucket.bucketName };
    const backend = (name: string, handler: string, description: string, actions: Array<{ actions: string[]; resource: string }>) => {
      const fn = new BackendFunction(this, name, { ...props, handler, description, environment });
      // The account's partition, for the account checks.
      data.grant(fn.role, "dynamodb:Query");
      for (const { actions: allowed, resource } of actions) fn.role.addToPrincipalPolicy(new PolicyStatement({ actions: allowed, resources: [resource] }));
      return fn.function;
    };

    // Reads the newest version's head (listing, so a backup not made yet is a 404, not a refusal) and signs a link to download it.
    const read = [{ actions: ["s3:GetObject", "s3:GetObjectVersion"], resource: objects }, { actions: ["s3:ListBucket"], resource: this.bucket.bucketArn }];
    api.route("GET", "/backup", backend("Get", "backupGet", "GET /backup: the account's backup now, and a link to download it", read));
    api.route("GET", "/backup/versions", backend("Versions", "backupVersions", "GET /backup/versions: the versions of the account's backup kept", [{ actions: ["s3:ListBucketVersions"], resource: this.bucket.bucketArn }]));
    api.route("GET", "/backup/versions/{versionId}", backend("Version", "backupVersion", "GET /backup/versions/{versionId}: one version of the account's backup, and a link to download it", read));
    // Signs a link that puts the account's backup: its size, bytes and the version it replaces fixed
    // in it. S3 takes a write naming the ETag it replaces (If-Match) only from a signer that may also
    // read the object, as its answer says whether the ETag is the object's.
    api.route("POST", "/backup/upload", backend("Upload", "backupUpload", "POST /backup/upload: a link to upload the account's backup", [{ actions: ["s3:GetObject", "s3:PutObject"], resource: objects }]));
    // Lists every version and deletes each.
    api.route(
      "DELETE",
      "/backup",
      backend("Delete", "backupDelete", "DELETE /backup: deletes the account's backup, every version", [
        { actions: ["s3:ListBucketVersions"], resource: this.bucket.bucketArn },
        { actions: ["s3:DeleteObject", "s3:DeleteObjectVersion"], resource: objects },
      ]),
    );
  }
}
