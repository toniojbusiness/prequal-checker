import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import assert from "node:assert/strict";
import { test } from "node:test";
import { backendCode } from "../lib/backendCode.ts";
import { BackendStack } from "../lib/backendStack.ts";
import { deployTarget, ENVIRONMENTS, environmentNamed, environments, type EnvironmentName } from "../lib/environments.ts";

/** An environment's stack as a synth without credentials makes it: environment-agnostic. */
function synth(name: EnvironmentName, alarmEmail?: string): Template {
  const app = new App();
  const stack = new BackendStack(app, `PrequalChecker-${name}`, { config: environments[name], code: backendCode(), ...(alarmEmail ? { alarmEmail } : {}) });
  return Template.fromStack(stack);
}

const templates = Object.fromEntries(ENVIRONMENTS.map((name) => [name, synth(name)])) as Record<EnvironmentName, Template>;

/** The one resource of `type` in `template`, by its properties and policies. */
function only(template: Template, type: string): { Properties: Record<string, unknown>; DeletionPolicy?: string; UpdateReplacePolicy?: string } {
  const found = Object.values(template.findResources(type));
  assert.equal(found.length, 1, `one ${type}`);
  return found[0] as ReturnType<typeof only>;
}

/** The route `key` ("GET /health") of the API. */
function route(template: Template, key: string): Record<string, unknown> {
  const routes = Object.values(template.findResources("AWS::ApiGatewayV2::Route")).map((r) => r.Properties as Record<string, unknown>);
  const found = routes.find((r) => r.RouteKey === key);
  assert.ok(found, `route ${key}`);
  return found;
}

for (const name of ENVIRONMENTS) {
  const template = templates[name];

  test(`${name}: the backend's resources, named for the environment`, () => {
    template.resourceCountIs("AWS::DynamoDB::Table", 1);
    template.resourceCountIs("AWS::Cognito::UserPool", 1);
    template.resourceCountIs("AWS::Cognito::UserPoolClient", 1);
    template.resourceCountIs("AWS::ApiGatewayV2::Api", 1);
    template.resourceCountIs("AWS::ApiGatewayV2::Stage", 1);
    template.resourceCountIs("AWS::ApiGatewayV2::Authorizer", 1);
    template.resourceCountIs("AWS::Lambda::Function", 2);
    template.resourceCountIs("AWS::SecretsManager::Secret", 1);
    template.hasResourceProperties("AWS::DynamoDB::Table", { TableName: `prequal-checker-${name}` });
    template.hasResourceProperties("AWS::Cognito::UserPool", { UserPoolName: `prequal-checker-${name}` });
    template.hasResourceProperties("AWS::ApiGatewayV2::Api", { Name: `prequal-checker-${name}` });
    for (const fn of ["health", "me"]) template.hasResourceProperties("AWS::Lambda::Function", { FunctionName: `prequal-checker-${name}-${fn}` });
    template.hasResourceProperties("AWS::Lambda::Function", { Tags: Match.arrayWith([{ Key: "environment", Value: name }]) });
  });

  test(`${name}: GET /health is open, GET /me takes a Cognito token, and nothing else is routed`, () => {
    const health = route(template, "GET /health");
    assert.equal(health.AuthorizationType, "NONE");
    assert.equal(health.AuthorizerId, undefined);
    const me = route(template, "GET /me");
    assert.equal(me.AuthorizationType, "JWT");
    assert.ok(me.AuthorizerId);
    template.resourceCountIs("AWS::ApiGatewayV2::Route", 2);
    template.hasResourceProperties("AWS::ApiGatewayV2::Authorizer", {
      AuthorizerType: "JWT",
      IdentitySource: ["$request.header.Authorization"],
      JwtConfiguration: { Audience: [{ Ref: Match.stringLikeRegexp("DesktopClient") }], Issuer: Match.anyValue() },
    });
  });

  test(`${name}: an HTTP API with no CORS, throttled, logging each request`, () => {
    const api = only(template, "AWS::ApiGatewayV2::Api");
    assert.equal(api.Properties.ProtocolType, "HTTP");
    assert.equal(api.Properties.CorsConfiguration, undefined);
    const stage = only(template, "AWS::ApiGatewayV2::Stage");
    assert.equal(stage.Properties.StageName, "$default");
    assert.deepEqual(stage.Properties.DefaultRouteSettings, { ThrottlingRateLimit: environments[name].throttle.rateLimit, ThrottlingBurstLimit: environments[name].throttle.burstLimit });
    const format = JSON.parse((stage.Properties.AccessLogSettings as { Format: string }).Format) as Record<string, string>;
    assert.equal(format.requestId, "$context.requestId");
    assert.ok(!Object.values(format).some((value) => /header|body|authorization/i.test(value)), "no header or body in the access log");
  });

  test(`${name}: every log group is kept ${environments[name].logRetention} days`, () => {
    const groups = Object.values(template.findResources("AWS::Logs::LogGroup"));
    assert.equal(groups.length, 3);
    for (const group of groups) assert.equal(group.Properties.RetentionInDays, environments[name].logRetention);
    for (const fn of Object.values(template.findResources("AWS::Lambda::Function"))) {
      assert.equal(fn.Properties.LoggingConfig.LogFormat, "JSON");
      assert.ok(fn.Properties.LoggingConfig.LogGroup, "its own log group");
    }
  });

  test(`${name}: the functions run Node.js 24 on arm64, outside any VPC, as no other compute is made`, () => {
    for (const fn of Object.values(template.findResources("AWS::Lambda::Function"))) {
      assert.equal(fn.Properties.Runtime, "nodejs24.x");
      assert.deepEqual(fn.Properties.Architectures, ["arm64"]);
      assert.equal(fn.Properties.VpcConfig, undefined);
      assert.equal(fn.Properties.Environment.Variables.APP_ENV, name);
    }
    const types = new Set(Object.values(template.toJSON().Resources as Record<string, { Type: string }>).map((r) => r.Type));
    for (const type of types) assert.ok(!/^AWS::(EC2|RDS|EKS|ECS|ElastiCache)::/.test(type), `no ${type}`);
  });

  test(`${name}: each function's role may write its own logs and nothing else`, () => {
    for (const role of Object.values(template.findResources("AWS::IAM::Role"))) {
      assert.equal(role.Properties.ManagedPolicyArns, undefined, "no managed policy");
    }
    const policies = Object.values(template.findResources("AWS::IAM::Policy"));
    assert.equal(policies.length, 2);
    for (const policy of policies) {
      for (const statement of policy.Properties.PolicyDocument.Statement as { Action: string | string[]; Resource: unknown }[]) {
        const actions = [statement.Action].flat();
        assert.deepEqual(actions.sort(), ["logs:CreateLogStream", "logs:PutLogEvents"]);
        assert.notEqual(statement.Resource, "*");
      }
    }
    assert.ok(!JSON.stringify(template.toJSON()).includes("secretsmanager:GetSecretValue"), "no function reads the secret yet");
  });

  test(`${name}: the app client is public, signs in with SRP, and has OAuth off`, () => {
    const client = only(template, "AWS::Cognito::UserPoolClient").Properties;
    assert.equal(client.GenerateSecret, false);
    assert.deepEqual([...(client.ExplicitAuthFlows as string[])].sort(), ["ALLOW_REFRESH_TOKEN_AUTH", "ALLOW_USER_SRP_AUTH"]);
    assert.equal(client.AllowedOAuthFlowsUserPoolClient, false);
    assert.equal(client.PreventUserExistenceErrors, "ENABLED");
    assert.equal(client.EnableTokenRevocation, true);
    const pool = only(template, "AWS::Cognito::UserPool").Properties as { Policies: { PasswordPolicy: Record<string, unknown> }; UsernameAttributes: string[]; AdminCreateUserConfig: Record<string, unknown>; UserPoolTier?: string };
    assert.deepEqual(pool.UsernameAttributes, ["email"]);
    assert.equal(pool.Policies.PasswordPolicy.MinimumLength, 12);
    assert.equal(pool.AdminCreateUserConfig.AllowAdminCreateUserOnly, true);
    assert.equal(pool.UserPoolTier, "ESSENTIALS");
  });

  test(`${name}: the code names no AWS account: a synth without one has none in its template`, () => {
    assert.doesNotMatch(JSON.stringify(template.toJSON()), /(?<!\d)\d{12}(?!\d)/);
  });

  test(`${name}: the outputs the app's config is made from`, () => {
    for (const output of ["Environment", "Region", "ApiUrl", "UserPoolId", "UserPoolClientId", "TableName", "PaymentWebhookSecretArn", "DownloadsUrl", "DownloadsBucketName"]) template.hasOutput(output, {});
    template.hasOutput("Environment", { Value: name });
  });

  test(`${name}: installers and updates come from a private, versioned, encrypted bucket that only CloudFront reads`, () => {
    const bucket = only(template, "AWS::S3::Bucket").Properties;
    assert.deepEqual(bucket.PublicAccessBlockConfiguration, { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true });
    assert.deepEqual(bucket.VersioningConfiguration, { Status: "Enabled" });
    assert.deepEqual(bucket.BucketEncryption, { ServerSideEncryptionConfiguration: [{ ServerSideEncryptionByDefault: { SSEAlgorithm: "AES256" } }] });
    assert.deepEqual(bucket.OwnershipControls, { Rules: [{ ObjectOwnership: "BucketOwnerEnforced" }] });
    const statements = (only(template, "AWS::S3::BucketPolicy").Properties.PolicyDocument as { Statement: { Effect: string; Principal: unknown; Action: string | string[]; Condition?: Record<string, Record<string, unknown>> }[] }).Statement;
    const allowed = statements.filter((statement) => statement.Effect === "Allow");
    assert.equal(allowed.length, 1, "one grant: CloudFront's");
    assert.deepEqual(allowed[0]?.Principal, { Service: "cloudfront.amazonaws.com" });
    assert.deepEqual([allowed[0]?.Action].flat(), ["s3:GetObject"]);
    assert.ok(allowed[0]?.Condition?.StringEquals?.["AWS:SourceArn"], "this distribution's alone");
    assert.ok(statements.some((statement) => statement.Effect === "Deny" && JSON.stringify(statement.Condition) === JSON.stringify({ Bool: { "aws:SecureTransport": "false" } })), "HTTPS only, to the bucket too");
    template.resourceCountIs("AWS::CloudFront::OriginAccessControl", 1);
    template.resourceCountIs("AWS::CloudFront::CloudFrontOriginAccessIdentity", 0);
  });

  test(`${name}: CloudFront serves them over HTTPS alone, at its own domain, caching what each release changes a minute`, () => {
    const config = only(template, "AWS::CloudFront::Distribution").Properties.DistributionConfig as {
      Aliases?: unknown;
      PriceClass: string;
      DefaultCacheBehavior: Record<string, unknown>;
      CacheBehaviors: Record<string, unknown>[];
      Origins: { S3OriginConfig?: { OriginAccessIdentity: string }; OriginAccessControlId?: unknown }[];
    };
    assert.equal(config.Aliases, undefined, "no custom domain");
    assert.equal(config.PriceClass, "PriceClass_100");
    assert.equal(config.Origins.length, 1);
    assert.ok(config.Origins[0]?.OriginAccessControlId, "origin access control");
    for (const behavior of [config.DefaultCacheBehavior, ...config.CacheBehaviors]) {
      assert.equal(behavior.ViewerProtocolPolicy, "https-only");
      assert.deepEqual(behavior.AllowedMethods, ["GET", "HEAD"]);
    }
    assert.deepEqual(config.CacheBehaviors.map((behavior) => behavior.PathPattern), ["*latest*"]);
    // The managed CachingOptimized policy: a day by default, up to a year.
    assert.equal(config.DefaultCacheBehavior.CachePolicyId, "658327ea-f89d-4fab-a63d-7e88639e58f6");
    const latest = only(template, "AWS::CloudFront::CachePolicy").Properties.CachePolicyConfig as Record<string, unknown>;
    assert.equal(latest.Name, `prequal-checker-${name}-latest`);
    assert.equal(latest.DefaultTTL, 60);
    assert.equal(latest.MaxTTL, 60);
    assert.equal(latest.MinTTL, 0);
  });
}

test("prod and staging keep their data: retained table, user pool and secret, point-in-time recovery, deletion protection", () => {
  for (const name of ["prod", "staging"] as const) {
    const template = templates[name];
    const table = only(template, "AWS::DynamoDB::Table");
    assert.equal(table.DeletionPolicy, "Retain");
    assert.equal(table.UpdateReplacePolicy, "Retain");
    assert.deepEqual(table.Properties.PointInTimeRecoverySpecification, { PointInTimeRecoveryEnabled: true });
    assert.equal(table.Properties.DeletionProtectionEnabled, true);
    const pool = only(template, "AWS::Cognito::UserPool");
    assert.equal(pool.DeletionPolicy, "Retain");
    assert.equal(pool.UpdateReplacePolicy, "Retain");
    assert.equal(pool.Properties.DeletionProtection, "ACTIVE");
    assert.equal(only(template, "AWS::SecretsManager::Secret").DeletionPolicy, "Retain");
    // Customers' installed apps update from it.
    assert.equal(only(template, "AWS::S3::Bucket").DeletionPolicy, "Retain");
  }
});

test("prod and staging stacks have termination protection; dev's doesn't", () => {
  const app = new App();
  for (const name of ENVIRONMENTS) {
    const stack = new BackendStack(app, `Protection-${name}`, { config: environments[name], code: backendCode() });
    assert.equal(stack.terminationProtection, name !== "dev");
  }
});

test("dev's data goes with its stack", () => {
  const template = templates.dev;
  const table = only(template, "AWS::DynamoDB::Table");
  assert.equal(table.DeletionPolicy, "Delete");
  assert.equal(table.Properties.DeletionProtectionEnabled, false);
  const pool = only(template, "AWS::Cognito::UserPool");
  assert.equal(pool.DeletionPolicy, "Delete");
  assert.equal(pool.Properties.DeletionProtection, "INACTIVE");
  assert.equal(only(template, "AWS::S3::Bucket").DeletionPolicy, "Delete");
});

test("the table is on demand, keyed PK and SK, with GSI1", () => {
  const table = only(templates.prod, "AWS::DynamoDB::Table").Properties;
  assert.equal(table.BillingMode, "PAY_PER_REQUEST");
  assert.deepEqual(table.KeySchema, [{ AttributeName: "PK", KeyType: "HASH" }, { AttributeName: "SK", KeyType: "RANGE" }]);
  assert.deepEqual((table.GlobalSecondaryIndexes as { IndexName: string; KeySchema: unknown }[]).map((index) => [index.IndexName, index.KeySchema]), [["GSI1", [{ AttributeName: "GSI1PK", KeyType: "HASH" }, { AttributeName: "GSI1SK", KeyType: "RANGE" }]]]);
  assert.deepEqual(table.TimeToLiveSpecification, { AttributeName: "expiresAt", Enabled: true });
});

test("the API's 5xx alarm is in staging and prod, emailed where an address is given", () => {
  templates.dev.resourceCountIs("AWS::CloudWatch::Alarm", 0);
  for (const name of ["staging", "prod"] as const) templates[name].hasResourceProperties("AWS::CloudWatch::Alarm", { MetricName: "5xx", Namespace: "AWS/ApiGateway", Threshold: 5 });
  templates.prod.resourceCountIs("AWS::SNS::Subscription", 0);
  synth("prod", "ops@example.com").hasResourceProperties("AWS::SNS::Subscription", { Protocol: "email", Endpoint: "ops@example.com" });
});

test("an environment is named dev, staging or prod", () => {
  assert.equal(environmentNamed("staging").name, "staging");
  assert.throws(() => environmentNamed("production"), /dev, staging, prod/);
  assert.throws(() => environmentNamed(undefined), /dev, staging, prod/);
});

test("staging and prod deploy only where they name their account and region", () => {
  const ambient = { CDK_DEFAULT_ACCOUNT: "123456789012", CDK_DEFAULT_REGION: "us-west-2" };
  assert.deepEqual(deployTarget(environments.dev, {}, ambient), { account: "123456789012", region: "us-west-2" });
  assert.deepEqual(deployTarget(environments.dev, {}, {}), { account: undefined, region: undefined });
  for (const config of [environments.staging, environments.prod]) {
    assert.throws(() => deployTarget(config, {}, ambient), /name their AWS account and region/);
    assert.throws(() => deployTarget(config, { account: "123456789012" }, ambient), /name their AWS account and region/);
    assert.deepEqual(deployTarget(config, { account: "123456789012", region: "us-east-1" }, ambient), { account: "123456789012", region: "us-east-1" });
    assert.deepEqual(deployTarget(config, {}, { ...ambient, CDK_DEPLOY_ACCOUNT: "210987654321", CDK_DEPLOY_REGION: "eu-west-1" }), { account: "210987654321", region: "eu-west-1" });
  }
  assert.throws(() => deployTarget(environments.prod, { account: "12345", region: "us-east-1" }), /12-digit/);
  assert.throws(() => deployTarget(environments.prod, { account: "123456789012", region: "useast1" }), /region/);
});

test("the table, user pool, app client, secret and downloads bucket keep their logical ids, wherever their constructs sit", () => {
  // A changed logical id makes CloudFormation create a new, empty resource in its place.
  for (const name of ENVIRONMENTS) {
    const resources = templates[name].toJSON().Resources as Record<string, { Type: string }>;
    assert.equal(resources.Table?.Type, "AWS::DynamoDB::Table");
    assert.equal(resources.UserPool?.Type, "AWS::Cognito::UserPool");
    assert.equal(resources.DesktopClient?.Type, "AWS::Cognito::UserPoolClient");
    assert.equal(resources.PaymentWebhookSecret?.Type, "AWS::SecretsManager::Secret");
    assert.equal(resources.DownloadsBucket?.Type, "AWS::S3::Bucket");
  }
});

test("each feature area is its own construct, so each phase changes its own file", () => {
  const app = new App();
  const stack = new BackendStack(app, "Features", { config: environments.dev, code: backendCode() });
  for (const feature of ["Data", "Auth", "Api", "Account", "Devices", "Sites", "Distribution", "Payments"]) assert.ok(stack.node.tryFindChild(feature), feature);
});
