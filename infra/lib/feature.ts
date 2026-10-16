import { Duration, RemovalPolicy } from "aws-cdk-lib";
import { Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { ApplicationLogLevel, Architecture, Code, Function as LambdaFunction, LoggingFormat, Runtime, SystemLogLevel } from "aws-cdk-lib/aws-lambda";
import { LogGroup } from "aws-cdk-lib/aws-logs";
import { Construct } from "constructs";
import type { BackendCode } from "./backendCode.ts";
import type { EnvironmentConfig } from "./environments.ts";

/** What every feature construct (auth.ts, api.ts, account.ts, ...) is given. */
export interface FeatureProps {
  config: EnvironmentConfig;
  code: BackendCode;
  /** `prequal-checker-<env>`, which every resource's name starts with. */
  prefix: string;
}

/**
 * A Lambda function running backend/src/handlers/<handler>.ts, with its own log group and its own
 * role, which may only write that log group: a feature grants it whatever else it needs (a table's
 * read, a secret) and nothing more.
 */
export class BackendFunction extends Construct {
  readonly function: LambdaFunction;
  readonly role: Role;

  constructor(scope: Construct, id: string, props: FeatureProps & { handler: string; description: string; environment?: Record<string, string>; timeout?: Duration; memorySize?: number }) {
    super(scope, id);
    const { config, code, prefix, handler, description } = props;
    const name = `${prefix}-${handler}`;
    const logGroup = new LogGroup(this, "Logs", { logGroupName: `/aws/lambda/${name}`, retention: config.logRetention, removalPolicy: RemovalPolicy.DESTROY });
    this.role = new Role(this, "Role", { assumedBy: new ServicePrincipal("lambda.amazonaws.com"), description: `${name}: its own logs, and what its feature grants` });
    logGroup.grantWrite(this.role);
    this.function = new LambdaFunction(this, "Function", {
      functionName: name,
      description,
      runtime: Runtime.NODEJS_24_X,
      architecture: Architecture.ARM_64,
      handler: "index.handler",
      code: Code.fromAsset(code.folder(handler)),
      // 256 MB, or a feature's own (one reading the whole table).
      memorySize: props.memorySize ?? 256,
      // 10 seconds, or a feature's own (one waiting on a payment provider's calls).
      timeout: props.timeout ?? Duration.seconds(10),
      role: this.role,
      logGroup,
      loggingFormat: LoggingFormat.JSON,
      applicationLogLevelV2: ApplicationLogLevel.INFO,
      systemLogLevelV2: SystemLogLevel.INFO,
      environment: { APP_ENV: config.name, SERVICE_VERSION: code.version, NODE_OPTIONS: "--enable-source-maps", ...props.environment },
    });
  }
}
