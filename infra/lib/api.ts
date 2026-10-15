import { Duration, Lazy, RemovalPolicy } from "aws-cdk-lib";
import { AccessLogFormat } from "aws-cdk-lib/aws-apigateway";
import { type CfnStage, HttpApi, HttpMethod, HttpNoneAuthorizer, HttpStage, LogGroupLogDestination } from "aws-cdk-lib/aws-apigatewayv2";
import { HttpUserPoolAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { Alarm, ComparisonOperator, TreatMissingData } from "aws-cdk-lib/aws-cloudwatch";
import { SnsAction } from "aws-cdk-lib/aws-cloudwatch-actions";
import type { IFunction } from "aws-cdk-lib/aws-lambda";
import { LogGroup } from "aws-cdk-lib/aws-logs";
import { Topic } from "aws-cdk-lib/aws-sns";
import { EmailSubscription } from "aws-cdk-lib/aws-sns-subscriptions";
import { Construct } from "constructs";
import type { Auth } from "./auth.ts";
import { BackendFunction, type FeatureProps } from "./feature.ts";

/**
 * The HTTP API, docs/api-contract.md's routes, and GET /health. Every route takes a Cognito access
 * token unless it is added open, as /health is. No CORS: the desktop app calls it from its main
 * process, never from a web page.
 */
export class Api extends Construct {
  readonly httpApi: HttpApi;
  /** The environment's alarms' topic, emailed to its alarm address: a feature's own alarms go to it too. */
  readonly alarms: Topic;
  /** The stage, which holds each throttled route's own limits (route's `throttle`). */
  private readonly stage: CfnStage;
  /** The routes throttled below the stage's default, by route key: API Gateway's RouteSettings. */
  private readonly throttled: Record<string, { ThrottlingRateLimit: number; ThrottlingBurstLimit: number }> = {};

  constructor(scope: Construct, id: string, props: FeatureProps & { auth: Auth }) {
    super(scope, id);
    const { config, prefix, auth } = props;
    const authorizer = new HttpUserPoolAuthorizer("CognitoJwt", auth.userPool, { userPoolClients: [auth.appClient], identitySource: ["$request.header.Authorization"] });
    this.httpApi = new HttpApi(this, "HttpApi", { apiName: prefix, description: `Prequal Checker API (${config.name})`, createDefaultStage: false, defaultAuthorizer: authorizer });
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
   * requests costs more than its own (calls a provider that limits the account's calls).
   */
  route(method: keyof typeof HttpMethod, path: string, fn: IFunction, options: { open?: boolean; throttle?: { rateLimit: number; burstLimit: number } } = {}): void {
    const name = `${method}${path.replace(/[^A-Za-z0-9]/g, "")}`;
    const routes = this.httpApi.addRoutes({ path, methods: [HttpMethod[method]], integration: new HttpLambdaIntegration(name, fn), ...(options.open ? { authorizer: new HttpNoneAuthorizer() } : {}) });
    if (!options.throttle) return;
    this.throttled[`${method} ${path}`] = { ThrottlingRateLimit: options.throttle.rateLimit, ThrottlingBurstLimit: options.throttle.burstLimit };
    // A stage's route settings name routes that must be there first: CloudFormation refuses a key it can't find.
    for (const route of routes) this.stage.node.addDependency(route);
  }
}
