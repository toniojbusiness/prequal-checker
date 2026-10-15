import { Aws, Duration, Stack } from "aws-cdk-lib";
import { FederatedPrincipal, PolicyStatement, Role } from "aws-cdk-lib/aws-iam";
import type { IKey } from "aws-cdk-lib/aws-kms";
import type { IBucket } from "aws-cdk-lib/aws-s3";
import { Construct } from "constructs";
import type { GitHubEnvironment } from "./environments.ts";
import type { FeatureProps } from "./feature.ts";

/** GitHub Actions' OpenID Connect provider: made once an account (docs/deployment.md, section 15), and trusted by each environment's GitHub roles. */
export const GITHUB_OIDC = "token.actions.githubusercontent.com";

/** The CDK bootstrap's qualifier (docs/deployment.md, section 4): the default. */
const CDK_QUALIFIER = "hnb659fds";

/**
 * GitHub Actions' jobs of `github`'s repository in its GitHub environment alone, as GitHub's OpenID
 * Connect tokens name them: a token of another repository, another environment, or a job with no
 * environment is refused.
 */
export function gitHubPrincipal(github: GitHubEnvironment): FederatedPrincipal {
  return new FederatedPrincipal(
    `arn:${Aws.PARTITION}:iam::${Aws.ACCOUNT_ID}:oidc-provider/${GITHUB_OIDC}`,
    { StringEquals: { [`${GITHUB_OIDC}:aud`]: "sts.amazonaws.com", [`${GITHUB_OIDC}:sub`]: `${github.repository.subjectPrefix}:environment:${github.environment}` } },
    "sts:AssumeRoleWithWebIdentity",
  );
}

/**
 * The role GitHub Actions deploys the environment with (.github/workflows/deploy.yml), trusted as
 * its GitHub environment's jobs alone. It may change this stack and no other: it creates, reads
 * and runs the stack's change sets itself, handing CloudFormation the CDK bootstrap's execution
 * role (it may not assume the bootstrap's deploy role, which could deploy any stack of the
 * account, so the CDK CLI goes on with its own credentials), and uploads the stack's code to the
 * bootstrap's bucket. After a deploy it may read the catalog key's public key (for
 * config/backend.json) and publish the terms and the billing pages to the downloads bucket; and
 * it publishes the app's releases there (.github/workflows/release.yml), reading the feeds
 * published before.
 */
export class Deployer extends Construct {
  readonly role: Role;

  constructor(scope: Construct, id: string, props: FeatureProps & { github: GitHubEnvironment; downloads: IBucket; catalogKey: IKey }) {
    super(scope, id);
    const { prefix, github, downloads, catalogKey } = props;
    const stack = Stack.of(this);
    this.role = new Role(this, "Role", {
      roleName: `${prefix}-deployer`,
      description: `${prefix}: GitHub Actions deploying it (${github.repository.name}, its ${github.environment} environment)`,
      maxSessionDuration: Duration.hours(1),
      assumedBy: gitHubPrincipal(github),
    });
    const allow = (actions: string[], resources: string[], conditions?: Record<string, Record<string, string>>) => this.role.addToPrincipalPolicy(new PolicyStatement({ actions, resources, ...(conditions ? { conditions } : {}) }));
    const assets = `arn:${Aws.PARTITION}:s3:::cdk-${CDK_QUALIFIER}-assets-${Aws.ACCOUNT_ID}-${Aws.REGION}`;

    allow(
      [
        "cloudformation:DescribeStacks",
        "cloudformation:DescribeStackEvents",
        "cloudformation:DescribeStackResources",
        "cloudformation:ListStackResources",
        "cloudformation:GetTemplate",
        "cloudformation:GetTemplateSummary",
        "cloudformation:CreateChangeSet",
        "cloudformation:DescribeChangeSet",
        "cloudformation:ExecuteChangeSet",
        "cloudformation:DeleteChangeSet",
        "cloudformation:ListChangeSets",
        "cloudformation:UpdateTerminationProtection",
      ],
      [stack.formatArn({ service: "cloudformation", resource: "stack", resourceName: `${stack.stackName}/*` })],
    );
    // What the CDK CLI reads of the bootstrap: its stack, and its version, which the template checks.
    allow(["cloudformation:DescribeStacks"], [stack.formatArn({ service: "cloudformation", resource: "stack", resourceName: "CDKToolkit/*" })]);
    allow(["ssm:GetParameter", "ssm:GetParameters"], [stack.formatArn({ service: "ssm", resource: "parameter", resourceName: `cdk-bootstrap/${CDK_QUALIFIER}/version` })]);
    allow(["iam:PassRole"], [`arn:${Aws.PARTITION}:iam::${Aws.ACCOUNT_ID}:role/cdk-${CDK_QUALIFIER}-cfn-exec-role-${Aws.ACCOUNT_ID}-${Aws.REGION}`], { StringEquals: { "iam:PassedToService": "cloudformation.amazonaws.com" } });
    allow(["s3:GetObject", "s3:PutObject"], [`${assets}/*`]);
    allow(["s3:ListBucket", "s3:GetBucketLocation", "s3:GetEncryptionConfiguration"], [assets]);

    allow(["kms:GetPublicKey"], [catalogKey.keyArn]);
    allow(["s3:PutObject"], [downloads.arnForObjects("legal/*"), downloads.arnForObjects("billing/*")]);
    allow(["s3:GetObject", "s3:PutObject"], [downloads.arnForObjects("releases/*")]);
  }
}
