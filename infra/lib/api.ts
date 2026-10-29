import { Duration, Lazy, RemovalPolicy, Stack } from "aws-cdk-lib";
import { AccessLogFormat } from "aws-cdk-lib/aws-apigateway";
import { type CfnStage, CorsHttpMethod, HttpApi, HttpMethod, HttpNoneAuthorizer, HttpStage, LogGroupLogDestination } from "aws-cdk-lib/aws-apigatewayv2";
import { HttpUserPoolAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { Alarm, ComparisonOperator, TreatMissingData } from "aws-cdk-lib/aws-cloudwatch";
import { SnsAction } from "aws-cdk-lib/aws-cloudwatch-actions";
import { PolicyStatement } from "aws-cdk-lib/aws-iam";
import type { Function as LambdaFunction } from "aws-cdk-lib/aws-lambda";
import { LogGroup } from "aws-cdk-lib/aws-logs";
import { Topic } from "aws-cdk-lib/aws-sns";
import { EmailSubscription } from "aws-cdk-lib/aws-sns-subscriptions";
import { Construct } from "constructs";
import type { Auth } from "./auth.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * The HTTP API, docs/api-contract.md's routes, and GET /health. Every route takes a Cognito access
 * token unless it is added open, as /health is: the desktop app's client's, or for the phone app's
 * routes (/phone/app/...), the phone app's client's alone (PhoneJwt). The desktop app calls it from
 * its main process, never from a web page; the phone app is a web page (src/phone/), served from the
 * downloads distribution, so CORS lets that origin, and no other, call it from a browser. Every route the app calls refuses an app older than the
 * environment's minimum version (backend/src/lib/appVersion.ts), which its function reads from an
 * SSM parameter the administrator's script sets: none until one is set.
 */
export class Api extends Construct {
  readonly httpApi: HttpApi;
  /** The environment's alarms' topic, emailed to its alarm address: a feature's own alarms go to it too. */
  readonly alarms: Topic;
  /** The stage, which holds each throttled route's own limits (route's `throttle`). */
  private readonly stage: CfnStage;
  /** The SSM parameter of the oldest app version the environment serves: only the admin script writes it, and no deploy makes it. */
  readonly minimumAppVersion: { name: string; arn: string };
  /** The routes throttled below the stage's default, by route key: API Gateway's RouteSettings. */
  private readonly throttled: Record<string, { ThrottlingRateLimit: number; ThrottlingBurstLimit: number }> = {};
  /** The phone app's routes' authorizer: the phone app's client's tokens, and no other's. */
  private readonly phoneAuthorizer: HttpUserPoolAuthorizer;
  /** Each route's integration, by route key, which a route of the same function may share (route's `sharing`). */
  private readonly integrations: Record<string, { integration: HttpLambdaIntegration; fn: LambdaFunction }> = {};

  constructor(scope: Construct, id: string, props: FeatureProps & { auth: Auth; phoneOrigin: string }) {
    super(scope, id);
    const { config, prefix, auth, phoneOrigin } = props;
    // backend/src/lib/appVersion.ts' minimumParameterName.
    const name = `/prequal-checker/${config.name}/min-app-version`;
    this.minimumAppVersion = { name, arn: Stack.of(this).formatArn({ service: "ssm", resource: "parameter", resourceName: name.slice(1) }) };
    const authorizer = new HttpUserPoolAuthorizer("CognitoJwt", auth.userPool, { userPoolClients: [auth.appClient], identitySource: ["$request.header.Authorization"] });
    this.phoneAuthorizer = new HttpUserPoolAuthorizer("PhoneJwt", auth.userPool, { userPoolClients: [auth.phoneClient], identitySource: ["$request.header.Authorization"] });
    this.httpApi = new HttpApi(this, "HttpApi", {
      apiName: prefix,
      description: `Prequal Checker API (${config.name})`,
      createDefaultStage: false,
      defaultAuthorizer: authorizer,
      // The phone app's page alone (its origin: the downloads distribution's) may call it from a browser.
      corsPreflight: {
        allowOrigins: [phoneOrigin],
        allowMethods: [CorsHttpMethod.GET, CorsHttpMethod.POST, CorsHttpMethod.DELETE],
        allowHeaders: ["authorization", "content-type"],
        maxAge: Duration.days(1),
      },
    });
    const accessLogs = new LogGroup(this, "AccessLogs", { logGroupName: `/aws/apigateway/${prefix}`, retention: config.logRetention, removalPolicy: RemovalPolicy.DESTROY });
    const stage = new HttpStage(this, "DefaultStage", {
      httpApi: this.httpApi,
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
            // Lambda's status for the call; why a function failed is in its own log. Not
            // $context.integrationErrorMessage: API Gateway writes it unescaped, its quotes breaking the line's JSON.
            integrationStatus: "$context.integration.status",
          }),
        ),
      },
    });

    this.stage = stage.node.defaultChild as CfnStage;
    this.stage.routeSettings = Lazy.any({ produce: () => (Object.keys(this.throttled).length ? this.throttled : undefined) });

    const health = new BackendFunction(this, "Health", { ...props, handler: "health", description: "GET /health: the backend answers" });
    this.route("GET", "/health", health.function, { open: true });

    // Every environment's: $0.10 a month, and dev's server errors are worth knowing about too.
    const topic = new Topic(this, "AlarmTopic", { topicName: `${prefix}-alarms`, enforceSSL: true });
    topic.addSubscription(new EmailSubscription(config.alarmEmail));
    this.alarms = topic;
    const alarm = new Alarm(this, "ServerErrorAlarm", {
      alarmName: `${prefix}-api-5xx`,
      alarmDescription: "The API answered 5 or more server errors in 5 minutes",
      metric: this.httpApi.metricServerError({ period: Duration.minutes(5), statistic: "Sum" }),
      threshold: 5,
      evaluationPeriods: 1,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    });
    alarm.addAlarmAction(new SnsAction(topic));
  }

  /**
   * Routes `method path` (as docs/api-contract.md names it) to `fn`: behind the Cognito authorizer,
   * unless `open`; with limits of its own below the stage's (`throttle`), for a route each of whose
   * requests costs more than its own (calls a provider that limits the account's calls). `fn` reads
   * the minimum app version, which it refuses an older app below, unless the app never calls the
   * route (`fromApp` false: Stripe's webhook) or it answers every version (`anyVersion`: a problem
   * report, which the Update required screen sends too). A `phone` route (the phone app's) takes the
   * phone app's client's tokens alone, and answers every version: the phone app is always the one
   * published. A route `sharing` another of `fn`'s ("POST /reports") uses that route's integration
   * rather than one of its own: a resource fewer, as the stack's are few (docs/deployment.md).
   */
  route(method: keyof typeof HttpMethod, path: string, fn: LambdaFunction, options: { open?: boolean; phone?: boolean; throttle?: { rateLimit: number; burstLimit: number }; fromApp?: boolean; anyVersion?: boolean; sharing?: string } = {}): void {
    if (options.fromApp !== false && !options.anyVersion && !options.phone) {
      fn.addEnvironment("MIN_APP_VERSION_PARAMETER", this.minimumAppVersion.name);
      fn.addToRolePolicy(new PolicyStatement({ actions: ["ssm:GetParameter"], resources: [this.minimumAppVersion.arn] }));
    }
    const name = `${method}${path.replace(/[^A-Za-z0-9]/g, "")}`;
    const authorizer = options.open ? new HttpNoneAuthorizer() : options.phone ? this.phoneAuthorizer : undefined;
    const shared = options.sharing ? this.integrations[options.sharing] : undefined;
    if (options.sharing && !shared) throw new Error(`${method} ${path} shares ${options.sharing}'s integration, which isn't routed yet`);
    if (shared && shared.fn !== fn) throw new Error(`${method} ${path} shares ${options.sharing}'s integration, which is another function's`);
    const integration = shared?.integration ?? new HttpLambdaIntegration(name, fn);
    this.integrations[`${method} ${path}`] = { integration, fn };
    const routes = this.httpApi.addRoutes({ path, methods: [HttpMethod[method]], integration, ...(authorizer ? { authorizer } : {}) });
    if (!options.throttle) return;
    this.throttled[`${method} ${path}`] = { ThrottlingRateLimit: options.throttle.rateLimit, ThrottlingBurstLimit: options.throttle.burstLimit };
    // A stage's route settings name routes that must be there first: CloudFormation refuses a key it can't find.
    for (const route of routes) this.stage.node.addDependency(route);
  }
}
