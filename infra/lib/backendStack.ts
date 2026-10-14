import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps, Tags } from "aws-cdk-lib";
import { AccessLogFormat } from "aws-cdk-lib/aws-apigateway";
import { HttpApi, HttpMethod, HttpNoneAuthorizer, HttpStage, LogGroupLogDestination } from "aws-cdk-lib/aws-apigatewayv2";
import { HttpUserPoolAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { Alarm, ComparisonOperator, TreatMissingData } from "aws-cdk-lib/aws-cloudwatch";
import { SnsAction } from "aws-cdk-lib/aws-cloudwatch-actions";
import { AccountRecovery, FeaturePlan, Mfa, UserPool, UserPoolClientIdentityProvider, UserPoolEmail, VerificationEmailStyle } from "aws-cdk-lib/aws-cognito";
import { AttributeType, BillingMode, Table } from "aws-cdk-lib/aws-dynamodb";
import { Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { ApplicationLogLevel, Architecture, Code, Function as LambdaFunction, LoggingFormat, Runtime, SystemLogLevel } from "aws-cdk-lib/aws-lambda";
import { LogGroup } from "aws-cdk-lib/aws-logs";
import { Secret } from "aws-cdk-lib/aws-secretsmanager";
import { Topic } from "aws-cdk-lib/aws-sns";
import { EmailSubscription } from "aws-cdk-lib/aws-sns-subscriptions";
import type { Construct } from "constructs";
import type { BackendCode } from "./backendCode.ts";
import type { EnvironmentConfig } from "./environments.ts";

export interface BackendStackProps extends StackProps {
  config: EnvironmentConfig;
  code: BackendCode;
  /** Where the API's alarm is emailed: the address confirms the subscription once. */
  alarmEmail?: string;
}

/**
 * One environment's backend: the HTTP API and its functions, the Cognito user pool that signs
 * customers in, the DynamoDB table of their accounts, devices and subscriptions, the secret the
 * payment provider's webhooks will be checked with, and their logs. docs/aws-architecture.md
 * describes each and how the environments differ.
 */
export class BackendStack extends Stack {
  constructor(scope: Construct, id: string, props: BackendStackProps) {
    const { config, code, alarmEmail, ...stackProps } = props;
    super(scope, id, { ...stackProps, terminationProtection: config.terminationProtection, description: `Prequal Checker backend (${config.name})` });
    const prefix = `prequal-checker-${config.name}`;
    Tags.of(this).add("app", "prequal-checker");
    Tags.of(this).add("environment", config.name);

    // The accounts: one table for every kind of item, keyed as docs/aws-architecture.md lays out.
    const table = new Table(this, "Table", {
      tableName: prefix,
      partitionKey: { name: "PK", type: AttributeType.STRING },
      sortKey: { name: "SK", type: AttributeType.STRING },
      // On demand, and encrypted at rest with a key AWS owns (the default, at no cost).
      billingMode: BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: config.pointInTimeRecovery },
      deletionProtection: config.deletionProtection,
      removalPolicy: config.dataRemovalPolicy,
      // Items that only matter for a while (a payment webhook's event id, kept to ignore its retries) go by themselves.
      timeToLiveAttribute: "expiresAt",
    });
    // Looking items up by something other than their owner: a device by its installation, a subscription by the payment provider's customer.
    table.addGlobalSecondaryIndex({
      indexName: "GSI1",
      partitionKey: { name: "GSI1PK", type: AttributeType.STRING },
      sortKey: { name: "GSI1SK", type: AttributeType.STRING },
    });

    // Signing in. The app is a public client: it holds no secret, as anything in it can be read.
    const userPool = new UserPool(this, "UserPool", {
      userPoolName: prefix,
      // Free up to 10,000 monthly users; the paid Plus plan's threat protection isn't needed at this size.
      featurePlan: FeaturePlan.ESSENTIALS,
      // Turned on once the app can sign customers up: until then an administrator makes accounts.
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      signInCaseSensitive: false,
      autoVerify: { email: true },
      // A changed email takes effect only once its code is entered, so an unverified address can't take an account over.
      keepOriginal: { email: true },
      standardAttributes: { email: { required: true, mutable: true } },
      passwordPolicy: { minLength: 12, requireLowercase: true, requireUppercase: true, requireDigits: true, requireSymbols: true, tempPasswordValidity: Duration.days(3), passwordHistorySize: 5 },
      mfa: Mfa.OPTIONAL,
      mfaSecondFactor: { otp: true, sms: false },
      accountRecovery: AccountRecovery.EMAIL_ONLY,
      email: UserPoolEmail.withCognito(),
      userVerification: { emailStyle: VerificationEmailStyle.CODE, emailSubject: "Your Prequal Checker code", emailBody: "Your Prequal Checker verification code is {####}" },
      deletionProtection: config.deletionProtection,
      removalPolicy: config.dataRemovalPolicy,
    });
    const appClient = userPool.addClient("DesktopClient", {
      userPoolClientName: `${prefix}-desktop`,
      generateSecret: false,
      // SRP never sends the password. The OAuth code flow, for Cognito's hosted sign-in, is turned on if the app signs in with it.
      authFlows: { userSrp: true },
      disableOAuth: true,
      supportedIdentityProviders: [UserPoolClientIdentityProvider.COGNITO],
      preventUserExistenceErrors: true,
      enableTokenRevocation: true,
      accessTokenValidity: Duration.hours(1),
      idTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(30),
    });

    // The payment provider's webhook signing secret: a random value no webhook can match until the
    // provider's own is put in it (docs/deployment.md). No function may read it yet.
    const webhookSecret = new Secret(this, "PaymentWebhookSecret", {
      description: `Prequal Checker (${config.name}): the payment provider's webhook signing secret`,
      generateSecretString: { passwordLength: 64, excludePunctuation: true },
      removalPolicy: config.dataRemovalPolicy,
    });

    /** A function running backend/src/handlers/<name>.ts, with its own role, which may only write its own logs. */
    const handler = (name: string, description: string) => {
      const logGroup = new LogGroup(this, `${name}Logs`, { logGroupName: `/aws/lambda/${prefix}-${name}`, retention: config.logRetention, removalPolicy: RemovalPolicy.DESTROY });
      const role = new Role(this, `${name}Role`, { assumedBy: new ServicePrincipal("lambda.amazonaws.com"), description: `${prefix}-${name}: its own logs only` });
      logGroup.grantWrite(role);
      return new LambdaFunction(this, `${name}Function`, {
        functionName: `${prefix}-${name}`,
        description,
        runtime: Runtime.NODEJS_24_X,
        architecture: Architecture.ARM_64,
        handler: "index.handler",
        code: Code.fromAsset(code.folder(name)),
        memorySize: 256,
        timeout: Duration.seconds(10),
        role,
        logGroup,
        loggingFormat: LoggingFormat.JSON,
        applicationLogLevelV2: ApplicationLogLevel.INFO,
        systemLogLevelV2: SystemLogLevel.INFO,
        environment: { APP_ENV: config.name, SERVICE_VERSION: code.version, NODE_OPTIONS: "--enable-source-maps" },
      });
    };
    const health = handler("health", "GET /health: the backend answers");
    const me = handler("me", "GET /me: the signed-in caller");

    // The API. Every route takes a Cognito access token unless it says otherwise, as /health does.
    // No CORS: the desktop app calls it from its main process, never from a web page.
    const authorizer = new HttpUserPoolAuthorizer("CognitoJwt", userPool, { userPoolClients: [appClient], identitySource: ["$request.header.Authorization"] });
    const api = new HttpApi(this, "Api", { apiName: prefix, description: `Prequal Checker API (${config.name})`, createDefaultStage: false, defaultAuthorizer: authorizer });
    const accessLogs = new LogGroup(this, "ApiAccessLogs", { logGroupName: `/aws/apigateway/${prefix}`, retention: config.logRetention, removalPolicy: RemovalPolicy.DESTROY });
    new HttpStage(this, "DefaultStage", {
      httpApi: api,
      stageName: "$default",
      autoDeploy: true,
      throttle: config.throttle,
      // A line a request: who asked what and how it went, never a header or body.
      accessLogSettings: {
        destination: new LogGroupLogDestination(accessLogs),
        format: AccessLogFormat.custom(
          JSON.stringify({
            requestId: "$context.requestId",
            time: "$context.requestTime",
            route: "$context.routeKey",
            status: "$context.status",
            latencyMs: "$context.responseLatency",
            responseLength: "$context.responseLength",
            sourceIp: "$context.identity.sourceIp",
            userAgent: "$context.identity.userAgent",
            userId: "$context.authorizer.claims.sub",
            authorizerError: "$context.authorizer.error",
            integrationError: "$context.integrationErrorMessage",
          }),
        ),
      },
    });
    api.addRoutes({ path: "/health", methods: [HttpMethod.GET], integration: new HttpLambdaIntegration("Health", health), authorizer: new HttpNoneAuthorizer() });
    api.addRoutes({ path: "/me", methods: [HttpMethod.GET], integration: new HttpLambdaIntegration("Me", me) });

    if (config.alarms) {
      const topic = new Topic(this, "AlarmTopic", { topicName: `${prefix}-alarms`, enforceSSL: true });
      if (alarmEmail) topic.addSubscription(new EmailSubscription(alarmEmail));
      const alarm = new Alarm(this, "Api5xxAlarm", {
        alarmName: `${prefix}-api-5xx`,
        alarmDescription: "The API answered 5 or more server errors in 5 minutes",
        metric: api.metricServerError({ period: Duration.minutes(5), statistic: "Sum" }),
        threshold: 5,
        evaluationPeriods: 1,
        comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        treatMissingData: TreatMissingData.NOT_BREACHING,
      });
      alarm.addAlarmAction(new SnsAction(topic));
    }

    // What the app's config (config/backend.json, made by infra/scripts/app-config.mjs) and an operator need: none of it secret.
    const output = (name: string, value: string, description: string) => new CfnOutput(this, name, { value, description });
    output("Environment", config.name, "The environment this stack is");
    output("Region", this.region, "The region it runs in");
    output("ApiUrl", api.apiEndpoint, "The API's base URL");
    output("UserPoolId", userPool.userPoolId, "The Cognito user pool");
    output("UserPoolClientId", appClient.userPoolClientId, "The desktop app's Cognito app client (public, no secret)");
    output("TableName", table.tableName, "The DynamoDB table");
    output("PaymentWebhookSecretArn", webhookSecret.secretArn, "The secret the payment provider's webhook signing secret goes in");
  }
}
