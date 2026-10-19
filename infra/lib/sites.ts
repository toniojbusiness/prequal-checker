import { Aws, Duration, Stack } from "aws-cdk-lib";
import { AccountRootPrincipal, PolicyDocument, PolicyStatement, Role } from "aws-cdk-lib/aws-iam";
import { type CfnKey, Key, KeySpec, KeyUsage } from "aws-cdk-lib/aws-kms";
import { BlockPublicAccess, Bucket, BucketEncryption, type CfnBucket, ObjectOwnership } from "aws-cdk-lib/aws-s3";
import { Construct } from "constructs";
import type { Api } from "./api.ts";
import type { Data } from "./data.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";
import { gitHubPrincipal } from "./github.ts";

/**
 * What a key administrator may do with the catalog key: everything but use it (no Sign, and no
 * grant, which could give Sign), so a role of the account can't sign a catalog unless the key's
 * policy names it.
 */
const KEY_ADMINISTRATION = [
  "kms:CreateAlias",
  "kms:UpdateAlias",
  "kms:DeleteAlias",
  "kms:Describe*",
  "kms:Get*",
  "kms:List*",
  "kms:PutKeyPolicy",
  "kms:UpdateKeyDescription",
  "kms:EnableKey",
  "kms:DisableKey",
  "kms:TagResource",
  "kms:UntagResource",
  "kms:ScheduleKeyDeletion",
  "kms:CancelKeyDeletion",
  "kms:RevokeGrant",
  "kms:RetireGrant",
];

/**
 * What the backend protects (Phase 6, docs/api-contract.md). The site catalog: its signing key
 * (KMS, ECDSA P-256), whose public key the app is built with and checks every catalog against, and
 * which only the deployer, the publishing workflow and the release workflow (whose Mac update the
 * app checks against it too, src/main/updateSignature.ts) may sign with; the private, versioned bucket
 * the signed catalogs are published to (scripts/catalog.mjs); GET /sites, which hands the current
 * one to an account that may use the app, on one of its active devices; and the GitHub workflow's
 * role, which may upload a catalog and sign one, and nothing else. And POST /profiles/claim, the
 * plan's people.
 */
export class Sites extends Construct {
  readonly key: Key;
  readonly bucket: Bucket;
  /** The publishing workflow's role, where the environment has GitHub jobs (EnvironmentConfig.github). */
  readonly publisher: Role | null = null;

  constructor(scope: Construct, id: string, props: FeatureProps & { api: Api; data: Data }) {
    super(scope, id);
    const { config, prefix, api, data } = props;
    const role = (name: string) => `arn:${Aws.PARTITION}:iam::${Aws.ACCOUNT_ID}:role/${name}`;
    // Named, so the key's policy can name it without depending on it (the role's policy names the key).
    const publisherName = `${prefix}-catalog-publisher`;
    // And the releaser (github.ts), which signs the Mac's update (scripts/release.mjs) but can't publish a catalog.
    const signers = [...(config.github ? [role(publisherName), role(`${prefix}-releaser`)] : []), ...config.catalog.signers.map(role)];

    this.key = new Key(this, "Key", {
      description: `${prefix}: signs the site catalog, which the app checks against the key's public key`,
      alias: `alias/${prefix}-catalog`,
      keySpec: KeySpec.ECC_NIST_P256,
      keyUsage: KeyUsage.SIGN_VERIFY,
      // Part of the data: every app built for the environment carries its public key, and a new
      // key would make them refuse every catalog until they are updated.
      removalPolicy: config.dataRemovalPolicy,
      pendingWindow: Duration.days(7),
      policy: new PolicyDocument({
        statements: [
          new PolicyStatement({ sid: "Administer", principals: [new AccountRootPrincipal()], actions: KEY_ADMINISTRATION, resources: ["*"] }),
          new PolicyStatement({ sid: "SignCatalogs", principals: [new AccountRootPrincipal()], actions: ["kms:Sign"], resources: ["*"], conditions: { ArnLike: { "aws:PrincipalArn": signers } } }),
        ],
      }),
    });
    (this.key.node.defaultChild as CfnKey).overrideLogicalId("CatalogKey");

    this.bucket = new Bucket(this, "Bucket", {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      objectOwnership: ObjectOwnership.BUCKET_OWNER_ENFORCED,
      encryption: BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      // current.json overwritten by mistake can be brought back for 90 days; each version's files are never overwritten.
      versioned: true,
      lifecycleRules: [{ id: "old-versions", noncurrentVersionExpiration: Duration.days(90), abortIncompleteMultipartUploadAfter: Duration.days(7) }],
      removalPolicy: config.dataRemovalPolicy,
    });
    (this.bucket.node.defaultChild as CfnBucket).overrideLogicalId("CatalogBucket");

    // Checks the account and the device in its partition, reads which catalog is current, and signs a
    // link to its script with its own credentials. Listing tells a catalog not published yet (404)
    // from a refusal.
    const sites = new BackendFunction(this, "List", {
      ...props,
      handler: "sites",
      description: "GET /sites: the signed site catalog, for an account that may use the app",
      environment: { TABLE_NAME: data.table.tableName, CATALOG_BUCKET: this.bucket.bucketName },
    });
    data.grant(sites.role, "dynamodb:Query");
    sites.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["s3:GetObject"], resources: [this.bucket.arnForObjects("catalog/*")] }));
    sites.role.addToPrincipalPolicy(new PolicyStatement({ actions: ["s3:ListBucket"], resources: [this.bucket.bucketArn] }));
    api.route("GET", "/sites", sites.function);

    // Reads the account's partition and its plan (seeding it the first time); claims a person (a
    // transaction of a put and an update), keyed with the fingerprint secret; moves a claim (a
    // partial one completed, a person corrected or swapped: a transaction of a delete, a put and,
    // counting a correction or a swap, an update), and binds one to its profile, or makes a draft
    // a run's (an update). POST /profiles/release too, in the same function, as the stack's
    // resources are few: a removed profile's drafts given back (a transaction of their deletes and
    // the account's count lowered).
    const claim = new BackendFunction(this, "Claim", {
      ...props,
      handler: "profilesClaim",
      description: "POST /profiles/claim: claims a person against the plan's; POST /profiles/release: a removed profile's drafts given back",
      environment: { TABLE_NAME: data.table.tableName, FINGERPRINT_SECRET_ARN: data.fingerprintSecret.secretArn },
    });
    data.grant(claim.role, "dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem");
    data.fingerprintSecret.grantRead(claim.role);
    api.route("POST", "/profiles/claim", claim.function);
    api.route("POST", "/profiles/release", claim.function);

    const github = config.github;
    if (github) {
      this.publisher = new Role(this, "Publisher", {
        roleName: publisherName,
        description: `${prefix}: GitHub Actions publishing the site catalog (${github.repository.name}, its ${github.environment} environment)`,
        maxSessionDuration: Duration.hours(1),
        assumedBy: gitHubPrincipal(github),
      });
      this.publisher.addToPrincipalPolicy(new PolicyStatement({ actions: ["s3:GetObject", "s3:PutObject"], resources: [this.bucket.arnForObjects("catalog/*")] }));
      this.publisher.addToPrincipalPolicy(new PolicyStatement({ actions: ["s3:ListBucket"], resources: [this.bucket.bucketArn] }));
      this.publisher.addToPrincipalPolicy(new PolicyStatement({ actions: ["kms:Sign"], resources: [this.key.keyArn] }));
      // The script finds the bucket and the key in the stack's outputs, as the deployer's run does.
      this.publisher.addToPrincipalPolicy(new PolicyStatement({ actions: ["cloudformation:DescribeStacks"], resources: [Stack.of(this).formatArn({ service: "cloudformation", resource: "stack", resourceName: `${Stack.of(this).stackName}/*` })] }));
    }
  }
}
