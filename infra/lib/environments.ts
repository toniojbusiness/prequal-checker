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
  /** Whether the API's 5xx alarm is made (an alarm costs $0.10 a month). */
  alarms: boolean;
  /** Whether a deploy must name its AWS account and region (`-c account=... -c region=...`) rather than take the CLI's. */
  explicitTarget: boolean;
  /** Who the user pool's emails (sign-up codes, password resets) come from. */
  email: EmailSender;
}

/**
 * Cognito's own sender, which needs no setup but sends at most 50 emails a day from
 * no-reply@verificationemail.com: enough for dev and staging. Or Amazon SES, from an address of a
 * domain verified in SES (with SES production access), which prod moves to before launch
 * (docs/deployment.md, "Email from your own domain"). Changing it updates the user pool in place.
 */
export type EmailSender =
  | { sender: "cognito" }
  | {
      sender: "ses";
      /** The address the emails come from, such as no-reply@example.com: of `verifiedDomain`. */
      from: string;
      /** The name shown with it, such as "OneProfile". */
      fromName?: string;
      /** Where a reply goes, if not to `from`. */
      replyTo?: string;
      /** The domain verified in SES that `from` is in. */
      verifiedDomain: string;
      /** The region SES is set up in. */
      sesRegion: string;
    };

const protectedData = {
  dataRemovalPolicy: RemovalPolicy.RETAIN,
  pointInTimeRecovery: true,
  deletionProtection: true,
  terminationProtection: true,
  alarms: true,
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
    alarms: false,
    explicitTarget: false,
    email: { sender: "cognito" },
  },
  staging: {
    name: "staging",
    ...protectedData,
    logRetention: RetentionDays.ONE_MONTH,
    throttle: { rateLimit: 5, burstLimit: 10 },
    email: { sender: "cognito" },
  },
  prod: {
    name: "prod",
    ...protectedData,
    logRetention: RetentionDays.THREE_MONTHS,
    throttle: { rateLimit: 20, burstLimit: 40 },
    // Cognito's own sender until the sending domain is verified in SES, before launch: then
    // { sender: "ses", from: "no-reply@<domain>", fromName: "OneProfile", verifiedDomain: "<domain>", sesRegion: "us-east-1" }.
    email: { sender: "cognito" },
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
