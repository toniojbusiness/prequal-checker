import { RemovalPolicy } from "aws-cdk-lib";
import { RetentionDays } from "aws-cdk-lib/aws-logs";

/** The backend's environments, each its own stack: `-c env=<name>` picks one (dev by default). */
export const ENVIRONMENTS = ["dev", "staging", "prod"] as const;
export type EnvironmentName = (typeof ENVIRONMENTS)[number];

/**
 * How an environment differs from the others. Staging keeps its data as prod does, so a change
 * that would replace or delete the table or the user pool fails there first.
 */
export interface EnvironmentConfig {
  name: EnvironmentName;
  /** What deleting the stack, or a change that replaces them, does to the table, user pool and secret. */
  dataRemovalPolicy: RemovalPolicy;
  /** The table's point-in-time recovery: any second of the last 35 days can be restored. */
  pointInTimeRecovery: boolean;
  /** The table's and the user pool's deletion protection: neither can be deleted until it is turned off. */
  deletionProtection: boolean;
  /** The stack's termination protection: `cdk destroy` is refused until it is turned off. */
  terminationProtection: boolean;
  /** How long the functions' logs and the API's access logs are kept. */
  logRetention: RetentionDays;
  /** The API's steady and burst request rates, across all callers: a bound on what abuse can cost. */
  throttle: { rateLimit: number; burstLimit: number };
  /**
   * Where the API's 5xx alarm is emailed: its SNS topic's one subscription, which the address
   * confirms once from the email AWS sends it. Not a secret.
   */
  alarmEmail: string;
  /** Whether a deploy must name its AWS account and region (`-c account=... -c region=...`) rather than take the CLI's. */
  explicitTarget: boolean;
  /** Who signs and publishes the site catalog (sites.ts). */
  catalog: CatalogPublishing;
  /**
   * The GitHub Actions environment whose jobs deploy this environment and publish its catalog
   * (.github/workflows/deploy.yml) and publish its releases (release.yml), trusted through GitHub's
   * OpenID Connect provider as this repository's jobs in that GitHub environment, run from master,
   * alone (github.ts); null where none does.
   */
  github: GitHubEnvironment | null;
  /**
   * The name in Secrets Manager of the environment's Stripe secret key (docs/deployment.md, section 9),
   * which the owner puts there and which no deploy makes or reads: only the billing functions and
   * the webhook may, as they run. Dev's and staging's are test keys; prod's a test key, then at
   * launch its live one.
   */
  stripeSecretKey: string;
  /**
   * The domain its downloads distribution also answers at (distribution.ts), the download page's
   * address, or null for CloudFront's own domain alone. Its www name redirects to it. DNS is
   * elsewhere (Cloudflare: docs/deployment.md, "The download page's domain"), so the stack makes
   * no record; the certificate, for the domain and its www name, is requested by hand in ACM in
   * us-east-1, as CloudFront requires, and named here by its id alone, as no account id is in code.
   */
  domain: DownloadsDomain | null;
}

/** A domain the downloads distribution answers at, with its ACM certificate (us-east-1). */
export interface DownloadsDomain {
  /** The apex, such as "oneprofileapp.com": the page's address. Its www name redirects to it. */
  name: string;
  /** The id of its certificate in ACM, the end of its ARN (certificate/<id>), covering the name and its www name. */
  certificateId: string;
}

/**
 * Who may sign the environment's site catalog with its KMS key, and so publish one
 * (scripts/catalog.mjs): no function and no one else can (docs/aws-architecture.md, "Security model").
 */
export interface CatalogPublishing {
  /**
   * The deployer's roles, as names within the account, `*` for any characters: IAM Identity
   * Center's AdministratorAccess permission set, which `npm run catalog` runs with from a laptop.
   * The environment's GitHub jobs (`github`) sign too, with a publisher role of their own.
   */
  signers: string[];
}

/** A GitHub repository's environment, whose jobs alone, run from the repository's branch, an AWS role trusts. */
export interface GitHubEnvironment {
  repository: GitHubRepository;
  /** The GitHub environment's name: the environment's own (dev, staging, prod). */
  environment: string;
}

/** A GitHub repository, as its name and as GitHub's OpenID Connect tokens name it in their `sub` claim. */
export interface GitHubRepository {
  /** Its owner and name, such as "toniojbusiness/prequal-checker". */
  name: string;
  /** The branch whose runs alone may take an environment's roles, as tokens name it in their `ref` claim (`refs/heads/<branch>`). */
  branch: string;
  /**
   * The start of its tokens' `sub` claim, before `:environment:<name>` (GitHub's
   * `GET repos/{owner}/{repo}/actions/oidc/customization/sub` answers it as `sub_claim_prefix`).
   * This repository's subjects are immutable: they name the owner and the repository with their
   * numeric ids too, so a renamed or recreated one with the same name isn't trusted.
   */
  subjectPrefix: string;
}

/** This repository, whose workflows deploy each environment and publish its site catalog (.github/workflows/deploy.yml). */
export const REPOSITORY: GitHubRepository = {
  name: "toniojbusiness/prequal-checker",
  branch: "master",
  subjectPrefix: "repo:toniojbusiness@266634719/prequal-checker@1418142176",
};

/** The deployer's roles: IAM Identity Center's AdministratorAccess (docs/deployment.md, section 3). */
const DEPLOYER = ["aws-reserved/sso.amazonaws.com/*AWSReservedSSO_AdministratorAccess_*"];

/** Where every environment's alarm is emailed: the owner's own address. */
export const ALARM_EMAIL = "toniojbusiness@gmail.com";

const protectedData = {
  dataRemovalPolicy: RemovalPolicy.RETAIN,
  pointInTimeRecovery: true,
  deletionProtection: true,
  terminationProtection: true,
  explicitTarget: true,
} as const;

export const environments: Record<EnvironmentName, EnvironmentConfig> = {
  dev: {
    name: "dev",
    dataRemovalPolicy: RemovalPolicy.DESTROY,
    pointInTimeRecovery: false,
    deletionProtection: false,
    terminationProtection: false,
    logRetention: RetentionDays.ONE_WEEK,
    throttle: { rateLimit: 5, burstLimit: 10 },
    alarmEmail: ALARM_EMAIL,
    explicitTarget: false,
    catalog: { signers: DEPLOYER },
    // Deployed on each push to master (.github/workflows/deploy-dev.yml).
    github: { repository: REPOSITORY, environment: "dev" },
    stripeSecretKey: "prequal-checker/dev/stripe-secret-key",
    domain: null,
  },
  staging: {
    name: "staging",
    ...protectedData,
    logRetention: RetentionDays.ONE_MONTH,
    throttle: { rateLimit: 5, burstLimit: 10 },
    alarmEmail: ALARM_EMAIL,
    catalog: { signers: DEPLOYER },
    // Deployed by hand from the Actions tab (.github/workflows/deploy-staging.yml), from master alone.
    github: { repository: REPOSITORY, environment: "staging" },
    stripeSecretKey: "prequal-checker/staging/stripe-secret-key",
    domain: null,
  },
  prod: {
    name: "prod",
    ...protectedData,
    logRetention: RetentionDays.THREE_MONTHS,
    throttle: { rateLimit: 20, burstLimit: 40 },
    alarmEmail: ALARM_EMAIL,
    catalog: { signers: DEPLOYER },
    // As staging's: by hand from the Actions tab (.github/workflows/deploy-prod.yml), from master alone.
    github: { repository: REPOSITORY, environment: "prod" },
    stripeSecretKey: "prequal-checker/prod/stripe-secret-key",
    // Registered and its DNS at Cloudflare; its certificate requested in ACM on 2026-10-26.
    domain: { name: "oneprofileapp.com", certificateId: "4e5323bc-3983-4e43-a8d4-84f3b66ee51b" },
  },
};

/** The environment `value` names, or why it names none. */
export function environmentNamed(value: unknown): EnvironmentConfig {
  if (typeof value === "string" && (ENVIRONMENTS as readonly string[]).includes(value)) return environments[value as EnvironmentName];
  throw new Error(`-c env takes one of ${ENVIRONMENTS.join(", ")}, not "${String(value)}"`);
}

/**
 * The AWS account and region a stack deploys to: `-c account` and `-c region`, or the
 * CDK_DEPLOY_ACCOUNT and CDK_DEPLOY_REGION environment variables, or for dev, the CLI's own (its
 * profile's). Staging and prod must name both, so that a deploy with the wrong credentials at
 * hand fails rather than lands in another account. Neither is ever written in code: with neither
 * known (a synth without credentials), the stack is environment-agnostic.
 */
export function deployTarget(config: EnvironmentConfig, context: { account?: unknown; region?: unknown }, env: NodeJS.ProcessEnv = process.env): { account?: string; region?: string } {
  const named = (value: unknown, fallback: string | undefined) => (typeof value === "string" && value ? value : fallback || undefined);
  const account = named(context.account, env.CDK_DEPLOY_ACCOUNT);
  const region = named(context.region, env.CDK_DEPLOY_REGION);
  if (account !== undefined && !/^\d{12}$/.test(account)) throw new Error(`-c account takes a 12-digit AWS account id, not "${account}"`);
  if (region !== undefined && !/^[a-z]{2}(-[a-z]+)+-\d+$/.test(region)) throw new Error(`-c region takes an AWS region such as us-east-1, not "${region}"`);
  if (config.explicitTarget && (account === undefined || region === undefined)) {
    throw new Error(`${config.name} deploys name their AWS account and region: set CDK_DEPLOY_ACCOUNT and CDK_DEPLOY_REGION, or add -c account=<12-digit id> -c region=<region> (docs/deployment.md)`);
  }
  return { account: account ?? env.CDK_DEFAULT_ACCOUNT, region: region ?? env.CDK_DEFAULT_REGION };
}
