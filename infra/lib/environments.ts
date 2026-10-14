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
  /** Who the user pool's emails (sign-up codes, password resets) come from. */
  email: EmailSender;
  /** Who signs and publishes the site catalog (sites.ts). */
  catalog: CatalogPublishing;
  /**
   * The GitHub Actions environment whose jobs deploy this environment and publish its catalog
   * (.github/workflows/deploy.yml), trusted through GitHub's OpenID Connect provider as this
   * repository's jobs in that GitHub environment alone (github.ts); null where none does.
   */
  github: GitHubEnvironment | null;
  /**
   * Who each new device's code is emailed from (docs/aws-architecture.md, "Licensing and sharing",
   * measure 4), with Amazon SES. None means the environment can't be deployed: there is no other
   * way to send them, and no code means no new device can be used.
   */
  deviceCodes: DeviceCodeSender | null;
  /**
   * The name in Secrets Manager of the environment's Stripe secret key (docs/deployment.md, section 9),
   * which the owner puts there and which no deploy makes or reads: only the billing functions and
   * the webhook may, as they run. Dev's and staging's are test keys; prod's a test key, then at
   * launch its live one.
   */
  stripeSecretKey: string;
}

/**
 * An SES identity the device codes are sent from: verified in SES in `region`, which the function
 * that sends them may send as, and nothing else. Prod's is its own domain, verified with production
 * access, set up at launch (docs/deployment.md, section 10).
 */
export interface DeviceCodeSender {
  /** The address the codes come from: the identity itself, or an address of its domain. */
  from: string;
  /** The name shown with it, such as "OneProfile". */
  fromName?: string;
  /** The SES identity: the address `from` (verified on its own), or its domain. */
  identity: string;
  /** The region SES is set up in: the stack's, by default. */
  region?: string;
  /**
   * The account's SES is in its sandbox, where every recipient must be a verified identity too
   * (dev's test accounts' addresses), and SES also authorizes each send against the recipient's
   * identity: the function may then send to any identity of the account, from `from` alone.
   */
  sandbox?: boolean;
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

/** A GitHub repository's environment, whose jobs alone an AWS role trusts. */
export interface GitHubEnvironment {
  repository: GitHubRepository;
  /** The GitHub environment's name: the environment's own (dev, staging, prod). */
  environment: string;
}

/** A GitHub repository, as its name and as GitHub's OpenID Connect tokens name it in their `sub` claim. */
export interface GitHubRepository {
  /** Its owner and name, such as "toniojbusiness/prequal-checker". */
  name: string;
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
  subjectPrefix: "repo:toniojbusiness@266634719/prequal-checker@1418142176",
};

/** The deployer's roles: IAM Identity Center's AdministratorAccess (docs/deployment.md, section 3). */
const DEPLOYER = ["aws-reserved/sso.amazonaws.com/*AWSReservedSSO_AdministratorAccess_*"];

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
    email: { sender: "cognito" },
    // A mail.tm mailbox verified in SES, in its sandbox: codes go only to addresses verified there
    // too, such as the dev test accounts' own mailboxes (docs/deployment.md, section 10).
    deviceCodes: { from: "quietharbor@maxxspace.com", fromName: "OneProfile (dev)", identity: "quietharbor@maxxspace.com", sandbox: true },
    catalog: { signers: DEPLOYER },
    // Deployed on each push to master (.github/workflows/deploy-dev.yml).
    github: { repository: REPOSITORY, environment: "dev" },
    stripeSecretKey: "prequal-checker/dev/stripe-secret-key",
  },
  staging: {
    name: "staging",
    ...protectedData,
    logRetention: RetentionDays.ONE_MONTH,
    throttle: { rateLimit: 5, burstLimit: 10 },
    alarmEmail: ALARM_EMAIL,
    email: { sender: "cognito" },
    // Dev's mailbox, verified in SES, in the account's sandbox (as dev's): staging's test accounts
    // are verified there too. Once the sending domain is verified with production access, it can
    // move to an address of it (docs/deployment.md, section 10).
    deviceCodes: { from: "quietharbor@maxxspace.com", fromName: "OneProfile (staging)", identity: "quietharbor@maxxspace.com", sandbox: true },
    catalog: { signers: DEPLOYER },
    // Deployed by hand from the Actions tab (.github/workflows/deploy-staging.yml), from master alone.
    github: { repository: REPOSITORY, environment: "staging" },
    stripeSecretKey: "prequal-checker/staging/stripe-secret-key",
  },
  prod: {
    name: "prod",
    ...protectedData,
    logRetention: RetentionDays.THREE_MONTHS,
    throttle: { rateLimit: 20, burstLimit: 40 },
    alarmEmail: ALARM_EMAIL,
    // Cognito's own sender until the sending domain is verified in SES, before launch: then
    // { sender: "ses", from: "no-reply@<domain>", fromName: "OneProfile", verifiedDomain: "<domain>", sesRegion: "us-east-1" }.
    email: { sender: "cognito" },
    // The sending domain, verified in SES with production access, at launch (step 12): until then
    // prod can't be deployed (devices.ts refuses), rather than send codes from anywhere else. Then
    // { from: "no-reply@<domain>", fromName: "OneProfile", identity: "<domain>" }.
    deviceCodes: null,
    catalog: { signers: DEPLOYER },
    // As staging's: by hand from the Actions tab (.github/workflows/deploy-prod.yml), from master alone.
    github: { repository: REPOSITORY, environment: "prod" },
    stripeSecretKey: "prequal-checker/prod/stripe-secret-key",
  },
};

/**
 * Why `config` can't be deployed as it emails device codes, or null when it can: it must name a
 * sender, and prod's must be a domain out of SES's sandbox, as customers' own addresses aren't
 * verified identities.
 */
export function deviceCodesProblem(config: EnvironmentConfig): string | null {
  const sender = config.deviceCodes;
  if (!sender) {
    return `${config.name} emails each new device's code with Amazon SES, and names no sender: set deviceCodes in infra/lib/environments.ts to an identity verified in SES (docs/deployment.md, section 10). There is no other way to send them.`;
  }
  const domain = sender.from.split("@")[1];
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(sender.from) || (sender.identity !== sender.from && sender.identity !== domain)) {
    return `${config.name}'s device codes come from "${sender.from}", which isn't an address of the identity "${sender.identity}"`;
  }
  if (config.name === "prod" && (sender.identity.includes("@") || sender.sandbox)) {
    return "prod sends device codes from its own domain, verified in SES with production access: an address, or SES's sandbox, can't reach customers";
  }
  return null;
}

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
