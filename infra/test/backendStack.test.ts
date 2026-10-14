import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import assert from "node:assert/strict";
import { test } from "node:test";
import { OWNER_GROUP } from "../../backend/src/lib/roles.ts";
import { Auth } from "../lib/auth.ts";
import { backendCode } from "../lib/backendCode.ts";
import { BackendStack, DATA_RESOURCES } from "../lib/backendStack.ts";
import { ALARM_EMAIL, deployTarget, type EnvironmentConfig, ENVIRONMENTS, environmentNamed, environments, type EnvironmentName } from "../lib/environments.ts";

/**
 * Each environment as it is to be deployed: prod with the sending domain for device codes it is
 * given before its first deploy (until then it refuses, as tested below).
 */
const deployable: Record<EnvironmentName, EnvironmentConfig> = {
  dev: environments.dev,
  staging: environments.staging,
  prod: { ...environments.prod, deviceCodes: { from: "no-reply@example.com", fromName: "OneProfile", identity: "example.com" } },
};

/** An environment's stack as a synth without credentials makes it: environment-agnostic. */
function synth(name: EnvironmentName, config: EnvironmentConfig = deployable[name]): Template {
  const app = new App();
  const stack = new BackendStack(app, `PrequalChecker-${name}`, { config, code: backendCode() });
  return Template.fromStack(stack);
}

/** Every function, by its name after the environment's prefix. */
const FUNCTIONS = ["health", "me", "terms", "devicesRegister", "devicesList", "devicesRemove", "sessionsLease", "sessionsRelease", "profilesClaim", "sites", "adminTestersCreate", "adminTestersList", "adminTestersCancel", "billingCheckout", "billingPortal", "stripeWebhook"];
/** Every route. */
const ROUTES = ["GET /health", "GET /me", "POST /terms", "POST /devices/register", "GET /devices", "DELETE /devices/{installationId}", "POST /sessions/lease", "DELETE /sessions/lease", "POST /profiles/claim", "GET /sites", "POST /admin/testers", "GET /admin/testers", "DELETE /admin/testers/{userId}", "POST /billing/checkout", "POST /billing/portal", "POST /webhooks/stripe"];
/** The routes open to anyone: the health check, and Stripe's webhook, whose every request's signature the function checks. */
const OPEN = ["GET /health", "POST /webhooks/stripe"];

const templates = Object.fromEntries(ENVIRONMENTS.map((name) => [name, synth(name)])) as Record<EnvironmentName, Template>;

/** The resource whose logical id is `id`, by its properties and policies. */
function byId(template: Template, id: string): { Type: string; Properties: Record<string, any>; DeletionPolicy?: string; UpdateReplacePolicy?: string } {
  const found = (template.toJSON().Resources as Record<string, ReturnType<typeof byId>>)[id];
  assert.ok(found, id);
  return found;
}

/** The statements of the policy of the bucket whose logical id is `bucket`. */
function bucketPolicy(template: Template, bucket: string): { Effect: string; Principal: unknown; Action: string | string[]; Condition?: Record<string, Record<string, unknown>> }[] {
  const policy = Object.values(template.findResources("AWS::S3::BucketPolicy")).find((p) => JSON.stringify(p.Properties.Bucket) === JSON.stringify({ Ref: bucket }));
  assert.ok(policy, `${bucket}'s policy`);
  return policy.Properties.PolicyDocument.Statement;
}

/** The one resource of `type` in `template`, by its properties and policies. */
function only(template: Template, type: string): { Properties: Record<string, unknown>; DeletionPolicy?: string; UpdateReplacePolicy?: string } {
  const found = Object.values(template.findResources(type));
  assert.equal(found.length, 1, `one ${type}`);
  return found[0] as ReturnType<typeof only>;
}

/** What each function's role may do, and on what, by the function's name. */
function permissions(template: Template): Record<string, Array<{ actions: string[]; resource: unknown }>> {
  type Policy = { Properties: { Roles: Array<{ Ref: string }>; PolicyDocument: { Statement: Array<{ Action: string | string[]; Resource: unknown }> } } };
  const policies = Object.values(template.findResources("AWS::IAM::Policy")) as Policy[];
  const byFunction: Record<string, Array<{ actions: string[]; resource: unknown }>> = {};
  for (const fn of Object.values(template.findResources("AWS::Lambda::Function"))) {
    const role = (fn.Properties.Role as { "Fn::GetAtt": [string, string] })["Fn::GetAtt"][0];
    const statements = policies.filter((p) => p.Properties.Roles.some((r) => r.Ref === role)).flatMap((p) => p.Properties.PolicyDocument.Statement);
    byFunction[fn.Properties.FunctionName as string] = statements.map((st) => ({ actions: [st.Action].flat().sort(), resource: st.Resource }));
  }
  return byFunction;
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
    template.resourceCountIs("AWS::Lambda::Function", FUNCTIONS.length);
    template.resourceCountIs("AWS::SecretsManager::Secret", 2);
    template.resourceCountIs("AWS::KMS::Key", 1);
    template.resourceCountIs("AWS::S3::Bucket", 2);
    template.hasResourceProperties("AWS::DynamoDB::Table", { TableName: `prequal-checker-${name}` });
    template.hasResourceProperties("AWS::Cognito::UserPool", { UserPoolName: `prequal-checker-${name}` });
    template.hasResourceProperties("AWS::ApiGatewayV2::Api", { Name: `prequal-checker-${name}` });
    for (const fn of FUNCTIONS) template.hasResourceProperties("AWS::Lambda::Function", { FunctionName: `prequal-checker-${name}-${fn}` });
    template.hasResourceProperties("AWS::KMS::Alias", { AliasName: `alias/prequal-checker-${name}-catalog` });
    template.hasResourceProperties("AWS::Lambda::Function", { Tags: Match.arrayWith([{ Key: "environment", Value: name }]) });
  });

  test(`${name}: GET /health and Stripe's webhook are open, every other route takes a Cognito token, and nothing else is routed`, () => {
    for (const key of OPEN) {
      const open = route(template, key);
      assert.equal(open.AuthorizationType, "NONE", key);
      assert.equal(open.AuthorizerId, undefined, key);
    }
    for (const key of ROUTES.filter((key) => !OPEN.includes(key))) {
      const signedIn = route(template, key);
      assert.equal(signedIn.AuthorizationType, "JWT", key);
      assert.ok(signedIn.AuthorizerId, key);
    }
    template.resourceCountIs("AWS::ApiGatewayV2::Route", ROUTES.length);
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
    // API Gateway escapes what a request sent (its user agent), but not its own error messages, whose quotes would break the line's JSON.
    assert.ok(!Object.values(format).some((value) => /integrationErrorMessage|integration\.error|error\.message/.test(value)), "no unescaped message in the access log");
  });

  test(`${name}: every log group is kept ${environments[name].logRetention} days`, () => {
    const groups = Object.values(template.findResources("AWS::Logs::LogGroup"));
    assert.equal(groups.length, FUNCTIONS.length + 1, "each function's, and the API's access log");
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

  test(`${name}: each function's role may write its own logs, and make only its own calls on the table, the user pool and SES`, () => {
    for (const role of Object.values(template.findResources("AWS::IAM::Role"))) {
      assert.equal(role.Properties.ManagedPolicyArns, undefined, "no managed policy");
    }
    const allowed = permissions(template);
    assert.deepEqual(Object.keys(allowed).sort(), FUNCTIONS.map((fn) => `prequal-checker-${name}-${fn}`).sort());
    for (const statements of Object.values(allowed)) {
      const logs = statements.filter((st) => st.actions.every((action) => action.startsWith("logs:")));
      assert.deepEqual(logs.map((st) => st.actions), [["logs:CreateLogStream", "logs:PutLogEvents"]]);
      assert.notEqual(logs[0]?.resource, "*");
    }
    const calls = (fn: string) => allowed[`prequal-checker-${name}-${fn}`]?.filter((st) => !st.actions.every((action) => action.startsWith("logs:")));
    const table = { "Fn::GetAtt": ["Table", "Arn"] };
    const pool = { "Fn::GetAtt": ["UserPool", "Arn"] };
    assert.deepEqual(calls("health"), []);
    // The table's items alone: not its index, and no scan or batch. The fingerprint secret is read
    // by the functions that key what the app fingerprints (computers, codes, profiles), and no other.
    const fingerprint = { actions: ["secretsmanager:DescribeSecret", "secretsmanager:GetSecretValue"], resource: { Ref: "FingerprintSecret" } };
    assert.deepEqual(calls("me"), [{ actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table }, fingerprint]);
    assert.deepEqual(calls("terms"), [{ actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"], resource: table }]);
    const sender = deployable[name].deviceCodes!;
    // Out of SES's sandbox, its own identity; in it (dev), any of the account's, as each recipient is one.
    const ses = { "Fn::Join": ["", ["arn:", { Ref: "AWS::Partition" }, ":ses:", { Ref: "AWS::Region" }, ":", { Ref: "AWS::AccountId" }, `:identity/${sender.sandbox ? "*" : sender.identity}`]] };
    assert.deepEqual(calls("devicesRegister"), [
      { actions: ["dynamodb:ConditionCheckItem", "dynamodb:DeleteItem", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table },
      fingerprint,
      { actions: ["cognito-idp:AdminForgetDevice", "cognito-idp:AdminGetUser"], resource: pool },
      { actions: ["ses:SendEmail"], resource: ses },
    ]);
    assert.deepEqual(calls("devicesList"), [{ actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"], resource: table }]);
    assert.deepEqual(calls("devicesRemove"), [
      { actions: ["dynamodb:DeleteItem", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table },
      { actions: ["cognito-idp:AdminForgetDevice"], resource: pool },
    ]);
    // The session: a put and the takeover code's writes, no plan read; the release a delete alone.
    assert.deepEqual(calls("sessionsLease"), [
      { actions: ["dynamodb:DeleteItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table },
      fingerprint,
      { actions: ["cognito-idp:AdminGetUser"], resource: pool },
      { actions: ["ses:SendEmail"], resource: ses },
    ]);
    assert.deepEqual(calls("sessionsRelease"), [{ actions: ["dynamodb:DeleteItem", "dynamodb:Query"], resource: table }]);
    assert.deepEqual(calls("profilesClaim"), [{ actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table }, fingerprint]);
    // GET /sites reads the account's partition and the catalog's objects, and lists the bucket (so
    // a catalog not published yet is a 404, not a refusal): it can't write a catalog, nor sign one.
    const catalog = { "Fn::GetAtt": ["CatalogBucket", "Arn"] };
    assert.deepEqual(calls("sites"), [
      { actions: ["dynamodb:Query"], resource: table },
      { actions: ["s3:GetObject"], resource: { "Fn::Join": ["", [catalog, "/catalog/*"]] } },
      { actions: ["s3:ListBucket"], resource: catalog },
    ]);
    assert.ok(!JSON.stringify(Object.values(allowed)).includes("kms:"), "no function may use the catalog key");
    // The owner's testers: making a tester's account and reading it; GSI1 for the list, alone of the index's uses.
    const index = { "Fn::Join": ["", [{ "Fn::GetAtt": ["Table", "Arn"] }, "/index/GSI1"]] };
    // In SES's sandbox (dev), the invite also starts the tester's address's verification there: it
    // asks whether the account still is, and of the address, and makes an email address's identity
    // (on "*", the only resource SES's VerifyEmailIdentity takes); it sends nothing itself.
    const identities = { "Fn::Join": ["", ["arn:", { Ref: "AWS::Partition" }, ":ses:", { Ref: "AWS::Region" }, ":", { Ref: "AWS::AccountId" }, ":identity/*"]] };
    assert.deepEqual(calls("adminTestersCreate"), [
      { actions: ["dynamodb:PutItem", "dynamodb:Query"], resource: table },
      { actions: ["cognito-idp:AdminCreateUser", "cognito-idp:AdminGetUser"], resource: pool },
      ...(sender.sandbox ? [{ actions: ["ses:GetAccount", "ses:VerifyEmailIdentity"], resource: "*" }, { actions: ["ses:GetEmailIdentity"], resource: identities }] : []),
    ]);
    // Only the two that email codes, and the invite in the sandbox, may make SES calls at all.
    const sesCallers = Object.entries(allowed).filter(([, statements]) => statements.some((st) => st.actions.some((action) => action.startsWith("ses:")))).map(([fn]) => fn);
    assert.deepEqual(sesCallers.sort(), [`prequal-checker-${name}-devicesRegister`, `prequal-checker-${name}-sessionsLease`, ...(sender.sandbox ? [`prequal-checker-${name}-adminTestersCreate`] : [])].sort());
    assert.deepEqual(calls("adminTestersList"), [{ actions: ["dynamodb:Query"], resource: table }, { actions: ["dynamodb:Query"], resource: index }, { actions: ["cognito-idp:AdminGetUser"], resource: pool }]);
    assert.deepEqual(calls("adminTestersCancel"), [{ actions: ["dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table }, { actions: ["cognito-idp:AdminGetUser"], resource: pool }]);
    // Stripe's secret key, by the name the owner put it under, to the three payment functions alone;
    // the webhook's signing secret to the webhook alone; GSI1 to it (an account by its customer) and the testers' list alone.
    const stripeKey = {
      actions: ["secretsmanager:DescribeSecret", "secretsmanager:GetSecretValue"],
      resource: { "Fn::Join": ["", ["arn:", { Ref: "AWS::Partition" }, ":secretsmanager:", { Ref: "AWS::Region" }, ":", { Ref: "AWS::AccountId" }, `:secret:prequal-checker/${name}/stripe-secret-key-??????`]] },
    };
    assert.deepEqual(calls("billingCheckout"), [{ actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table }, stripeKey, { actions: ["cognito-idp:AdminGetUser"], resource: pool }]);
    assert.deepEqual(calls("billingPortal"), [{ actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"], resource: table }, stripeKey]);
    assert.deepEqual(calls("stripeWebhook"), [
      { actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"], resource: table },
      { actions: ["dynamodb:Query"], resource: { "Fn::Join": ["", [{ "Fn::GetAtt": ["Table", "Arn"] }, "/index/GSI1"]] } },
      stripeKey,
      { actions: ["secretsmanager:DescribeSecret", "secretsmanager:GetSecretValue"], resource: { Ref: "PaymentWebhookSecret" } },
    ]);
    for (const [fn, statements] of Object.entries(allowed)) {
      if (!fn.endsWith("-stripeWebhook")) assert.ok(!JSON.stringify(statements).includes("PaymentWebhookSecret"), `${fn} can't read the webhook's secret`);
      if (!/-(billingCheckout|billingPortal|stripeWebhook)$/.test(fn)) assert.ok(!JSON.stringify(statements).includes("stripe-secret-key"), `${fn} can't read Stripe's key`);
      if (!/-(stripeWebhook|adminTestersList)$/.test(fn)) assert.ok(!JSON.stringify(statements).includes("/index/"), `${fn} can't query an index`);
    }
  });

  test(`${name}: the owner's account is the owners group, and no function may change a user's groups or attributes, so nothing in the app or the API can make an owner`, () => {
    template.hasResourceProperties("AWS::Cognito::UserPoolGroup", { GroupName: OWNER_GROUP, UserPoolId: { Ref: "UserPool" } });
    template.resourceCountIs("AWS::Cognito::UserPoolGroup", 1);
    // Its members are the owner's role: it keeps the logical id it was first deployed with, and is
    // retained, so a deploy from a branch without it (or that would replace it) never deletes it.
    const owners = byId(template, "AuthOwnersGroupAA681D42");
    assert.equal(Auth.OWNERS_GROUP_ID, "AuthOwnersGroupAA681D42");
    assert.deepEqual([owners.Type, owners.Properties.GroupName, owners.DeletionPolicy, owners.UpdateReplacePolicy], ["AWS::Cognito::UserPoolGroup", OWNER_GROUP, "Retain", "Retain"]);
    assert.equal(Auth.OWNER_GROUP, OWNER_GROUP, "the backend reads the group the stack makes");
    const granted = Object.values(permissions(template)).flatMap((statements) => statements.flatMap((st) => st.actions));
    for (const action of granted) {
      assert.ok(!/^cognito-idp:(.*Group.*|AdminUpdateUserAttributes|AdminSetUserPassword|AdminConfirmSignUp|AdminEnableUser|AdminDisableUser|AdminDeleteUser|AdminInitiateAuth|AdminRespondToAuthChallenge|\*)$/.test(action), action);
      assert.ok(!/^(iam|sts):/.test(action), action);
    }
    // Only the tester invite may make an account.
    assert.deepEqual(Object.entries(permissions(template)).filter(([, statements]) => statements.some((st) => st.actions.includes("cognito-idp:AdminCreateUser"))).map(([fn]) => fn), [`prequal-checker-${name}-adminTestersCreate`]);
  });

  test(`${name}: a device's or a takeover's code may be emailed only from the environment's sender`, () => {
    type Policy = { Properties: { PolicyDocument: { Statement: Array<{ Action: string | string[]; Condition?: unknown }> } } };
    const policies = Object.values(template.findResources("AWS::IAM::Policy")) as Policy[];
    const statements = policies.flatMap((policy) => policy.Properties.PolicyDocument.Statement).filter((st) => [st.Action].flat().includes("ses:SendEmail"));
    assert.equal(statements.length, 2, "two functions send email: the device codes' and the takeover codes'");
    for (const statement of statements) assert.deepEqual(statement.Condition, { StringEquals: { "ses:FromAddress": deployable[name].deviceCodes!.from } });
  });

  test(`${name}: the functions that use the table are told its name, and GET /me where the terms' documents are`, () => {
    const variables = (fn: string) => Object.values(template.findResources("AWS::Lambda::Function")).find((f) => f.Properties.FunctionName === `prequal-checker-${name}-${fn}`)?.Properties.Environment.Variables;
    for (const fn of FUNCTIONS.filter((fn) => fn !== "health")) assert.deepEqual(variables(fn).TABLE_NAME, { Ref: "Table" }, fn);
    assert.deepEqual(variables("sites").CATALOG_BUCKET, { Ref: "CatalogBucket" });
    assert.equal(variables("me").CATALOG_BUCKET, undefined);
    assert.equal(variables("health").TABLE_NAME, undefined);
    // The functions that key what the app fingerprints are told the secret's ARN, never its value.
    for (const fn of ["me", "devicesRegister", "sessionsLease", "profilesClaim"]) assert.deepEqual(variables(fn).FINGERPRINT_SECRET_ARN, { Ref: "FingerprintSecret" }, fn);
    for (const fn of ["terms", "devicesList", "devicesRemove", "sessionsRelease", "adminTestersCreate", "adminTestersList", "adminTestersCancel"]) assert.equal(variables(fn).FINGERPRINT_SECRET_ARN, undefined, fn);
    // The user pool, to the device, session and owner routes that ask it; the sender, to the ones that email.
    for (const fn of ["devicesRegister", "devicesRemove", "sessionsLease", "adminTestersCreate", "adminTestersList", "adminTestersCancel", "billingCheckout"]) assert.deepEqual(variables(fn).USER_POOL_ID, { Ref: "UserPool" }, fn);
    for (const fn of ["me", "terms", "devicesList", "sessionsRelease", "profilesClaim", "billingPortal", "stripeWebhook"]) assert.equal(variables(fn).USER_POOL_ID, undefined, fn);
    const sender = deployable[name].deviceCodes!;
    for (const fn of ["devicesRegister", "sessionsLease"]) assert.deepEqual([variables(fn).CODE_EMAIL_FROM, variables(fn).CODE_EMAIL_FROM_NAME], [sender.from, sender.fromName], fn);
    for (const fn of FUNCTIONS.filter((fn) => fn !== "devicesRegister" && fn !== "sessionsLease")) assert.equal(variables(fn).CODE_EMAIL_FROM, undefined, fn);
    // Stripe's key by its name, to the payment functions; the webhook's secret by its ARN, to the webhook; never a value.
    for (const fn of ["billingCheckout", "billingPortal", "stripeWebhook"]) assert.equal(variables(fn).STRIPE_SECRET_KEY_NAME, `prequal-checker/${name}/stripe-secret-key`, fn);
    for (const fn of FUNCTIONS.filter((fn) => !["billingCheckout", "billingPortal", "stripeWebhook"].includes(fn))) assert.equal(variables(fn).STRIPE_SECRET_KEY_NAME, undefined, fn);
    assert.deepEqual(variables("stripeWebhook").PAYMENT_WEBHOOK_SECRET_ARN, { Ref: "PaymentWebhookSecret" });
    for (const fn of FUNCTIONS.filter((fn) => fn !== "stripeWebhook")) assert.equal(variables(fn).PAYMENT_WEBHOOK_SECRET_ARN, undefined, fn);
    // Checkout's and the portal's pages to come back to are on the stack's own distribution.
    for (const fn of ["billingCheckout", "billingPortal"]) assert.match(JSON.stringify(variables(fn).DOWNLOADS_URL), /https:\/\/.*DistributionCdn.*DomainName/, fn);
    // The invite is told SES is in its sandbox where it is, and no other function is.
    assert.equal(variables("adminTestersCreate").CODE_EMAIL_SANDBOX, sender.sandbox ? "true" : undefined);
    for (const fn of FUNCTIONS.filter((fn) => fn !== "adminTestersCreate")) assert.equal(variables(fn).CODE_EMAIL_SANDBOX, undefined, fn);
    // GET /me links the terms' documents, published on the stack's own distribution.
    assert.match(JSON.stringify(variables("me").DOWNLOADS_URL), /https:\/\/.*DistributionCdn.*DomainName/);
    assert.equal(variables("terms").DOWNLOADS_URL, undefined);
  });

  test(`${name}: the app client is public, signs in with SRP, has OAuth off, and gives short-lived tokens it can revoke`, () => {
    const client = only(template, "AWS::Cognito::UserPoolClient").Properties;
    assert.equal(client.GenerateSecret, false);
    assert.deepEqual([...(client.ExplicitAuthFlows as string[])].sort(), ["ALLOW_REFRESH_TOKEN_AUTH", "ALLOW_USER_SRP_AUTH"]);
    assert.equal(client.AllowedOAuthFlowsUserPoolClient, false);
    assert.equal(client.PreventUserExistenceErrors, "ENABLED");
    assert.equal(client.EnableTokenRevocation, true);
    assert.deepEqual([client.AccessTokenValidity, client.IdTokenValidity, client.RefreshTokenValidity], [60, 60, 43200]);
    assert.deepEqual(client.TokenValidityUnits, { AccessToken: "minutes", IdToken: "minutes", RefreshToken: "minutes" });
    assert.equal(client.AuthSessionValidity, 10);
  });

  test(`${name}: customers sign themselves up with their email, and every device they sign in on is remembered`, () => {
    const pool = only(template, "AWS::Cognito::UserPool").Properties as Record<string, any>;
    assert.deepEqual(pool.UsernameAttributes, ["email"]);
    assert.deepEqual(pool.AutoVerifiedAttributes, ["email"]);
    assert.equal(pool.Policies.PasswordPolicy.MinimumLength, 12);
    assert.equal(pool.AdminCreateUserConfig.AllowAdminCreateUserOnly, false);
    assert.equal(pool.UserPoolTier, "ESSENTIALS");
    assert.deepEqual(pool.DeviceConfiguration, { ChallengeRequiredOnNewDevice: true, DeviceOnlyRememberedOnUserPrompt: false });
    assert.equal(pool.VerificationMessageTemplate.EmailSubject, "Your OneProfile code");
    assert.match(pool.VerificationMessageTemplate.EmailMessage, /^Your OneProfile code is \{####\}/);
    assert.match(pool.AdminCreateUserConfig.InviteMessageTemplate.EmailMessage, /\{username\}.*\{####\}/);
    assert.ok(!JSON.stringify(pool).includes("Prequal Checker"), "its emails say OneProfile");
    assert.deepEqual(pool.EmailConfiguration, { EmailSendingAccount: "COGNITO_DEFAULT" });
  });

  test(`${name}: the webhook's secret is the random placeholder CloudFormation made once, never regenerated over Stripe's`, () => {
    // A changed GenerateSecretString would generate a new value over the one put in (docs/deployment.md, section 9).
    const secret = (template.toJSON().Resources as Record<string, { Properties: Record<string, unknown> }>).PaymentWebhookSecret;
    assert.deepEqual(secret?.Properties, { Description: `Prequal Checker (${name}): Stripe's webhook signing secret`, GenerateSecretString: { ExcludePunctuation: true, PasswordLength: 64 }, Tags: [{ Key: "app", Value: "prequal-checker" }, { Key: "environment", Value: name }] });
  });

  test(`${name}: the payment functions have time for Stripe's calls, within API Gateway's 30 seconds`, () => {
    for (const fn of Object.values(template.findResources("AWS::Lambda::Function"))) {
      const payment = /-(billingCheckout|billingPortal|stripeWebhook)$/.test(fn.Properties.FunctionName as string);
      assert.equal(fn.Properties.Timeout, payment ? 25 : 10, fn.Properties.FunctionName as string);
    }
  });

  test(`${name}: the code names no AWS account: a synth without one has none in its template`, () => {
    // Not counting the functions' asset hashes (hex, whose digits can run 12 long by chance).
    const text = JSON.stringify(template.toJSON()).replace(/"S3Key":"[0-9a-f]{64}\.zip"/g, '"S3Key":"<asset>"');
    assert.doesNotMatch(text, /(?<!\d)\d{12}(?!\d)/);
  });

  test(`${name}: the outputs the app's config is made from`, () => {
    for (const output of ["Environment", "Region", "ApiUrl", "UserPoolId", "UserPoolClientId", "TableName", "PaymentWebhookSecretArn", "StripeSecretKeyName", "DownloadsUrl", "DownloadsBucketName", "CatalogBucketName", "CatalogKeyArn", "CatalogPublisherRoleArn", "DeployerRoleArn"]) template.hasOutput(output, {});
    template.hasOutput("StripeSecretKeyName", { Value: `prequal-checker/${name}/stripe-secret-key` });
    template.hasOutput("Environment", { Value: name });
  });

  test(`${name}: installers and updates come from a private, versioned, encrypted bucket that only CloudFront reads`, () => {
    const bucket = byId(template, "DownloadsBucket").Properties;
    assert.deepEqual(bucket.PublicAccessBlockConfiguration, { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true });
    assert.deepEqual(bucket.VersioningConfiguration, { Status: "Enabled" });
    assert.deepEqual(bucket.BucketEncryption, { ServerSideEncryptionConfiguration: [{ ServerSideEncryptionByDefault: { SSEAlgorithm: "AES256" } }] });
    assert.deepEqual(bucket.OwnershipControls, { Rules: [{ ObjectOwnership: "BucketOwnerEnforced" }] });
    const statements = bucketPolicy(template, "DownloadsBucket");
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

  test(`${name}: the site catalog is signed by a KMS key of ECDSA P-256, which only the deployer and the publishing workflow may sign with`, () => {
    const key = byId(template, "CatalogKey");
    assert.equal(key.Type, "AWS::KMS::Key");
    assert.equal(key.Properties.KeySpec, "ECC_NIST_P256");
    assert.equal(key.Properties.KeyUsage, "SIGN_VERIFY");
    const statements = key.Properties.KeyPolicy.Statement as { Sid: string; Action: string | string[]; Condition?: Record<string, Record<string, unknown>> }[];
    // The account administers the key but may not use it: no kms:*, and no grant, which could give Sign.
    const administer = statements.find((st) => st.Sid === "Administer");
    assert.ok(administer);
    for (const action of ["kms:*", "kms:Sign", "kms:Create*", "kms:CreateGrant", "kms:Verify"]) assert.ok(![administer.Action].flat().includes(action), action);
    const sign = statements.find((st) => st.Sid === "SignCatalogs");
    assert.deepEqual([sign?.Action].flat(), ["kms:Sign"]);
    const signers = JSON.stringify(sign?.Condition?.ArnLike?.["aws:PrincipalArn"]);
    assert.match(signers, /role\/aws-reserved\/sso\.amazonaws\.com\/\*AWSReservedSSO_AdministratorAccess_\*/);
    assert.ok(signers.includes(`role/prequal-checker-${name}-catalog-publisher`), "the workflow's publisher");
    assert.ok(!signers.includes("deployer"), "not the workflow's deployer");
    assert.equal(statements.length, 2, "no other use of the key");
  });

  test(`${name}: the catalogs are in a private, versioned, encrypted bucket of their own, which only roles granted it read`, () => {
    const bucket = byId(template, "CatalogBucket").Properties;
    assert.deepEqual(bucket.PublicAccessBlockConfiguration, { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true });
    assert.deepEqual(bucket.VersioningConfiguration, { Status: "Enabled" });
    assert.deepEqual(bucket.BucketEncryption, { ServerSideEncryptionConfiguration: [{ ServerSideEncryptionByDefault: { SSEAlgorithm: "AES256" } }] });
    const statements = bucketPolicy(template, "CatalogBucket");
    assert.deepEqual(statements.map((st) => st.Effect), ["Deny"], "the bucket's policy lets no one in");
    assert.deepEqual(statements[0]?.Condition, { Bool: { "aws:SecureTransport": "false" } });
  });
}

/** The role named `roleName` in `template`: its trust and its policies' statements. */
function roleNamed(template: Template, roleName: string): { trust: any[]; maxSession: unknown; statements: Array<{ Action: string | string[]; Resource: unknown; Condition?: unknown }> } {
  const [id, role] = Object.entries(template.findResources("AWS::IAM::Role")).find(([, r]) => r.Properties.RoleName === roleName) ?? [];
  assert.ok(id && role, roleName);
  type Policy = { Properties: { Roles: Array<{ Ref: string }>; PolicyDocument: { Statement: Array<{ Action: string | string[]; Resource: unknown; Condition?: unknown }> } } };
  const statements = (Object.values(template.findResources("AWS::IAM::Policy")) as Policy[]).filter((p) => p.Properties.Roles.some((r) => r.Ref === id)).flatMap((p) => p.Properties.PolicyDocument.Statement);
  return { trust: role.Properties.AssumeRolePolicyDocument.Statement, maxSession: role.Properties.MaxSessionDuration, statements };
}

/** GitHub's OIDC trust of this repository's jobs in `name`'s GitHub environment alone. */
function assertTrustsGitHubEnvironment(trust: any[], name: EnvironmentName): void {
  assert.equal(trust.length, 1);
  assert.equal(trust[0].Action, "sts:AssumeRoleWithWebIdentity");
  assert.match(JSON.stringify(trust[0].Principal.Federated), /oidc-provider\/token\.actions\.githubusercontent\.com/);
  assert.deepEqual(trust[0].Condition, { StringEquals: { "token.actions.githubusercontent.com:aud": "sts.amazonaws.com", "token.actions.githubusercontent.com:sub": `repo:toniojbusiness@266634719/prequal-checker@1418142176:environment:${name}` } });
}

/** An ARN of the stack's own account and region, as CloudFormation joins it. */
const arnOf = (service: string, rest: string) => ({ "Fn::Join": ["", ["arn:", { Ref: "AWS::Partition" }, `:${service}:`, { Ref: "AWS::Region" }, ":", { Ref: "AWS::AccountId" }, `:${rest}`]] });

for (const name of ENVIRONMENTS) {
  test(`${name}: its catalog is published by GitHub Actions through OIDC, as this repository's ${name} environment, with a role that may upload it and sign it, and nothing else`, () => {
    const { trust, maxSession, statements } = roleNamed(templates[name], `prequal-checker-${name}-catalog-publisher`);
    assertTrustsGitHubEnvironment(trust, name);
    assert.equal(maxSession, 3600);
    const catalog = { "Fn::GetAtt": ["CatalogBucket", "Arn"] };
    assert.deepEqual(
      statements.map((st) => ({ actions: [st.Action].flat().sort(), resource: st.Resource })),
      [
        { actions: ["s3:GetObject", "s3:PutObject"], resource: { "Fn::Join": ["", [catalog, "/catalog/*"]] } },
        { actions: ["s3:ListBucket"], resource: catalog },
        { actions: ["kms:Sign"], resource: { "Fn::GetAtt": ["CatalogKey", "Arn"] } },
        { actions: ["cloudformation:DescribeStacks"], resource: arnOf("cloudformation", `stack/PrequalChecker-${name}/*`) },
      ],
    );
  });

  test(`${name}: GitHub Actions deploys it through OIDC, as this repository's ${name} environment, with a role that may change this stack alone`, () => {
    const { trust, maxSession, statements } = roleNamed(templates[name], `prequal-checker-${name}-deployer`);
    assertTrustsGitHubEnvironment(trust, name);
    assert.equal(maxSession, 3600);
    const actions = statements.flatMap((st) => [st.Action].flat());
    // Not the bootstrap's deploy role, which may deploy any stack of the account: it assumes no role at all.
    assert.ok(!actions.some((action) => action.startsWith("sts:")), "assumes no other role");
    assert.ok(!actions.some((action) => action.includes("*")), "no wildcard action");
    assert.ok(!actions.includes("kms:Sign"), "signs no catalog");
    const changeSets = statements.find((st) => [st.Action].flat().includes("cloudformation:ExecuteChangeSet"));
    assert.deepEqual(changeSets?.Resource, arnOf("cloudformation", `stack/PrequalChecker-${name}/*`), "its own stack's change sets alone");
    const passRole = statements.find((st) => [st.Action].flat().includes("iam:PassRole"));
    assert.match(JSON.stringify(passRole?.Resource), /role\/cdk-hnb659fds-cfn-exec-role-/);
    assert.deepEqual(passRole?.Condition, { StringEquals: { "iam:PassedToService": "cloudformation.amazonaws.com" } });
    const downloads = statements.filter((st) => JSON.stringify(st.Resource).includes("DownloadsBucket"));
    const downloadsAccess = downloads.map((st) => ({ actions: [st.Action].flat().sort(), resource: st.Resource }));
    const objects = (prefix: string) => ({ "Fn::Join": ["", [{ "Fn::GetAtt": ["DownloadsBucket", "Arn"] }, `/${prefix}/*`]] });
    assert.deepEqual(downloadsAccess, [
      { actions: ["s3:PutObject"], resource: [objects("legal"), objects("billing")] },
      { actions: ["s3:GetObject", "s3:PutObject"], resource: objects("releases") },
    ], "the terms and billing pages, and the releases with their feeds: nothing else of the bucket, and no delete");
    // Nothing of the account's but the stack's own and what the CDK's bootstrap made.
    for (const statement of statements) {
      const resource = JSON.stringify(statement.Resource);
      assert.match(resource, /stack\/PrequalChecker-|stack\/CDKToolkit|cdk-hnb659fds-|cdk-bootstrap\/hnb659fds|DownloadsBucket|CatalogKey/);
    }
  });
}

test("prod and staging keep their data: retained table, user pool and secrets, point-in-time recovery, deletion protection", () => {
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
    for (const secret of Object.values(template.findResources("AWS::SecretsManager::Secret"))) assert.equal(secret.DeletionPolicy, "Retain");
    // Customers' installed apps update from the one, and load their sites from the other, whose key's public key they carry.
    for (const id of ["DownloadsBucket", "CatalogBucket", "CatalogKey"]) assert.equal(byId(template, id).DeletionPolicy, "Retain", id);
  }
});

test("prod refuses to deploy without a sender for the device codes, and prod's must be its own domain out of SES's sandbox", () => {
  assert.equal(environments.prod.deviceCodes, null, "prod names none until its domain is verified");
  assert.throws(() => synth("prod", environments.prod), /emails each new device's code with Amazon SES, and names no sender/);
  // Staging sends from dev's mailbox, in the account's sandbox, until the domain is verified.
  assert.deepEqual(environments.staging.deviceCodes, { ...environments.dev.deviceCodes, fromName: "OneProfile (staging)" });
  assert.throws(() => synth("prod", { ...deployable.prod, deviceCodes: { from: "me@example.com", identity: "me@example.com" } }), /its own domain/);
  assert.throws(() => synth("prod", { ...deployable.prod, deviceCodes: { from: "no-reply@example.com", identity: "example.com", sandbox: true } }), /its own domain/);
  assert.throws(() => synth("dev", { ...environments.dev, deviceCodes: { from: "no-reply@other.example", identity: "example.com" } }), /isn't an address of the identity/);
  // Dev's is an address of its own, verified in SES's sandbox.
  assert.match(environments.dev.deviceCodes?.from ?? "", /^[^@\s]+@[^@\s]+\.[a-z]+$/);
  assert.equal(environments.dev.deviceCodes?.identity, environments.dev.deviceCodes?.from);
});

test("an environment can send the user pool's email from its own domain through SES", () => {
  const config: EnvironmentConfig = { ...deployable.prod, email: { sender: "ses", from: "no-reply@example.com", fromName: "OneProfile", verifiedDomain: "example.com", sesRegion: "us-east-1" } };
  const pool = only(synth("prod", config), "AWS::Cognito::UserPool").Properties as { EmailConfiguration: Record<string, unknown> };
  assert.equal(pool.EmailConfiguration.EmailSendingAccount, "DEVELOPER");
  assert.equal(pool.EmailConfiguration.From, "OneProfile <no-reply@example.com>");
  assert.match(JSON.stringify(pool.EmailConfiguration.SourceArn), /ses:us-east-1:.*identity\/example\.com/);
});

test("prod and staging stacks have termination protection; dev's doesn't", () => {
  const app = new App();
  for (const name of ENVIRONMENTS) {
    const stack = new BackendStack(app, `Protection-${name}`, { config: deployable[name], code: backendCode() });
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
  for (const id of ["DownloadsBucket", "CatalogBucket", "CatalogKey"]) assert.equal(byId(template, id).DeletionPolicy, "Delete", id);
  for (const secret of Object.values(template.findResources("AWS::SecretsManager::Secret"))) assert.equal(secret.DeletionPolicy, "Delete");
});

test("the table is on demand, keyed PK and SK, with GSI1", () => {
  const table = only(templates.prod, "AWS::DynamoDB::Table").Properties;
  assert.equal(table.BillingMode, "PAY_PER_REQUEST");
  assert.deepEqual(table.KeySchema, [{ AttributeName: "PK", KeyType: "HASH" }, { AttributeName: "SK", KeyType: "RANGE" }]);
  assert.deepEqual((table.GlobalSecondaryIndexes as { IndexName: string; KeySchema: unknown }[]).map((index) => [index.IndexName, index.KeySchema]), [["GSI1", [{ AttributeName: "GSI1PK", KeyType: "HASH" }, { AttributeName: "GSI1SK", KeyType: "RANGE" }]]]);
  assert.deepEqual(table.TimeToLiveSpecification, { AttributeName: "expiresAt", Enabled: true });
});

test("every environment's API 5xx alarm is emailed to the owner", () => {
  assert.equal(ALARM_EMAIL, "toniojbusiness@gmail.com");
  for (const name of ENVIRONMENTS) {
    assert.equal(environments[name].alarmEmail, ALARM_EMAIL, name);
    templates[name].resourceCountIs("AWS::CloudWatch::Alarm", 1);
    templates[name].hasResourceProperties("AWS::CloudWatch::Alarm", { AlarmName: `prequal-checker-${name}-api-5xx`, MetricName: "5xx", Namespace: "AWS/ApiGateway", Threshold: 5 });
    templates[name].resourceCountIs("AWS::SNS::Subscription", 1);
    templates[name].hasResourceProperties("AWS::SNS::Subscription", { Protocol: "email", Endpoint: ALARM_EMAIL });
  }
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

test("the table, user pool, app client, secrets, buckets and catalog key keep their logical ids, wherever their constructs sit", () => {
  // A changed logical id makes CloudFormation create a new, empty resource in its place.
  for (const name of ENVIRONMENTS) {
    const resources = templates[name].toJSON().Resources as Record<string, { Type: string }>;
    assert.equal(resources.Table?.Type, "AWS::DynamoDB::Table");
    assert.equal(resources.UserPool?.Type, "AWS::Cognito::UserPool");
    assert.equal(resources.DesktopClient?.Type, "AWS::Cognito::UserPoolClient");
    assert.equal(resources.PaymentWebhookSecret?.Type, "AWS::SecretsManager::Secret");
    assert.equal(resources.FingerprintSecret?.Type, "AWS::SecretsManager::Secret");
    assert.equal(resources.DownloadsBucket?.Type, "AWS::S3::Bucket");
    assert.equal(resources.CatalogBucket?.Type, "AWS::S3::Bucket");
    assert.equal(resources.CatalogKey?.Type, "AWS::KMS::Key");
    // What a deploy from GitHub Actions refuses to replace (scripts/changeSet.ts): every one of them.
    assert.deepEqual([...DATA_RESOURCES].sort(), ["CatalogBucket", "CatalogKey", "DesktopClient", "DownloadsBucket", "FingerprintSecret", "PaymentWebhookSecret", "Table", "UserPool"]);
    for (const id of DATA_RESOURCES) assert.ok(resources[id], id);
  }
});

test("each feature area is its own construct, so each phase changes its own file", () => {
  const app = new App();
  const stack = new BackendStack(app, "Features", { config: environments.dev, code: backendCode() });
  for (const feature of ["Data", "Auth", "Api", "Account", "Devices", "Sites", "Admin", "Distribution", "Payments", "Deployer"]) assert.ok(stack.node.tryFindChild(feature), feature);
});
