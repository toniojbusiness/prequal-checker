import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import assert from "node:assert/strict";
import { test } from "node:test";
import { OWNER_GROUP } from "../../backend/src/lib/roles.ts";
import { Auth } from "../lib/auth.ts";
import { backendCode } from "../lib/backendCode.ts";
import { BackendStack, DATA_RESOURCES } from "../lib/backendStack.ts";
import { wwwRedirect } from "../lib/distribution.ts";
import { ALARM_EMAIL, deployTarget, type EnvironmentConfig, ENVIRONMENTS, environmentNamed, environments, type EnvironmentName } from "../lib/environments.ts";

/** Each environment as it is to be deployed: as configured, with nothing to add first (no email is sent but Cognito's own). */
const deployable: Record<EnvironmentName, EnvironmentConfig> = environments;

/** An environment's stack as a synth without credentials makes it: environment-agnostic. */
function synth(name: EnvironmentName, config: EnvironmentConfig = deployable[name]): Template {
  const app = new App();
  const stack = new BackendStack(app, `PrequalChecker-${name}`, { config, code: backendCode() });
  return Template.fromStack(stack);
}

/** Every function, by its name after the environment's prefix. */
const FUNCTIONS = ["preSignUp", "postConfirmation", "health", "me", "terms", "devicesRegister", "devicesList", "devicesRemove", "sessionsLease", "sessionsRelease", "profilesClaim", "trialSignups", "sites", "adminTestersCreate", "adminTestersList", "adminTestersCancel", "adminBusinessCreate", "adminBusinessList", "adminBusinessPrice", "adminBusinessEnd", "adminOverview", "adminCustomers", "adminRuns", "siteRequestsCreate", "adminSiteRequestsList", "adminSiteRequestsStatus", "billingCheckout", "billingPortal", "billingSwitch", "runsStart", "runsBegin", "runsRefund", "runsSweep", "stripeWebhook", "referralsClaim", "promotionsRedeem", "adminPromotionsCreate", "adminPromotionsList", "adminPromotionsEnd", "reportsCreate", "adminReportsList", "adminReportsGet", "accountData", "accountDelete", "backupGet", "backupVersions", "backupVersion", "backupUpload", "backupDelete", "phonePairingStart", "phonePairingGet", "phonePairingCancel", "phonePairsCreate", "phonePairsList", "phonePairsRemove", "relayTicket", "relaySend", "phoneAppPairingGet", "phoneAppPairingAnswer", "phoneAppUnpair", "phoneAppTicket", "phoneAppSend", "relayConnect", "relayDisconnect"];
/** The phone companion's functions: the computer's routes, the phone app's, and the relay's own. */
const PHONE_FUNCTIONS = FUNCTIONS.slice(FUNCTIONS.indexOf("phonePairingStart"));
/** Every route. */
const ROUTES = ["GET /health", "GET /me", "POST /terms", "POST /devices/register", "GET /devices", "DELETE /devices/{installationId}", "POST /sessions/lease", "DELETE /sessions/lease", "POST /profiles/claim", "POST /profiles/release", "POST /trial/signups", "GET /sites", "POST /admin/testers", "GET /admin/testers", "DELETE /admin/testers/{userId}", "POST /admin/accounts/{userId}/limits", "POST /admin/business", "GET /admin/business", "POST /admin/business/{userId}/price", "POST /admin/business/{userId}/end", "GET /admin/overview", "GET /admin/customers", "GET /admin/runs", "POST /site-requests", "GET /admin/site-requests", "POST /admin/site-requests/{domain}", "POST /billing/checkout", "POST /billing/portal", "GET /billing/switch", "POST /runs", "POST /runs/{runId}/begin", "POST /runs/{runId}/refund", "POST /webhooks/stripe", "POST /referrals/claim", "POST /promotions/redeem", "POST /admin/promotions", "GET /admin/promotions", "POST /admin/promotions/{promotionId}/end", "POST /reports", "POST /reports/signed-out", "GET /admin/reports", "GET /admin/reports/{reportId}", "POST /site-outcomes", "GET /account/data", "DELETE /account", "POST /account/email", "GET /backup", "GET /backup/versions", "GET /backup/versions/{versionId}", "POST /backup/upload", "DELETE /backup", "POST /phone/pairing", "GET /phone/pairing", "DELETE /phone/pairing", "POST /phone/pairs", "GET /phone/pairs", "DELETE /phone/pairs/{pairId}", "POST /phone/relay/ticket", "POST /phone/relay/send", "GET /phone/app/pairing", "POST /phone/app/pairing", "DELETE /phone/app/pair", "POST /phone/app/ticket", "POST /phone/app/send"];
/** The phone app's routes: its own client's tokens alone. */
const PHONE_ROUTES = ROUTES.filter((key) => key.includes(" /phone/app/"));
/** The relay's routes (the WebSocket API's). */
const RELAY_ROUTES = ["$connect", "$disconnect", "ping"];
/** The routes open to anyone: the health check, Stripe's webhook, whose every request's signature the function checks, and a problem reported signed out, a few a day an installation and a network. */
const OPEN = ["GET /health", "POST /webhooks/stripe", "POST /reports/signed-out"];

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

type Statement = { Action: string | string[]; Resource: unknown; Condition?: unknown };

/** The statements of the role `id` in `template`: its own inline policies' (its Policies), then those of each AWS::IAM::Policy naming it. */
function roleStatements(template: Template, id: string): Statement[] {
  type Inline = { PolicyName: string; PolicyDocument: { Statement: Statement[] } };
  type Policy = { Properties: { Roles: Array<{ Ref: string }>; PolicyDocument: { Statement: Statement[] } } };
  const inline = ((template.toJSON().Resources[id]?.Properties?.Policies ?? []) as Inline[]).flatMap((p) => p.PolicyDocument.Statement);
  const separate = (Object.values(template.findResources("AWS::IAM::Policy")) as Policy[]).filter((p) => p.Properties.Roles.some((r) => r.Ref === id)).flatMap((p) => p.Properties.PolicyDocument.Statement);
  return [...inline, ...separate];
}

/** What each function's role may do, and on what, by the function's name. */
function permissions(template: Template): Record<string, Array<{ actions: string[]; resource: unknown }>> {
  const byFunction: Record<string, Array<{ actions: string[]; resource: unknown }>> = {};
  for (const fn of Object.values(template.findResources("AWS::Lambda::Function"))) {
    const role = (fn.Properties.Role as { "Fn::GetAtt": [string, string] })["Fn::GetAtt"][0];
    byFunction[fn.Properties.FunctionName as string] = roleStatements(template, role).map((st) => ({ actions: [st.Action].flat().sort(), resource: st.Resource }));
  }
  return byFunction;
}

/** The route `key` ("GET /health") of the HTTP API. */
function route(template: Template, key: string): Record<string, unknown> {
  const routes = Object.values(template.findResources("AWS::ApiGatewayV2::Route")).map((r) => r.Properties as Record<string, unknown>).filter((r) => !RELAY_ROUTES.includes(r.RouteKey as string));
  const found = routes.find((r) => r.RouteKey === key);
  assert.ok(found, `route ${key}`);
  return found;
}

for (const name of ENVIRONMENTS) {
  const template = templates[name];

  test(`${name}: the backend's resources, named for the environment`, () => {
    template.resourceCountIs("AWS::DynamoDB::Table", 1);
    template.resourceCountIs("AWS::Cognito::UserPool", 1);
    // The desktop app's client and the phone app's.
    template.resourceCountIs("AWS::Cognito::UserPoolClient", 2);
    // The HTTP API and the phone relay, each with its stage; the desktop app's authorizer and the phone app's.
    template.resourceCountIs("AWS::ApiGatewayV2::Api", 2);
    template.resourceCountIs("AWS::ApiGatewayV2::Stage", 2);
    template.resourceCountIs("AWS::ApiGatewayV2::Authorizer", 2);
    template.resourceCountIs("AWS::Lambda::Function", FUNCTIONS.length);
    template.resourceCountIs("AWS::SecretsManager::Secret", 2);
    template.resourceCountIs("AWS::KMS::Key", 1);
    template.resourceCountIs("AWS::S3::Bucket", 4);
    template.hasResourceProperties("AWS::DynamoDB::Table", { TableName: `prequal-checker-${name}` });
    template.hasResourceProperties("AWS::Cognito::UserPool", { UserPoolName: `prequal-checker-${name}` });
    template.hasResourceProperties("AWS::ApiGatewayV2::Api", { Name: `prequal-checker-${name}`, ProtocolType: "HTTP" });
    template.hasResourceProperties("AWS::ApiGatewayV2::Api", { Name: `prequal-checker-${name}-relay`, ProtocolType: "WEBSOCKET", RouteSelectionExpression: "$request.body.action" });
    for (const fn of FUNCTIONS) template.hasResourceProperties("AWS::Lambda::Function", { FunctionName: `prequal-checker-${name}-${fn}` });
    template.hasResourceProperties("AWS::KMS::Alias", { AliasName: `alias/prequal-checker-${name}-catalog` });
    template.hasResourceProperties("AWS::Lambda::Function", { Tags: Match.arrayWith([{ Key: "environment", Value: name }]) });
  });

  test(`${name}: GET /health, Stripe's webhook and the signed-out problem report are open, every other route takes a Cognito token (the phone app's routes its own client's alone), and nothing else is routed`, () => {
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
    template.resourceCountIs("AWS::ApiGatewayV2::Route", ROUTES.length + RELAY_ROUTES.length);
    const authorizers = Object.entries(template.findResources("AWS::ApiGatewayV2::Authorizer"));
    const audience = (client: string) => authorizers.find(([, a]) => JSON.stringify(a.Properties.JwtConfiguration.Audience) === JSON.stringify([{ Ref: client }]))?.[0];
    const desktop = audience("DesktopClient");
    const phone = audience("PhoneClient");
    assert.ok(desktop && phone, "an authorizer of each client's tokens, each taking that client's alone");
    for (const [, a] of authorizers) assert.deepEqual([a.Properties.AuthorizerType, a.Properties.IdentitySource], ["JWT", ["$request.header.Authorization"]]);
    for (const key of ROUTES.filter((key) => !OPEN.includes(key))) {
      assert.deepEqual(route(template, key).AuthorizerId, { Ref: PHONE_ROUTES.includes(key) ? phone : desktop }, key);
    }
  });

  test(`${name}: an HTTP API whose CORS admits the phone app's page alone, throttled, logging each request`, () => {
    const api = Object.values(template.findResources("AWS::ApiGatewayV2::Api")).find((a) => a.Properties.ProtocolType === "HTTP")!;
    // The downloads distribution's origin, which serves the phone app (scripts/phone-app.mjs): no other page may call it from a browser.
    assert.equal(api.Properties.CorsConfiguration.AllowOrigins.length, 1);
    assert.match(JSON.stringify(api.Properties.CorsConfiguration.AllowOrigins[0]), /https:\/\/.*DistributionCdn.*DomainName/);
    assert.deepEqual(api.Properties.CorsConfiguration.AllowMethods, ["GET", "POST", "DELETE"]);
    assert.deepEqual(api.Properties.CorsConfiguration.AllowHeaders, ["authorization", "content-type"]);
    assert.equal(api.Properties.CorsConfiguration.AllowCredentials, undefined, "no cookies: the token is a header");
    assert.equal(api.Properties.CorsConfiguration.MaxAge, 86400);
    const stage = Object.values(template.findResources("AWS::ApiGatewayV2::Stage")).find((st) => st.Properties.StageName === "$default")!;
    assert.equal(stage.Properties.StageName, "$default");
    assert.deepEqual(stage.Properties.DefaultRouteSettings, { ThrottlingRateLimit: environments[name].throttle.rateLimit, ThrottlingBurstLimit: environments[name].throttle.burstLimit });
    // The routes that call Stripe a few times a request have limits of their own, well inside what Stripe allows the account.
    const billing = { ThrottlingRateLimit: 2, ThrottlingBurstLimit: 5 };
    // The owner's Business changes, a click each: one a second.
    const business = { ThrottlingRateLimit: 1, ThrottlingBurstLimit: 3 };
    // Site requests, a few a day an account: a flood from many at once kept off the table.
    const requests = { ThrottlingRateLimit: 2, ThrottlingBurstLimit: 5 };
    const throttled = {
      "POST /billing/checkout": billing,
      "POST /billing/portal": billing,
      // A Switch's amounts, asked as the Account card shows it and as the pointer comes to it: more often than a page is opened.
      "GET /billing/switch": { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 10 },
      "POST /runs/{runId}/refund": billing,
      "POST /admin/business": business,
      "POST /admin/business/{userId}/price": business,
      "POST /admin/business/{userId}/end": business,
      "POST /site-requests": requests,
      // A referral code and a promo code entered: a person's, and none guessed quickly.
      "POST /referrals/claim": billing,
      "POST /promotions/redeem": billing,
      "POST /admin/promotions": business,
      "POST /admin/promotions/{promotionId}/end": business,
      // Problem reports, a few a day an account or installation; signed out, open to anyone, slower.
      "POST /reports": requests,
      "POST /reports/signed-out": business,
      // The account's data downloaded, a click now and then; and deleted, a few of Stripe's calls.
      "GET /account/data": business,
      "DELETE /account": billing,
      // The account's email changed, a click now and then, each of which emails a code.
      "POST /account/email": business,
    };
    assert.deepEqual(stage.Properties.RouteSettings, throttled);
    const routeIds = Object.entries(template.findResources("AWS::ApiGatewayV2::Route")).filter(([, route]) => Object.keys(throttled).includes(route.Properties.RouteKey as string)).map(([id]) => id);
    assert.equal(routeIds.length, 17);
    const stageId = Object.keys(template.findResources("AWS::ApiGatewayV2::Stage"))[0]!;
    for (const id of routeIds) assert.ok((byId(template, stageId) as { DependsOn?: string[] }).DependsOn?.includes(id), `the stage waits for ${id}, which its route settings name`);
    const format = JSON.parse((stage.Properties.AccessLogSettings as { Format: string }).Format) as Record<string, string>;
    assert.equal(format.requestId, "$context.requestId");
    assert.ok(!Object.values(format).some((value) => /header|body|authorization/i.test(value)), "no header or body in the access log");
    // API Gateway escapes what a request sent (its user agent), but not its own error messages, whose quotes would break the line's JSON.
    assert.ok(!Object.values(format).some((value) => /integrationErrorMessage|integration\.error|error\.message/.test(value)), "no unescaped message in the access log");
  });

  test(`${name}: every log group is kept ${environments[name].logRetention} days`, () => {
    const groups = Object.values(template.findResources("AWS::Logs::LogGroup"));
    assert.equal(groups.length, FUNCTIONS.length + 1, "each function's, and the API's access log (the relay's needs the account's logging role: its functions log each connection)");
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

  test(`${name}: each function's role may write its own logs, and make only its own calls on the table and the user pool`, () => {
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
    // Not the minimum app version's read, which every function of the app's routes has (below).
    const calls = (fn: string) => allowed[`prequal-checker-${name}-${fn}`]?.filter((st) => !st.actions.every((action) => action.startsWith("logs:")) && JSON.stringify(st.actions) !== '["ssm:GetParameter"]');
    const table = { "Fn::GetAtt": ["Table", "Arn"] };
    const pool = { "Fn::GetAtt": ["UserPool", "Arn"] };
    assert.deepEqual(calls("health"), []);
    // The pre sign-up trigger asks DNS alone.
    assert.deepEqual(calls("preSignUp"), []);
    // A password reset's: when it signed every computer out, on the ACCOUNT item, and Cognito's global sign-out of the user.
    assert.deepEqual(calls("postConfirmation"), [
      { actions: ["dynamodb:UpdateItem"], resource: table },
      { actions: ["cognito-idp:AdminUserGlobalSignOut"], resource: pool },
    ]);
    // The table's items alone: not its index, and no scan or batch. The fingerprint secret is read
    // by the functions that key what the app fingerprints (computers, profiles, a run's or a sign-up's person), and no other.
    const fingerprint = { actions: ["secretsmanager:DescribeSecret", "secretsmanager:GetSecretValue"], resource: { Ref: "FingerprintSecret" } };
    // GET /me reads Stripe's key too, for a subscription written before discounts were; and for
    // POST /account/email, in its function, the customer's email set, and which user has an email.
    const meStripeKey = {
      actions: ["secretsmanager:DescribeSecret", "secretsmanager:GetSecretValue"],
      resource: { "Fn::Join": ["", ["arn:", { Ref: "AWS::Partition" }, ":secretsmanager:", { Ref: "AWS::Region" }, ":", { Ref: "AWS::AccountId" }, `:secret:prequal-checker/${name}/stripe-secret-key-??????`]] },
    };
    assert.deepEqual(calls("me"), [{ actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table }, fingerprint, meStripeKey, { actions: ["cognito-idp:AdminGetUser"], resource: pool }]);
    assert.deepEqual(calls("terms"), [{ actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"], resource: table }]);
    // A trial's sign-up: the account's query, its person's claim keyed, whether the site's was taken for them, and the transaction that takes one.
    assert.deepEqual(calls("trialSignups"), [{ actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table }, fingerprint]);
    // A registration's puts and updates, its computer keyed, and forgetting the Cognito device of a
    // sign-in a new one replaces; a device it replaces on the same computer, or tidies away, is
    // signed out as a removal is: its lease released, and cut off from its phones.
    assert.deepEqual(calls("devicesRegister"), [
      { actions: ["dynamodb:DeleteItem", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table },
      fingerprint,
      { actions: ["cognito-idp:AdminForgetDevice"], resource: pool },
      { actions: ["execute-api:ManageConnections"], resource: calls("relaySend")![1]!.resource },
    ]);
    assert.deepEqual(calls("devicesList"), [{ actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"], resource: table }]);
    // A removed computer is cut off from its phones: its pairs undone, its relay connections closed.
    assert.deepEqual(calls("devicesRemove"), [
      { actions: ["dynamodb:DeleteItem", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table },
      { actions: ["cognito-idp:AdminForgetDevice"], resource: pool },
      { actions: ["execute-api:ManageConnections"], resource: calls("relaySend")![1]!.resource },
    ]);
    // The session: a conditional put, taking, renewing or taking it over, no plan read; the release a delete alone.
    assert.deepEqual(calls("sessionsLease"), [{ actions: ["dynamodb:PutItem", "dynamodb:Query"], resource: table }]);
    assert.deepEqual(calls("sessionsRelease"), [{ actions: ["dynamodb:DeleteItem", "dynamodb:Query"], resource: table }]);
    // A claim moved (completed, corrected or swapped) deletes the one it was.
    assert.deepEqual(calls("profilesClaim"), [{ actions: ["dynamodb:DeleteItem", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table }, fingerprint]);
    // GET /sites reads the account's partition and the catalog's objects, and lists the bucket (so
    // a catalog not published yet is a 404, not a refusal): it can't write a catalog, nor sign one.
    const catalog = { "Fn::GetAtt": ["CatalogBucket", "Arn"] };
    assert.deepEqual(calls("sites"), [
      { actions: ["dynamodb:Query"], resource: table },
      { actions: ["s3:GetObject"], resource: { "Fn::Join": ["", [catalog, "/catalog/*"]] } },
      { actions: ["s3:ListBucket"], resource: catalog },
    ]);
    assert.ok(!JSON.stringify(Object.values(allowed)).includes("kms:"), "no function may use the catalog key");
    // The owner's testers: making a tester's account, with a temporary password, and reading it;
    // GSI1 for the list, alone of the index's uses.
    const index = { "Fn::Join": ["", [{ "Fn::GetAtt": ["Table", "Arn"] }, "/index/GSI1"]] };
    assert.deepEqual(calls("adminTestersCreate"), [
      { actions: ["dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table },
      { actions: ["cognito-idp:AdminCreateUser", "cognito-idp:AdminGetUser"], resource: pool },
    ]);
    // No function sends email, or asks SES anything: the user pool's own sender is the only one.
    assert.ok(!JSON.stringify(Object.values(allowed)).includes("ses:"), "no SES call");
    assert.deepEqual(calls("adminTestersList"), [{ actions: ["dynamodb:GetItem", "dynamodb:Query"], resource: table }, { actions: ["dynamodb:Query"], resource: index }, { actions: ["cognito-idp:AdminGetUser"], resource: pool }]);
    assert.deepEqual(calls("adminTestersCancel"), [{ actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table }, { actions: ["cognito-idp:AdminGetUser"], resource: pool }]);

    const businessKey = {
      actions: ["secretsmanager:DescribeSecret", "secretsmanager:GetSecretValue"],
      resource: { "Fn::Join": ["", ["arn:", { Ref: "AWS::Partition" }, ":secretsmanager:", { Ref: "AWS::Region" }, ":", { Ref: "AWS::AccountId" }, `:secret:prequal-checker/${name}/stripe-secret-key-??????`]] },
    };
    // The owner's Business accounts: the invite makes an account as the tester invite does, and a Stripe price; the list reads GSI1.
    assert.deepEqual(calls("adminBusinessCreate"), [
      { actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table },
      { actions: ["cognito-idp:AdminCreateUser", "cognito-idp:AdminGetUser"], resource: pool },
      businessKey,
    ]);
    assert.deepEqual(calls("adminBusinessList"), [{ actions: ["dynamodb:GetItem", "dynamodb:Query"], resource: table }, { actions: ["dynamodb:Query"], resource: index }, { actions: ["cognito-idp:AdminGetUser"], resource: pool }]);
    for (const fn of ["adminBusinessPrice", "adminBusinessEnd"]) assert.deepEqual(calls(fn), [{ actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table }, { actions: ["cognito-idp:AdminGetUser"], resource: pool }, businessKey], fn);
    // The owner's dashboard: the whole table read, alone of the functions, and the user pool listed; the overview reads Stripe's subscriptions. Neither writes.
    const listing = { actions: ["cognito-idp:ListUsers", "cognito-idp:ListUsersInGroup"], resource: pool };
    assert.deepEqual(calls("adminOverview"), [{ actions: ["dynamodb:Query", "dynamodb:Scan"], resource: table }, listing, businessKey]);
    assert.deepEqual(calls("adminCustomers"), [{ actions: ["dynamodb:Query", "dynamodb:Scan"], resource: table }, listing]);
    assert.deepEqual(calls("adminRuns"), [{ actions: ["dynamodb:Query", "dynamodb:Scan"], resource: table }]);
    assert.deepEqual(
      Object.entries(allowed).filter(([, statements]) => statements.some((st) => st.actions.some((action) => /^dynamodb:(Scan|Batch)/.test(action)))).map(([fn]) => fn).sort(),
      [`prequal-checker-${name}-adminCustomers`, `prequal-checker-${name}-adminOverview`, `prequal-checker-${name}-adminRuns`],
    );
    assert.deepEqual(
      Object.entries(allowed).filter(([, statements]) => statements.some((st) => st.actions.some((action) => action.startsWith("cognito-idp:ListUsers")))).map(([fn]) => fn).sort(),
      [`prequal-checker-${name}-adminCustomers`, `prequal-checker-${name}-adminOverview`, `prequal-checker-${name}-adminReportsList`, `prequal-checker-${name}-adminSiteRequestsList`],
    );
    // Site requests: an account's put with its domain's count and its day's; the owner's list, with the user pool's emails, and a status set.
    assert.deepEqual(calls("siteRequestsCreate"), [{ actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table }]);
    assert.deepEqual(calls("adminSiteRequestsList"), [{ actions: ["dynamodb:Query"], resource: table }, { actions: ["cognito-idp:ListUsers"], resource: pool }]);
    assert.deepEqual(calls("adminSiteRequestsStatus"), [{ actions: ["dynamodb:Query", "dynamodb:UpdateItem"], resource: table }]);
    // Problem reports: the day's counters and the index item, the report put in its bucket (and an
    // index item taken back where it couldn't be); the owner's list, with the user pool's emails;
    // and a report read whole. None reads an account's partition but the owner's routes' checks.
    const reports = { "Fn::Join": ["", [{ "Fn::GetAtt": ["ReportsBucket", "Arn"] }, "/reports/*"]] };
    assert.deepEqual(calls("reportsCreate"), [{ actions: ["dynamodb:DeleteItem", "dynamodb:PutItem", "dynamodb:UpdateItem"], resource: table }, { actions: ["s3:PutObject"], resource: reports }]);
    assert.deepEqual(calls("adminReportsList"), [{ actions: ["dynamodb:Query"], resource: table }, { actions: ["cognito-idp:ListUsers"], resource: pool }]);
    assert.deepEqual(calls("adminReportsGet"), [{ actions: ["dynamodb:Query"], resource: table }, { actions: ["s3:GetObject"], resource: reports }]);
    // Stripe's secret key, by the name the owner put it under, to the payment functions alone;
    // the webhook's signing secret to the webhook alone; GSI1 to it (an account by its customer) and the testers' list alone.
    const stripeKey = {
      actions: ["secretsmanager:DescribeSecret", "secretsmanager:GetSecretValue"],
      resource: { "Fn::Join": ["", ["arn:", { Ref: "AWS::Partition" }, ":secretsmanager:", { Ref: "AWS::Region" }, ":", { Ref: "AWS::AccountId" }, `:secret:prequal-checker/${name}/stripe-secret-key-??????`]] },
    };
    assert.deepEqual(calls("billingCheckout"), [{ actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table }, stripeKey, { actions: ["cognito-idp:AdminGetUser"], resource: pool }]);
    assert.deepEqual(calls("billingPortal"), [{ actions: ["dynamodb:Query"], resource: table }, stripeKey]);
    assert.deepEqual(calls("billingSwitch"), [{ actions: ["dynamodb:Query"], resource: table }, stripeKey]);
    // A run's person is keyed with the fingerprint secret, to find their claim.
    assert.deepEqual(calls("runsStart"), [{ actions: ["dynamodb:DeleteItem", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table }, stripeKey, fingerprint]);
    // The begin's Stripe calls are a referral's: both accounts' cards.
    assert.deepEqual(calls("runsBegin"), [{ actions: ["dynamodb:DeleteItem", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table }, stripeKey]);
    for (const fn of ["runsRefund", "runsSweep"]) assert.deepEqual(calls(fn), [{ actions: ["dynamodb:DeleteItem", "dynamodb:GetItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table }, stripeKey], fn);
    assert.deepEqual(calls("stripeWebhook"), [
      { actions: ["dynamodb:DeleteItem", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table },
      { actions: ["dynamodb:Query"], resource: { "Fn::Join": ["", [{ "Fn::GetAtt": ["Table", "Arn"] }, "/index/GSI1"]] } },
      stripeKey,
      { actions: ["secretsmanager:DescribeSecret", "secretsmanager:GetSecretValue"], resource: { Ref: "PaymentWebhookSecret" } },
    ]);
    // A friend's referral code entered: the account's partition and the friend's, the code's item, the REFERRED item put; nothing of Stripe's.
    assert.deepEqual(calls("referralsClaim"), [{ actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query"], resource: table }, fingerprint]);
    // A promo code redeemed: looked up in Stripe, the account's PROMOTION# item put and its count raised.
    assert.deepEqual(calls("promotionsRedeem"), [{ actions: ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table }, stripeKey]);
    // The owner's promo codes are Stripe's: the table only says who the owner is, and each code's runs redeemed.
    assert.deepEqual(calls("adminPromotionsCreate"), [{ actions: ["dynamodb:Query"], resource: table }, stripeKey]);
    for (const fn of ["adminPromotionsList", "adminPromotionsEnd"]) assert.deepEqual(calls(fn), [{ actions: ["dynamodb:GetItem", "dynamodb:Query"], resource: table }, stripeKey], fn);
    // The account's data: its partitions and the shared ones' items naming it, and its sign-in in the
    // user pool, read; deleted, those deleted (its runs at stake settled first, with Stripe's refund),
    // its Stripe customer, and its user in the pool, alone of the functions.
    const reportObjects = { "Fn::Join": ["", [{ "Fn::GetAtt": ["ReportsBucket", "Arn"] }, "/reports/*"]] };
    // And the account's backup: listed (its versions' sizes and times) for the download, every version deleted with the account.
    const backupBucket = { "Fn::GetAtt": ["BackupBucket", "Arn"] };
    assert.deepEqual(calls("accountData"), [{ actions: ["dynamodb:GetItem", "dynamodb:Query"], resource: table }, { actions: ["cognito-idp:AdminGetUser", "cognito-idp:AdminListDevices"], resource: pool }, { actions: ["s3:GetObject"], resource: reportObjects }, { actions: ["s3:ListBucketVersions"], resource: backupBucket }]);
    assert.deepEqual(calls("accountDelete"), [
      { actions: ["dynamodb:DeleteItem", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"], resource: table },
      stripeKey,
      { actions: ["cognito-idp:AdminDeleteUser"], resource: pool },
      { actions: ["s3:DeleteObject"], resource: reportObjects },
      { actions: ["s3:ListBucketVersions"], resource: backupBucket },
      { actions: ["s3:DeleteObject", "s3:DeleteObjectVersion"], resource: { "Fn::Join": ["", [backupBucket, "/backups/*"]] } },
      // Its connections to the phone relay, told the account is gone and closed.
      { actions: ["execute-api:ManageConnections"], resource: calls("relaySend")![1]!.resource },
    ]);
    // The backups: the account's partition for its checks, and its object's versions; nothing else of the bucket, nor any other bucket.
    const backups = { "Fn::GetAtt": ["BackupBucket", "Arn"] };
    const backupObjects = { "Fn::Join": ["", [backups, "/backups/*"]] };
    for (const fn of ["backupGet", "backupVersion"]) {
      assert.deepEqual(calls(fn), [{ actions: ["dynamodb:Query"], resource: table }, { actions: ["s3:GetObject", "s3:GetObjectVersion"], resource: backupObjects }, { actions: ["s3:ListBucket"], resource: backups }], fn);
    }
    assert.deepEqual(calls("backupVersions"), [{ actions: ["dynamodb:Query"], resource: table }, { actions: ["s3:ListBucketVersions"], resource: backups }]);
    // A write naming the ETag it replaces needs the object's read too, S3's rule for If-Match.
    assert.deepEqual(calls("backupUpload"), [{ actions: ["dynamodb:Query"], resource: table }, { actions: ["s3:GetObject", "s3:PutObject"], resource: backupObjects }]);
    assert.deepEqual(calls("backupDelete"), [{ actions: ["dynamodb:Query"], resource: table }, { actions: ["s3:ListBucketVersions"], resource: backups }, { actions: ["s3:DeleteObject", "s3:DeleteObjectVersion"], resource: backupObjects }]);
    assert.deepEqual(
      Object.entries(allowed).filter(([, statements]) => JSON.stringify(statements).includes("BackupBucket")).map(([fn]) => fn).sort(),
      ["accountData", "accountDelete", "backupDelete", "backupGet", "backupUpload", "backupVersion", "backupVersions"].map((fn) => `prequal-checker-${name}-${fn}`),
    );
    // The phone companion: the account's partition and its phone partition read, and only the writes
    // each makes; the relay's connections posted to (and closed) by those that tell the other side
    // something, a computer's removal (or its replacement, by a registration) and the account's
    // deletion, which end them; no other function.
    const posting = ["execute-api:ManageConnections"];
    const phoneCalls: Record<string, string[]> = {
      phonePairingStart: ["dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"],
      phonePairingGet: ["dynamodb:Query"],
      phonePairingCancel: ["dynamodb:DeleteItem", "dynamodb:Query"],
      phonePairsCreate: ["dynamodb:DeleteItem", "dynamodb:PutItem", "dynamodb:Query"],
      phonePairsList: ["dynamodb:Query"],
      phonePairsRemove: ["dynamodb:DeleteItem", "dynamodb:Query"],
      relayTicket: ["dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"],
      relaySend: ["dynamodb:DeleteItem", "dynamodb:Query", "dynamodb:UpdateItem"],
      phoneAppPairingGet: ["dynamodb:Query", "dynamodb:UpdateItem"],
      phoneAppPairingAnswer: ["dynamodb:Query", "dynamodb:UpdateItem"],
      phoneAppUnpair: ["dynamodb:DeleteItem", "dynamodb:Query"],
      phoneAppTicket: ["dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"],
      phoneAppSend: ["dynamodb:DeleteItem", "dynamodb:Query", "dynamodb:UpdateItem"],
      relayConnect: ["dynamodb:DeleteItem", "dynamodb:PutItem", "dynamodb:Query"],
      relayDisconnect: ["dynamodb:DeleteItem", "dynamodb:Query"],
    };
    const posts = ["phonePairsCreate", "phonePairsRemove", "relaySend", "phoneAppUnpair", "phoneAppSend", "relayConnect", "relayDisconnect"];
    assert.deepEqual(Object.keys(phoneCalls).sort(), [...PHONE_FUNCTIONS].sort());
    for (const [fn, actions] of Object.entries(phoneCalls)) {
      const made = calls(fn)!;
      assert.deepEqual(made[0], { actions, resource: table }, fn);
      if (posts.includes(fn)) {
        assert.equal(made.length, 2, fn);
        assert.deepEqual(made[1]!.actions, posting, fn);
        assert.match(JSON.stringify(made[1]!.resource), /PhonesRelay.*\/\*\/@connections\/\*/, fn);
      } else assert.equal(made.length, 1, fn);
    }
    assert.deepEqual(
      Object.entries(allowed).filter(([, statements]) => JSON.stringify(statements).includes("execute-api:")).map(([fn]) => fn).sort(),
      [...posts, "accountDelete", "devicesRegister", "devicesRemove"].map((fn) => `prequal-checker-${name}-${fn}`).sort(),
    );
    for (const [fn, statements] of Object.entries(allowed)) {
      if (!fn.endsWith("-stripeWebhook")) assert.ok(!JSON.stringify(statements).includes("PaymentWebhookSecret"), `${fn} can't read the webhook's secret`);
      if (!/-(me|billingCheckout|billingPortal|billingSwitch|runsStart|runsBegin|runsRefund|runsSweep|stripeWebhook|adminBusinessCreate|adminBusinessPrice|adminBusinessEnd|adminOverview|promotionsRedeem|adminPromotionsCreate|adminPromotionsList|adminPromotionsEnd|accountDelete)$/.test(fn)) assert.ok(!JSON.stringify(statements).includes("stripe-secret-key"), `${fn} can't read Stripe's key`);
      if (!/-(stripeWebhook|adminTestersList|adminBusinessList)$/.test(fn)) assert.ok(!JSON.stringify(statements).includes("/index/"), `${fn} can't query an index`);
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
      // Listing the owners' group (the dashboard's) reads it, and changes nothing.
      assert.ok(!/^cognito-idp:(?!ListUsersInGroup$)(.*Group.*|AdminUpdateUserAttributes|AdminSetUserPassword|AdminConfirmSignUp|AdminEnableUser|AdminDisableUser|AdminInitiateAuth|AdminRespondToAuthChallenge|\*)$/.test(action), action);
      assert.ok(!/^(iam|sts):/.test(action), action);
    }
    // Only DELETE /account may delete a user: the caller's own, which the owner's can't be (backend/src/handlers/accountDelete.ts).
    assert.deepEqual(Object.entries(permissions(template)).filter(([, statements]) => statements.some((st) => st.actions.includes("cognito-idp:AdminDeleteUser"))).map(([fn]) => fn), [`prequal-checker-${name}-accountDelete`]);
    // Only the owner's invites, a tester's and a Business account's, may make an account.
    assert.deepEqual(Object.entries(permissions(template)).filter(([, statements]) => statements.some((st) => st.actions.includes("cognito-idp:AdminCreateUser"))).map(([fn]) => fn).sort(), [`prequal-checker-${name}-adminBusinessCreate`, `prequal-checker-${name}-adminTestersCreate`]);
  });

  test(`${name}: the site outcomes' route is the problem reports' function's, as the Site problems panel is the Runs panel's (GET /admin/runs?view=sites): no function or integration more, and the stack within CloudFormation's 500 resources`, () => {
    const resources = template.toJSON().Resources as Record<string, { Type: string; Properties: Record<string, any> }>;
    const functionOf = (key: string) => {
      const target = String((route(template, key).Target as { "Fn::Join"?: [string, Array<{ Ref?: string }>] } | undefined)?.["Fn::Join"]?.[1]?.[1]?.Ref ?? "");
      const uri = resources[target]?.Properties.IntegrationUri;
      const fn = resources[uri?.["Fn::GetAtt"]?.[0]];
      return fn?.Properties.FunctionName;
    };
    assert.equal(functionOf("POST /site-outcomes"), `prequal-checker-${name}-reportsCreate`);
    assert.equal(functionOf("POST /reports"), `prequal-checker-${name}-reportsCreate`);
    assert.equal(functionOf("GET /admin/runs"), `prequal-checker-${name}-adminRuns`);
    // Through POST /reports' own integration, a resource fewer, with its own permission to invoke the function.
    assert.deepEqual(route(template, "POST /site-outcomes").Target, route(template, "POST /reports").Target);
    const invokes = Object.values(resources).filter((r) => r.Type === "AWS::Lambda::Permission" && JSON.stringify(r.Properties.SourceArn).includes("/*/*/site-outcomes"));
    assert.equal(invokes.length, 1);
    // Any app version's, as a problem report is: no minimum version is read for it.
    assert.equal(route(template, "POST /site-outcomes").AuthorizationType, "JWT");
    // The stack's budget, within CloudFormation's 500: what the fold of the functions' policies into
    // their roles left (prod's one more, its www redirect). A feature's new resources raise it, knowingly.
    assert.ok(Object.keys(resources).length <= (name === "prod" ? 436 : 435), `${Object.keys(resources).length} resources`);
  });

  test(`${name}: each function's grants are one inline policy of its role's, grants, not a policy beside it; the only separate policies are the sign-out of the user pool's trigger (which the pool names), the deployer's, the releaser's and the publisher's`, () => {
    const resources = template.toJSON().Resources as Record<string, { Type: string; Properties: Record<string, any> }>;
    for (const fn of Object.values(template.findResources("AWS::Lambda::Function"))) {
      const role = resources[(fn.Properties.Role as { "Fn::GetAtt": [string, string] })["Fn::GetAtt"][0]]!;
      assert.deepEqual(role.Properties.Policies.map((p: { PolicyName: string }) => p.PolicyName), ["grants"], fn.Properties.FunctionName);
      assert.ok(role.Properties.Policies[0].PolicyDocument.Statement.length > 0, fn.Properties.FunctionName);
    }
    const separate = Object.entries(template.findResources("AWS::IAM::Policy")).map(([id, p]) => ({ id, roles: p.Properties.Roles.map((r: { Ref: string }) => r.Ref) }));
    assert.equal(separate.length, 4, JSON.stringify(separate));
    const roleOf = (fn: string) => (Object.values(template.findResources("AWS::Lambda::Function")).find((f) => f.Properties.FunctionName === `prequal-checker-${name}-${fn}`)!.Properties.Role as { "Fn::GetAtt": [string, string] })["Fn::GetAtt"][0];
    const signOut = separate.filter((p) => p.id.startsWith("AuthPostConfirmationSignOut"));
    assert.deepEqual(signOut.map((p) => p.roles), [[roleOf("postConfirmation")]]);
    const named = (roleName: string) => Object.entries(template.findResources("AWS::IAM::Role")).find(([, r]) => JSON.stringify(r.Properties.RoleName ?? "").includes(roleName))?.[0];
    for (const roleName of ["-deployer", "-releaser", "-catalog-publisher"]) assert.equal(separate.filter((p) => p.roles.includes(named(roleName))).length, 1, roleName);
  });

  test(`${name}: each function of a route the app calls is told the minimum app version's parameter and may read it alone; Stripe's webhook, the triggers, the sweep, the problem reports (which any version sends), the phone app's routes (the one published) and the relay's aren't, and no deploy makes it`, () => {
    const allowed = permissions(template);
    const variables = (fn: string) => Object.values(template.findResources("AWS::Lambda::Function")).find((f) => f.Properties.FunctionName === `prequal-checker-${name}-${fn}`)?.Properties.Environment.Variables;
    const parameter = { "Fn::Join": ["", ["arn:", { Ref: "AWS::Partition" }, ":ssm:", { Ref: "AWS::Region" }, ":", { Ref: "AWS::AccountId" }, `:parameter/prequal-checker/${name}/min-app-version`]] };
    const app = FUNCTIONS.filter((fn) => !["preSignUp", "postConfirmation", "runsSweep", "stripeWebhook", "reportsCreate", "relayConnect", "relayDisconnect"].includes(fn) && !fn.startsWith("phoneApp"));
    for (const fn of FUNCTIONS) {
      const ssm = allowed[`prequal-checker-${name}-${fn}`]!.filter((st) => st.actions.some((action) => action.startsWith("ssm:")));
      assert.deepEqual(ssm, app.includes(fn) ? [{ actions: ["ssm:GetParameter"], resource: parameter }] : [], fn);
      assert.equal(variables(fn).MIN_APP_VERSION_PARAMETER, app.includes(fn) ? `/prequal-checker/${name}/min-app-version` : undefined, fn);
    }
    // The administrator's script sets it (npm run admin -- min-version): a deploy never resets it.
    template.resourceCountIs("AWS::SSM::Parameter", 0);
  });

  test(`${name}: the functions that use the table are told its name, and GET /me where the terms' documents are`, () => {
    const variables = (fn: string) => Object.values(template.findResources("AWS::Lambda::Function")).find((f) => f.Properties.FunctionName === `prequal-checker-${name}-${fn}`)?.Properties.Environment.Variables;
    for (const fn of FUNCTIONS.filter((fn) => fn !== "health" && fn !== "preSignUp")) assert.deepEqual(variables(fn).TABLE_NAME, { Ref: "Table" }, fn);
    assert.deepEqual(variables("sites").CATALOG_BUCKET, { Ref: "CatalogBucket" });
    assert.equal(variables("me").CATALOG_BUCKET, undefined);
    assert.equal(variables("health").TABLE_NAME, undefined);
    assert.equal(variables("preSignUp").TABLE_NAME, undefined);
    // The functions that key what the app fingerprints are told the secret's ARN, never its value.
    const keying = ["me", "devicesRegister", "profilesClaim", "runsStart", "trialSignups", "referralsClaim"];
    for (const fn of keying) assert.deepEqual(variables(fn).FINGERPRINT_SECRET_ARN, { Ref: "FingerprintSecret" }, fn);
    for (const fn of FUNCTIONS.filter((fn) => !keying.includes(fn))) assert.equal(variables(fn).FINGERPRINT_SECRET_ARN, undefined, fn);
    // The user pool, to the device and owner routes that ask it, and the email's change (GET /me's function).
    for (const fn of ["me", "devicesRegister", "devicesRemove", "adminTestersCreate", "adminTestersList", "adminTestersCancel", "adminBusinessCreate", "adminBusinessList", "adminBusinessPrice", "adminBusinessEnd", "adminOverview", "adminCustomers", "adminSiteRequestsList", "adminReportsList", "billingCheckout", "accountData", "accountDelete"]) assert.deepEqual(variables(fn).USER_POOL_ID, { Ref: "UserPool" }, fn);
    for (const fn of ["terms", "trialSignups", "devicesList", "sessionsLease", "sessionsRelease", "profilesClaim", "siteRequestsCreate", "adminSiteRequestsStatus", "billingPortal", "billingSwitch", "runsStart", "runsBegin", "runsRefund", "runsSweep", "stripeWebhook", "referralsClaim", "promotionsRedeem", "adminPromotionsCreate", "adminPromotionsList", "adminPromotionsEnd", "reportsCreate", "adminReportsGet"]) assert.equal(variables(fn).USER_POOL_ID, undefined, fn);
    // No function is told of an email sender.
    for (const fn of FUNCTIONS) assert.ok(!Object.keys(variables(fn)).some((variable) => variable.startsWith("CODE_EMAIL")), fn);
    // Stripe's key by its name, to the payment functions (and GET /me, reading a discount); the webhook's secret by its ARN, to the webhook; never a value.
    const stripeFunctions = ["me", "billingCheckout", "billingPortal", "billingSwitch", "runsStart", "runsRefund", "runsSweep", "stripeWebhook", "adminBusinessCreate", "adminBusinessPrice", "adminBusinessEnd", "adminOverview", "runsBegin", "promotionsRedeem", "adminPromotionsCreate", "adminPromotionsList", "adminPromotionsEnd", "accountDelete"];
    for (const fn of stripeFunctions) assert.equal(variables(fn).STRIPE_SECRET_KEY_NAME, `prequal-checker/${name}/stripe-secret-key`, fn);
    for (const fn of FUNCTIONS.filter((fn) => !stripeFunctions.includes(fn))) assert.equal(variables(fn).STRIPE_SECRET_KEY_NAME, undefined, fn);
    assert.deepEqual(variables("stripeWebhook").PAYMENT_WEBHOOK_SECRET_ARN, { Ref: "PaymentWebhookSecret" });
    for (const fn of FUNCTIONS.filter((fn) => fn !== "stripeWebhook")) assert.equal(variables(fn).PAYMENT_WEBHOOK_SECRET_ARN, undefined, fn);
    // Checkout's, the portal's and a run's confirmation's pages to come back to are on the stack's own distribution.
    for (const fn of ["billingCheckout", "billingPortal", "runsStart"]) assert.match(JSON.stringify(variables(fn).DOWNLOADS_URL), /https:\/\/.*DistributionCdn.*DomainName/, fn);
    // GET /me links the terms' documents, published on the stack's own distribution.
    assert.match(JSON.stringify(variables("me").DOWNLOADS_URL), /https:\/\/.*DistributionCdn.*DomainName/);
    assert.equal(variables("terms").DOWNLOADS_URL, undefined);
  });

  test(`${name}: the app clients, the desktop app's and the phone app's, are public, sign in with SRP, have OAuth off, and give short-lived tokens they can revoke`, () => {
    for (const id of ["DesktopClient", "PhoneClient"]) {
    const client = byId(template, id).Properties;
    assert.equal(client.ClientName, `prequal-checker-${name}-${id === "DesktopClient" ? "desktop" : "phone"}`);
    assert.equal(client.GenerateSecret, false);
    assert.deepEqual([...(client.ExplicitAuthFlows as string[])].sort(), ["ALLOW_REFRESH_TOKEN_AUTH", "ALLOW_USER_SRP_AUTH"]);
    assert.equal(client.AllowedOAuthFlowsUserPoolClient, false);
    assert.equal(client.PreventUserExistenceErrors, "ENABLED");
    assert.equal(client.EnableTokenRevocation, true);
    assert.deepEqual([client.AccessTokenValidity, client.IdTokenValidity, client.RefreshTokenValidity], [60, 60, 43200]);
    assert.deepEqual(client.TokenValidityUnits, { AccessToken: "minutes", IdToken: "minutes", RefreshToken: "minutes" });
    assert.equal(client.AuthSessionValidity, 10);
    }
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
    assert.equal(pool.AdminCreateUserConfig.InviteMessageTemplate, undefined, "no invite is emailed: its temporary password is shown to whoever made the account");
    assert.ok(!JSON.stringify(pool).includes("Prequal Checker"), "its emails say OneProfile");
    // Cognito's own sender, for a forgotten password's code: no SES, no domain.
    assert.deepEqual(pool.EmailConfiguration, { EmailSendingAccount: "COGNITO_DEFAULT" });
  });

  test(`${name}: the pre sign-up trigger checks a new account's email and confirms it, the post confirmation trigger signs a reset password's account out everywhere, and Cognito alone may call them`, () => {
    const pool = only(template, "AWS::Cognito::UserPool").Properties as Record<string, any>;
    const trigger = (handler: string) => Object.entries(template.findResources("AWS::Lambda::Function")).find(([, fn]) => fn.Properties.FunctionName === `prequal-checker-${name}-${handler}`)!;
    const [preSignUp, postConfirmation] = [trigger("preSignUp"), trigger("postConfirmation")];
    assert.ok(preSignUp && postConfirmation);
    assert.deepEqual(pool.LambdaConfig, { PreSignUp: { "Fn::GetAtt": [preSignUp[0], "Arn"] }, PostConfirmation: { "Fn::GetAtt": [postConfirmation[0], "Arn"] } });
    for (const [id] of [preSignUp, postConfirmation]) {
      const permissions = Object.values(template.findResources("AWS::Lambda::Permission")).filter((p) => JSON.stringify(p.Properties.FunctionName) === JSON.stringify({ "Fn::GetAtt": [id, "Arn"] }));
      assert.deepEqual(
        permissions.map((p) => [p.Properties.Principal, p.Properties.SourceArn]),
        [["cognito-idp.amazonaws.com", { "Fn::GetAtt": ["UserPool", "Arn"] }]],
      );
    }
  });

  test(`${name}: the webhook's secret is the random placeholder CloudFormation made once, never regenerated over Stripe's`, () => {
    // A changed GenerateSecretString would generate a new value over the one put in (docs/deployment.md, section 9).
    const secret = (template.toJSON().Resources as Record<string, { Properties: Record<string, unknown> }>).PaymentWebhookSecret;
    assert.deepEqual(secret?.Properties, { Description: `Prequal Checker (${name}): Stripe's webhook signing secret`, GenerateSecretString: { ExcludePunctuation: true, PasswordLength: 64 }, Tags: [{ Key: "app", Value: "prequal-checker" }, { Key: "environment", Value: name }] });
  });

  test(`${name}: the payment functions and the owner's dashboard have time for Stripe's calls and the table's read, within API Gateway's 30 seconds; the hourly sweep, 5 minutes for a batch of runs`, () => {
    for (const fn of Object.values(template.findResources("AWS::Lambda::Function"))) {
      const name = fn.Properties.FunctionName as string;
      const payment = /-(me|billingCheckout|billingPortal|billingSwitch|runsStart|runsBegin|runsRefund|stripeWebhook|adminBusinessCreate|adminBusinessPrice|adminBusinessEnd|promotionsRedeem|adminPromotionsCreate|adminPromotionsList|adminPromotionsEnd|accountDelete)$/.test(name);
      const dashboard = /-(adminOverview|adminCustomers|adminRuns)$/.test(name);
      assert.equal(fn.Properties.Timeout, name.endsWith("-runsSweep") ? 300 : payment || dashboard ? 25 : 10, name);
      assert.equal(fn.Properties.MemorySize, dashboard ? 512 : 256, name);
    }
  });

  test(`${name}: the code names no AWS account: a synth without one has none in its template`, () => {
    // Not counting the functions' asset hashes (hex, whose digits can run 12 long by chance).
    const text = JSON.stringify(template.toJSON()).replace(/"S3Key":"[0-9a-f]{64}\.zip"/g, '"S3Key":"<asset>"');
    assert.doesNotMatch(text, /(?<!\d)\d{12}(?!\d)/);
  });

  test(`${name}: the outputs the app's config is made from`, () => {
    for (const output of ["Environment", "Region", "ApiUrl", "UserPoolId", "UserPoolClientId", "TableName", "PaymentWebhookSecretArn", "StripeSecretKeyName", "DownloadsUrl", "DownloadsBucketName", "CatalogBucketName", "CatalogKeyArn", "BackupBucketName", "CatalogPublisherRoleArn", "DeployerRoleArn", "ReleaserRoleArn", "PhoneClientId", "RelayUrl"]) template.hasOutput(output, {});
    template.hasOutput("StripeSecretKeyName", { Value: `prequal-checker/${name}/stripe-secret-key` });
    template.hasOutput("Environment", { Value: name });
  });

  test(`${name}: the phone relay is a WebSocket API whose $connect takes a ticket, whose keepalive calls no function, throttled`, () => {
    const relay = Object.entries(template.findResources("AWS::ApiGatewayV2::Api")).find(([, a]) => a.Properties.ProtocolType === "WEBSOCKET")!;
    const routes = Object.values(template.findResources("AWS::ApiGatewayV2::Route")).filter((r) => JSON.stringify(r.Properties.ApiId) === JSON.stringify({ Ref: relay[0] }));
    assert.deepEqual(routes.map((r) => r.Properties.RouteKey).sort(), ["$connect", "$disconnect", "ping"]);
    // No authorizer: a WebSocket can't send a token; $connect's function takes the one-time ticket a signed-in route gave.
    for (const r of routes) assert.equal(r.Properties.AuthorizationType ?? "NONE", "NONE", r.Properties.RouteKey);
    const integrations = Object.values(template.findResources("AWS::ApiGatewayV2::Integration")).filter((i) => JSON.stringify(i.Properties.ApiId) === JSON.stringify({ Ref: relay[0] }));
    assert.deepEqual(integrations.map((i) => i.Properties.IntegrationType).sort(), ["AWS_PROXY", "AWS_PROXY", "MOCK"]);
    const stage = Object.values(template.findResources("AWS::ApiGatewayV2::Stage")).find((st) => JSON.stringify(st.Properties.ApiId) === JSON.stringify({ Ref: relay[0] }))!;
    assert.equal(stage.Properties.StageName, "live");
    assert.deepEqual(stage.Properties.DefaultRouteSettings, { ThrottlingRateLimit: environments[name].throttle.rateLimit, ThrottlingBurstLimit: environments[name].throttle.burstLimit });
    // An access log would need the account's API Gateway logging role, which no stack sets: $connect's and $disconnect's functions log each connection.
    assert.equal(stage.Properties.AccessLogSettings, undefined);
    // Each phone function knows the table, where to post, and the address tickets connect to.
    for (const fn of PHONE_FUNCTIONS) {
      const variables = Object.values(template.findResources("AWS::Lambda::Function")).find((f) => f.Properties.FunctionName === `prequal-checker-${name}-${fn}`)!.Properties.Environment.Variables;
      assert.deepEqual(variables.TABLE_NAME, { Ref: "Table" }, fn);
      assert.match(JSON.stringify(variables.RELAY_ENDPOINT), /https:\/\/.*PhonesRelay.*\/live/, fn);
      assert.match(JSON.stringify(variables.RELAY_URL), /wss:\/\/.*PhonesRelay.*\/live/, fn);
    }
    template.hasOutput("RelayUrl", { Value: Match.objectLike({ "Fn::Join": Match.anyValue() }) });
    template.hasOutput("PhoneClientId", { Value: { Ref: "PhoneClient" } });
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
      ViewerCertificate?: Record<string, unknown>;
      DefaultRootObject?: string;
      PriceClass: string;
      DefaultCacheBehavior: Record<string, unknown>;
      CacheBehaviors: Record<string, unknown>[];
      Origins: { S3OriginConfig?: { OriginAccessIdentity: string }; OriginAccessControlId?: unknown }[];
    };
    if (name === "prod") {
      // oneprofileapp.com, with the certificate requested for it by hand (us-east-1), named without the account's id.
      assert.deepEqual(config.Aliases, ["oneprofileapp.com", "www.oneprofileapp.com"]);
      assert.equal(config.ViewerCertificate?.SslSupportMethod, "sni-only");
      assert.equal(config.ViewerCertificate?.MinimumProtocolVersion, "TLSv1.2_2021");
      assert.match(JSON.stringify(config.ViewerCertificate?.AcmCertificateArn), /:acm:us-east-1:".*AWS::AccountId.*certificate\/4e5323bc-3983-4e43-a8d4-84f3b66ee51b/);
      for (const behavior of [config.DefaultCacheBehavior, ...config.CacheBehaviors]) {
        assert.deepEqual((behavior.FunctionAssociations as { EventType: string }[]).map((association) => association.EventType), ["viewer-request"], "www redirected on every path");
      }
      const fn = only(template, "AWS::CloudFront::Function").Properties as { Name: string; FunctionCode: string };
      assert.equal(fn.Name, "prequal-checker-prod-www-redirect");
      assert.equal(fn.FunctionCode, wwwRedirect("oneprofileapp.com"));
    } else {
      assert.equal(config.Aliases, undefined, "no custom domain");
      assert.equal(config.ViewerCertificate, undefined, "CloudFront's own certificate");
      template.resourceCountIs("AWS::CloudFront::Function", 0);
    }
    assert.equal(config.DefaultRootObject, "index.html", "the site's home page at its root");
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

  test(`${name}: the site catalog is signed by a KMS key of ECDSA P-256, which only the deployer, the publishing workflow and the release workflow (the Mac's update) may sign with`, () => {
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
    assert.ok(signers.includes(`role/prequal-checker-${name}-releaser`), "the release workflow's releaser, which signs the Mac's update");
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

  test(`${name}: problem reports are in a private, encrypted bucket of their own, each gone after 90 days as its index item is, which only the report routes reach`, () => {
    const bucket = byId(template, "ReportsBucket").Properties;
    assert.deepEqual(bucket.PublicAccessBlockConfiguration, { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true });
    assert.deepEqual(bucket.BucketEncryption, { ServerSideEncryptionConfiguration: [{ ServerSideEncryptionByDefault: { SSEAlgorithm: "AES256" } }] });
    assert.equal(bucket.VersioningConfiguration, undefined);
    assert.deepEqual(bucket.LifecycleConfiguration, { Rules: [{ Id: "reports", Prefix: "reports/", ExpirationInDays: 90, AbortIncompleteMultipartUpload: { DaysAfterInitiation: 1 }, Status: "Enabled" }] });
    const statements = bucketPolicy(template, "ReportsBucket");
    assert.deepEqual(statements.map((st) => st.Effect), ["Deny"], "the bucket's policy lets no one in");
    const variables = (fn: string) => Object.values(template.findResources("AWS::Lambda::Function")).find((f) => f.Properties.FunctionName === `prequal-checker-${name}-${fn}`)?.Properties.Environment.Variables;
    for (const fn of ["reportsCreate", "adminReportsGet", "accountData", "accountDelete"]) assert.deepEqual(variables(fn).REPORTS_BUCKET, { Ref: "ReportsBucket" }, fn);
    // And the account's own data: its reports read for its download, deleted with it.
    const reaching = Object.entries(permissions(template)).filter(([, statements]) => JSON.stringify(statements).includes("ReportsBucket")).map(([fn]) => fn).sort();
    assert.deepEqual(reaching, [`prequal-checker-${name}-accountData`, `prequal-checker-${name}-accountDelete`, `prequal-checker-${name}-adminReportsGet`, `prequal-checker-${name}-reportsCreate`]);
  });

  test(`${name}: the backups are in a private, versioned, encrypted bucket of their own, each upload conditional, each replaced one kept 30 days`, () => {
    const bucket = byId(template, "BackupBucket").Properties;
    assert.deepEqual(bucket.PublicAccessBlockConfiguration, { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true });
    assert.deepEqual(bucket.VersioningConfiguration, { Status: "Enabled" });
    assert.deepEqual(bucket.BucketEncryption, { ServerSideEncryptionConfiguration: [{ ServerSideEncryptionByDefault: { SSEAlgorithm: "AES256" } }] });
    assert.deepEqual(bucket.OwnershipControls, { Rules: [{ ObjectOwnership: "BucketOwnerEnforced" }] });
    assert.deepEqual(bucket.LifecycleConfiguration, {
      Rules: [{ Id: "replaced-backups", Status: "Enabled", NoncurrentVersionExpiration: { NoncurrentDays: 30, NewerNoncurrentVersions: 10 }, AbortIncompleteMultipartUpload: { DaysAfterInitiation: 1 }, ExpiredObjectDeleteMarker: true }],
    });
    const statements = bucketPolicy(template, "BackupBucket");
    assert.deepEqual(statements.map((st) => st.Effect), ["Deny", "Deny"], "the bucket's policy lets no one in");
    assert.deepEqual(statements[0]?.Condition, { Bool: { "aws:SecureTransport": "false" } });
    assert.deepEqual([statements[1]?.Action].flat(), ["s3:PutObject"]);
    assert.deepEqual(statements[1]?.Condition, { Null: { "s3:if-match": "true", "s3:if-none-match": "true" } });
    const variables = (fn: string) => Object.values(template.findResources("AWS::Lambda::Function")).find((f) => f.Properties.FunctionName === `prequal-checker-${name}-${fn}`)?.Properties.Environment.Variables;
    for (const fn of ["backupGet", "backupVersions", "backupVersion", "backupUpload", "backupDelete"]) assert.deepEqual(variables(fn).BACKUP_BUCKET, { Ref: "BackupBucket" }, fn);
  });
}

/** The role named `roleName` in `template`: its trust and its policies' statements. */
function roleNamed(template: Template, roleName: string): { trust: any[]; maxSession: unknown; statements: Statement[] } {
  const [id, role] = Object.entries(template.findResources("AWS::IAM::Role")).find(([, r]) => r.Properties.RoleName === roleName) ?? [];
  assert.ok(id && role, roleName);
  return { trust: role.Properties.AssumeRolePolicyDocument.Statement, maxSession: role.Properties.MaxSessionDuration, statements: roleStatements(template, id) };
}

/**
 * GitHub's OIDC trust of this repository's jobs in `name`'s GitHub environment, run from master,
 * alone: the token's audience, its subject (the repository by its ids, and the environment) and its
 * ref, all three to the letter.
 */
function assertTrustsGitHubEnvironment(trust: any[], name: EnvironmentName): void {
  assert.equal(trust.length, 1);
  assert.equal(trust[0].Effect, "Allow");
  assert.equal(trust[0].Action, "sts:AssumeRoleWithWebIdentity");
  assert.match(JSON.stringify(trust[0].Principal.Federated), /oidc-provider\/token\.actions\.githubusercontent\.com/);
  assert.deepEqual(trust[0].Condition, {
    StringEquals: {
      "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
      "token.actions.githubusercontent.com:sub": `repo:toniojbusiness@266634719/prequal-checker@1418142176:environment:${name}`,
      "token.actions.githubusercontent.com:ref": "refs/heads/master",
    },
  });
}

/** Whether `trust` lets in a GitHub token with these claims, as STS reads the trust's one StringEquals condition. */
function admits(trust: any[], claims: { aud: string; sub: string; ref: string }): boolean {
  const wanted = trust[0].Condition.StringEquals as Record<string, string>;
  const got: Record<string, string> = Object.fromEntries(Object.entries(claims).map(([claim, value]) => [`token.actions.githubusercontent.com:${claim}`, value]));
  return Object.keys(trust[0].Condition).length === 1 && Object.entries(wanted).every(([key, value]) => got[key] === value);
}

test("each GitHub role admits master's runs in its own environment, and no branch's, tag's or pull request's", () => {
  // The claims as GitHub's tokens carry them (decoded from a run of each, 2026-10-15).
  const subject = (env: string) => `repo:toniojbusiness@266634719/prequal-checker@1418142176:environment:${env}`;
  for (const name of ENVIRONMENTS) {
    for (const role of ["deployer", "catalog-publisher", "releaser"]) {
      const { trust } = roleNamed(templates[name], `prequal-checker-${name}-${role}`);
      const at = `${name}'s ${role}`;
      assert.ok(admits(trust, { aud: "sts.amazonaws.com", sub: subject(name), ref: "refs/heads/master" }), `${at}: master's run`);
      // What any branch could get before: a run of its own workflow in the environment.
      assert.ok(!admits(trust, { aud: "sts.amazonaws.com", sub: subject(name), ref: "refs/heads/fm/pq-oidc-probe" }), `${at}: a branch's run`);
      assert.ok(!admits(trust, { aud: "sts.amazonaws.com", sub: subject(name), ref: "refs/tags/v1.1.0" }), `${at}: a tag's run`);
      assert.ok(!admits(trust, { aud: "sts.amazonaws.com", sub: subject(name), ref: "refs/pull/51/merge" }), `${at}: a pull request's run`);
      assert.ok(!admits(trust, { aud: "sts.amazonaws.com", sub: subject(name === "dev" ? "prod" : "dev"), ref: "refs/heads/master" }), `${at}: master's run in another environment`);
      assert.ok(!admits(trust, { aud: "sts.amazonaws.com", sub: "repo:toniojbusiness@266634719/prequal-checker@1418142176:ref:refs/heads/master", ref: "refs/heads/master" }), `${at}: master's run in no environment`);
      assert.ok(!admits(trust, { aud: "sts.amazonaws.com", sub: subject(name).replace("@1418142176", "@1"), ref: "refs/heads/master" }), `${at}: a recreated repository of the same name`);
      assert.ok(!admits(trust, { aud: "https://github.com/toniojbusiness", sub: subject(name), ref: "refs/heads/master" }), `${at}: another audience`);
    }
  }
});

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
    // Its nested stacks', which CDK's change set includes, only to read: this environment's alone.
    const nested = statements.filter((st) => JSON.stringify(st.Resource).includes(`stack/PrequalChecker-${name}-*/*`));
    assert.deepEqual(nested.map((st) => ({ actions: [st.Action].flat().sort(), resource: st.Resource })), [
      {
        actions: ["cloudformation:DescribeChangeSet", "cloudformation:DescribeStackEvents", "cloudformation:DescribeStackResources", "cloudformation:DescribeStacks", "cloudformation:GetTemplate", "cloudformation:ListStackResources"],
        resource: arnOf("cloudformation", `stack/PrequalChecker-${name}-*/*`),
      },
    ]);
    const passRole = statements.find((st) => [st.Action].flat().includes("iam:PassRole"));
    assert.match(JSON.stringify(passRole?.Resource), /role\/cdk-hnb659fds-cfn-exec-role-/);
    assert.deepEqual(passRole?.Condition, { StringEquals: { "iam:PassedToService": "cloudformation.amazonaws.com" } });
    const downloads = statements.filter((st) => JSON.stringify(st.Resource).includes("DownloadsBucket"));
    const downloadsAccess = downloads.map((st) => ({ actions: [st.Action].flat().sort(), resource: st.Resource }));
    const objects = (prefix: string) => ({ "Fn::Join": ["", [{ "Fn::GetAtt": ["DownloadsBucket", "Arn"] }, `/${prefix}/*`]] });
    assert.deepEqual(downloadsAccess, [
      { actions: ["s3:PutObject"], resource: [objects("legal"), objects("billing"), ...["index.html", "pricing", "downloads", "contact"].map((key) => ({ "Fn::Join": ["", [{ "Fn::GetAtt": ["DownloadsBucket", "Arn"] }, `/${key}`]] })), objects("site"), objects("phone"), objects("ads/reddit")] },
    ], "the terms, the billing pages, the site's pages and pictures and the phone app: nothing else of the bucket (the releases are the releaser's), and no delete");
    // Nothing of the account's but the stack's own and what the CDK's bootstrap made.
    for (const statement of statements) {
      const resource = JSON.stringify(statement.Resource);
      assert.match(resource, /stack\/PrequalChecker-|stack\/CDKToolkit|cdk-hnb659fds-|cdk-bootstrap\/hnb659fds|DownloadsBucket|CatalogKey/);
    }
  });

  test(`${name}: GitHub Actions releases the app through OIDC, as this repository's ${name} environment, with a role that may read the stack's outputs, list the bucket, write releases/ and sign the Mac's update, and nothing else`, () => {
    const { trust, maxSession, statements } = roleNamed(templates[name], `prequal-checker-${name}-releaser`);
    assertTrustsGitHubEnvironment(trust, name);
    assert.equal(maxSession, 3600);
    assert.deepEqual(
      statements.map((st) => ({ actions: [st.Action].flat().sort(), resource: st.Resource, condition: st.Condition })),
      [
        { actions: ["cloudformation:DescribeStacks"], resource: arnOf("cloudformation", `stack/PrequalChecker-${name}/*`), condition: undefined },
        { actions: ["s3:GetObject", "s3:PutObject"], resource: { "Fn::Join": ["", [{ "Fn::GetAtt": ["DownloadsBucket", "Arn"] }, "/releases/*"]] }, condition: undefined },
        // A feed not published yet answers 404 rather than 403 (an environment's first release).
        { actions: ["s3:ListBucket"], resource: { "Fn::GetAtt": ["DownloadsBucket", "Arn"] }, condition: undefined },
        // But not the catalog bucket: it signs the Mac's update, and can't publish a catalog.
        { actions: ["kms:Sign"], resource: { "Fn::GetAtt": ["CatalogKey", "Arn"] }, condition: undefined },
      ],
    );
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
    for (const id of ["DownloadsBucket", "CatalogBucket", "CatalogKey", "ReportsBucket", "BackupBucket"]) assert.equal(byId(template, id).DeletionPolicy, "Retain", id);
  }
});

test("no environment names an email sender, and prod deploys as configured: nothing to set up in SES first", () => {
  for (const name of ENVIRONMENTS) {
    assert.ok(!("deviceCodes" in environments[name]) && !("email" in environments[name]), name);
    assert.deepEqual(only(templates[name], "AWS::Cognito::UserPool").Properties.EmailConfiguration, { EmailSendingAccount: "COGNITO_DEFAULT" });
  }
  assert.doesNotThrow(() => synth("prod", environments.prod));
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
  for (const id of ["DownloadsBucket", "CatalogBucket", "CatalogKey", "ReportsBucket", "BackupBucket"]) assert.equal(byId(template, id).DeletionPolicy, "Delete", id);
  for (const secret of Object.values(template.findResources("AWS::SecretsManager::Secret"))) assert.equal(secret.DeletionPolicy, "Delete");
});

test("the table is on demand, keyed PK and SK, with GSI1", () => {
  const table = only(templates.prod, "AWS::DynamoDB::Table").Properties;
  assert.equal(table.BillingMode, "PAY_PER_REQUEST");
  assert.deepEqual(table.KeySchema, [{ AttributeName: "PK", KeyType: "HASH" }, { AttributeName: "SK", KeyType: "RANGE" }]);
  assert.deepEqual((table.GlobalSecondaryIndexes as { IndexName: string; KeySchema: unknown }[]).map((index) => [index.IndexName, index.KeySchema]), [["GSI1", [{ AttributeName: "GSI1PK", KeyType: "HASH" }, { AttributeName: "GSI1SK", KeyType: "RANGE" }]]]);
  assert.deepEqual(table.TimeToLiveSpecification, { AttributeName: "expiresAt", Enabled: true });
});

test("every environment's API 5xx alarm, and its runs sweep's failures, are emailed to the owner", () => {
  assert.equal(ALARM_EMAIL, "toniojbusiness@gmail.com");
  for (const name of ENVIRONMENTS) {
    assert.equal(environments[name].alarmEmail, ALARM_EMAIL, name);
    templates[name].resourceCountIs("AWS::CloudWatch::Alarm", 2);
    templates[name].hasResourceProperties("AWS::CloudWatch::Alarm", { AlarmName: `prequal-checker-${name}-api-5xx`, MetricName: "5xx", Namespace: "AWS/ApiGateway", Threshold: 5 });
    templates[name].hasResourceProperties("AWS::CloudWatch::Alarm", { AlarmName: `prequal-checker-${name}-runs-sweep-errors`, MetricName: "Errors", Namespace: "AWS/Lambda", Threshold: 1, Period: 3600, AlarmActions: [{ Ref: Match.stringLikeRegexp("AlarmTopic") }] });
    templates[name].resourceCountIs("AWS::SNS::Subscription", 1);
    templates[name].hasResourceProperties("AWS::SNS::Subscription", { Protocol: "email", Endpoint: ALARM_EMAIL });
  }
});

test("the runs sweep runs every hour, tried twice more should a run fail", () => {
  for (const name of ENVIRONMENTS) {
    const rule = only(templates[name], "AWS::Events::Rule").Properties as { ScheduleExpression: string; State: string; Targets: Array<{ Arn: unknown; RetryPolicy: unknown }> };
    assert.deepEqual([rule.ScheduleExpression, rule.State, rule.Targets.length, rule.Targets[0]?.RetryPolicy], ["rate(1 hour)", "ENABLED", 1, { MaximumRetryAttempts: 2 }], name);
    assert.match(JSON.stringify(rule.Targets[0]?.Arn), /RunsSweep/);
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
    assert.equal(resources.PhoneClient?.Type, "AWS::Cognito::UserPoolClient");
    assert.equal(resources.PaymentWebhookSecret?.Type, "AWS::SecretsManager::Secret");
    assert.equal(resources.FingerprintSecret?.Type, "AWS::SecretsManager::Secret");
    assert.equal(resources.DownloadsBucket?.Type, "AWS::S3::Bucket");
    assert.equal(resources.CatalogBucket?.Type, "AWS::S3::Bucket");
    assert.equal(resources.ReportsBucket?.Type, "AWS::S3::Bucket");
    assert.equal(resources.CatalogKey?.Type, "AWS::KMS::Key");
    assert.equal(resources.BackupBucket?.Type, "AWS::S3::Bucket");
    // What a deploy from GitHub Actions refuses to replace (scripts/changeSet.ts): every one of them.
    assert.deepEqual([...DATA_RESOURCES].sort(), ["BackupBucket", "CatalogBucket", "CatalogKey", "DesktopClient", "DownloadsBucket", "FingerprintSecret", "PaymentWebhookSecret", "PhoneClient", "ReportsBucket", "Table", "UserPool"]);
    for (const id of DATA_RESOURCES) assert.ok(resources[id], id);
  }
});

test("each feature area is its own construct, so each phase changes its own file", () => {
  const app = new App();
  const stack = new BackendStack(app, "Features", { config: environments.dev, code: backendCode() });
  for (const feature of ["Data", "Auth", "Api", "Account", "Devices", "Sites", "Admin", "Distribution", "Payments", "Backups", "Phones", "Deployer", "Releaser"]) assert.ok(stack.node.tryFindChild(feature), feature);
});

test("the www redirect sends www's requests to the same path and query at the domain, and lets the domain's own through", () => {
  const handler = new Function(`${wwwRedirect("oneprofileapp.com")}; return handler;`)() as (event: unknown) => { statusCode?: number; headers?: { location: { value: string } }; uri?: string };
  const request = (host: string, uri: string, querystring: Record<string, { value: string }> = {}) => ({ request: { uri, querystring, headers: { host: { value: host } } } });
  const www = handler(request("www.oneprofileapp.com", "/releases/latest.yml", { a: { value: "1" }, b: { value: "" } }));
  assert.equal(www.statusCode, 301);
  assert.equal(www.headers?.location.value, "https://oneprofileapp.com/releases/latest.yml?a=1&b");
  assert.equal(handler(request("www.oneprofileapp.com", "/")).headers?.location.value, "https://oneprofileapp.com/");
  for (const host of ["oneprofileapp.com", "d1szvn61jilevt.cloudfront.net"]) assert.equal(handler(request(host, "/index.html")).uri, "/index.html", host);
});
