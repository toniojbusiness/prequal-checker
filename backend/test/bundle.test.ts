import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import Stripe from "stripe";
import { profileKeyOf } from "../src/lib/profiles.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { event, signedIn } from "./events.ts";

// The handlers as Lambda runs them: build.mjs's bundles, the AWS SDK in them, against a stand-in
// for DynamoDB on a loopback port. The source-level tests can't catch a bundle that fails as it runs.

const BACKEND = path.resolve(import.meta.dirname, "..");
const sent: Array<{ target: string; body: Record<string, unknown> }> = [];
/** The terms the stand-in's account accepted. */
let accepted = "2025-01";
/** More of the account's partition than its ACCOUNT item: a subscription, a device. */
let more: Record<string, unknown>[] = [];
const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const DEVICE_KEY = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
const WEBHOOK_SECRET_ARN = "arn:aws:secretsmanager:us-east-1:000000000000:secret:PaymentWebhookSecret";
const WEBHOOK_SECRET = "whsec_bundle_test_0123456789abcdef";
/** What the stand-in answers each call: the account's partition, no PLAN# item yet, the fingerprint secret, the user pool's user, and an empty success for a write. */
const answers: Record<string, unknown> = {
  "DynamoDB_20120810.Query": () => ({ Items: [{ PK: { S: "USER#user-123" }, SK: { S: "ACCOUNT" }, termsVersion: { S: accepted }, version: { N: "1" } }, ...more], Count: 1 + more.length }),
  "DynamoDB_20120810.GetItem": () => ({ Item: { PK: { S: "USER#user-123" }, SK: { S: "ACCOUNT" }, termsVersion: { S: accepted } } }),
  "DynamoDB_20120810.UpdateItem": () => ({ Attributes: { profileSalt: { S: "salt-of-the-stand-in" } } }),
  "secretsmanager.GetSecretValue": (asked: { SecretId?: string }) =>
    asked.SecretId === WEBHOOK_SECRET_ARN ? { ARN: WEBHOOK_SECRET_ARN, Name: "webhook", SecretString: WEBHOOK_SECRET } : { ARN: "arn:aws:secretsmanager:us-east-1:000000000000:secret:fp", Name: "fp", SecretString: "f".repeat(64) },
  "AWSCognitoIdentityProviderService.AdminGetUser": () => ({ Username: "user-123", UserStatus: "CONFIRMED", UserAttributes: [{ Name: "email", Value: "sam@example.com" }, { Name: "email_verified", Value: "true" }] }),
  "AWSCognitoIdentityProviderService.AdminCreateUser": () => ({ User: { Username: "7e57e700-0000-4000-8000-000000000001", UserStatus: "FORCE_CHANGE_PASSWORD", Attributes: [{ Name: "sub", Value: "7e57e700-0000-4000-8000-000000000001" }] } }),
  "SESv2.SendEmail": () => ({ MessageId: "m-1" }),
  "AmazonSSM.GetParameter": (asked: { Name?: string }) => ({ Parameter: { Name: asked.Name, Type: "String", Value: "1.3.0", Version: 1 } }),
};
/** The catalog bucket's current.json, as scripts/catalog.mjs writes it. */
const CATALOG_VERSION = "20261014T110000Z-3fa9c2b41d07";
const CURRENT = JSON.stringify({ manifest: JSON.stringify({ format: 1, version: CATALOG_VERSION, environment: "dev", builtAt: "2026-10-14T11:00:00Z", sha256: `3fa9c2b41d07${"0".repeat(52)}`, size: 812345, sites: 952 }), signature: "MEUCIQDr0dwL4bS3+Q==" });
const server = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk: Buffer) => (body += chunk.toString()));
  req.on("end", () => {
    // S3, path style on a loopback address: the catalog's current.json.
    if (req.method === "GET" && req.url?.startsWith("/prequal-checker-test-catalog/")) {
      sent.push({ target: `s3:GetObject ${req.url.split("?")[0]}`, body: {} });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(CURRENT);
      return;
    }
    // S3, path style: a problem report put in its bucket.
    if (req.method === "PUT" && req.url?.startsWith("/prequal-checker-test-reports/")) {
      sent.push({ target: `s3:PutObject ${req.url.split("?")[0]}`, body: JSON.parse(body) as Record<string, unknown> });
      res.writeHead(200, { etag: '"e"' });
      res.end();
      return;
    }
    // SES's v2 API is REST: its call is its path.
    const target = req.url === "/v2/email/outbound-emails" ? "SESv2.SendEmail" : String(req.headers["x-amz-target"] ?? "");
    const parsed = JSON.parse(body || "{}") as Record<string, unknown>;
    sent.push({ target, body: parsed });
    const type = target.startsWith("DynamoDB") ? "application/x-amz-json-1.0" : target.startsWith("SESv2") ? "application/json" : "application/x-amz-json-1.1";
    res.writeHead(200, { "content-type": type });
    // GetItem of a PLAN# item: there is none yet, so the bundle seeds it.
    const plan = target.endsWith("GetItem") && JSON.stringify(parsed.Key).includes("PLAN#");
    res.end(JSON.stringify(plan ? {} : ((answers[target] as ((asked: Record<string, unknown>) => unknown) | undefined)?.(parsed) ?? {})));
  });
});

/** The bundles' log lines, which Lambda would send to their log groups: kept here rather than printed. */
const logged: unknown[] = [];
const info = console.info;

before(async () => {
  console.info = (line: unknown) => logged.push(line);
  execFileSync(process.execPath, ["build.mjs"], { cwd: BACKEND, stdio: ["ignore", "ignore", "inherit"] });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  Object.assign(process.env, {
    TABLE_NAME: "prequal-checker-test",
    AWS_REGION: "us-east-1",
    AWS_ACCESS_KEY_ID: "test",
    AWS_SECRET_ACCESS_KEY: "test",
    AWS_ENDPOINT_URL_DYNAMODB: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    AWS_ENDPOINT_URL_SECRETS_MANAGER: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    AWS_ENDPOINT_URL_COGNITO_IDENTITY_PROVIDER: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    AWS_ENDPOINT_URL_S3: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    AWS_ENDPOINT_URL_SSM: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    CATALOG_BUCKET: "prequal-checker-test-catalog",
    REPORTS_BUCKET: "prequal-checker-test-reports",
    FINGERPRINT_SECRET_ARN: "arn:aws:secretsmanager:us-east-1:000000000000:secret:fp",
    USER_POOL_ID: "us-east-1_Example1",
    PAYMENT_WEBHOOK_SECRET_ARN: WEBHOOK_SECRET_ARN,
    STRIPE_SECRET_KEY_NAME: "prequal-checker/test/stripe-secret-key",
    DOWNLOADS_URL: "https://d1example.cloudfront.net",
  });
});
after(() => {
  console.info = info;
  server.close();
});

const bundled = async (name: string) => ((await import(pathToFileURL(path.join(BACKEND, "dist", name, "index.mjs")).href)) as { handler: (event: unknown) => Promise<{ statusCode: number; body?: string }> }).handler;

test("the bundled GET /me queries the account's partition in DynamoDB through the SDK it carries", async () => {
  const response = await (await bundled("me"))(signedIn("GET /me", { sub: "user-123", token_use: "access" }));
  assert.equal(response.statusCode, 200, response.body);
  const answer = JSON.parse(response.body ?? "");
  assert.equal(answer.terms.accepted, "2025-01");
  assert.deepEqual(answer.account.access, { allowed: false, reason: "terms_required" });
  assert.deepEqual(sent.map((call) => call.target), ["DynamoDB_20120810.Query"]);
  assert.deepEqual(sent[0]?.body.ExpressionAttributeValues, { ":pk": { S: "USER#user-123" } });
  assert.equal(sent[0]?.body.ConsistentRead, true);
});

test("the bundled GET /me starts a trial: the secret read from Secrets Manager, the trial's transaction, and the plan seeded, through the SDKs it carries", async () => {
  accepted = CURRENT_TERMS;
  sent.length = 0;
  try {
    const machineKey = "q5Yc0b5a4f7e3c1d4e2f9a8b7c6d5e4f3a2bQ5yC0b5";
    const response = await (await bundled("me"))(signedIn("GET /me", { sub: "user-123", token_use: "access" }, { headers: { "x-machine-key": machineKey } }));
    assert.equal(response.statusCode, 200, response.body);
    const answer = JSON.parse(response.body ?? "");
    assert.equal(answer.account.state, "TRIAL");
    assert.deepEqual([answer.account.trial.signupsLeft, answer.entitlements], [30, { maxDevices: 2, maxProfiles: null, swapsPer30Days: 2 }]);
    assert.deepEqual(
      sent.map((call) => call.target),
      // The account's query, the trial's transaction, the plan seeded, the salt, the computer recorded and the referral code made.
      ["DynamoDB_20120810.Query", "secretsmanager.GetSecretValue", "DynamoDB_20120810.TransactWriteItems", "DynamoDB_20120810.GetItem", "DynamoDB_20120810.PutItem", "DynamoDB_20120810.UpdateItem", "DynamoDB_20120810.UpdateItem", "DynamoDB_20120810.TransactWriteItems"],
    );
    assert.equal(answer.profiles.salt, "salt-of-the-stand-in");
    assert.ok(!JSON.stringify(sent).includes(machineKey), "the machine key itself is never written");
  } finally {
    accepted = "2025-01";
  }
});

test("the bundled POST /reports counts the report and indexes it in one transaction, and puts it in its bucket, through the SDKs it carries", async () => {
  sent.length = 0;
  const report = { note: "It froze", app: { version: "1.2.9", platform: "darwin" }, logs: [{ name: "errors.log", text: "line\n", truncated: false }] };
  // An app older than the environment's minimum (the stand-in's 1.3.0) still reports: the route reads none.
  process.env.MIN_APP_VERSION_PARAMETER = "/prequal-checker/test/min-app-version";
  let response;
  try {
    response = await (await bundled("reportsCreate"))(signedIn("POST /reports", { sub: "user-123", token_use: "access" }, { body: JSON.stringify(report), headers: { "x-app-version": "1.2.2", "x-installation-id": INSTALLATION } }));
  } finally {
    delete process.env.MIN_APP_VERSION_PARAMETER;
  }
  assert.equal(response.statusCode, 201, response.body);
  const { reportId } = JSON.parse(response.body ?? "").report;
  assert.deepEqual(sent.map((call) => call.target), ["DynamoDB_20120810.TransactWriteItems", `s3:PutObject /prequal-checker-test-reports/reports/${reportId}.json`]);
  assert.deepEqual([sent[1]?.body.userId, sent[1]?.body.note, sent[1]?.body.logs], ["user-123", "It froze", report.logs]);
});

test("the bundled POST /site-outcomes, the problem reports' function's too, reads the account's terms, counts its day and adds each site's, through the SDK it carries, from any app version", async () => {
  sent.length = 0;
  const outcomes = { app: { version: "1.2.9", platform: "win32" }, outcomes: [{ siteId: "acme-signup", catalog: CATALOG_VERSION, kind: "failed", category: "page-changed", reason: 'Couldn\'t find the "Join" button' }, { siteId: "zen-signup", catalog: CATALOG_VERSION, kind: "made" }] };
  process.env.MIN_APP_VERSION_PARAMETER = "/prequal-checker/test/min-app-version";
  accepted = CURRENT_TERMS;
  let response;
  try {
    response = await (await bundled("reportsCreate"))(signedIn("POST /site-outcomes", { sub: "user-123", token_use: "access" }, { body: JSON.stringify(outcomes), headers: { "x-app-version": "1.2.2", "x-installation-id": INSTALLATION } }));
  } finally {
    delete process.env.MIN_APP_VERSION_PARAMETER;
    accepted = "2025-01";
  }
  assert.equal(response.statusCode, 202, response.body);
  assert.deepEqual(sent.map((call) => call.target), ["DynamoDB_20120810.GetItem", "DynamoDB_20120810.UpdateItem", "DynamoDB_20120810.UpdateItem", "DynamoDB_20120810.UpdateItem"]);
  sent.shift();
  assert.deepEqual(sent[0]?.body.Key, { PK: { S: "SITEOUTCOMELIMIT#user-123" }, SK: { S: `DAY#${new Date().toISOString().slice(0, 10)}` } });
  assert.deepEqual(sent.slice(1).map((call) => (call.body.Key as { SK: { S: string } }).SK.S.replace(/^DAY#[\d-]+#/, "")).sort(), ["SITE#acme-signup", "SITE#zen-signup"]);
});

test("the bundled POST /terms writes its transaction through the SDK it carries", async () => {
  const response = await (await bundled("terms"))(signedIn("POST /terms", { sub: "user-123", token_use: "access" }, { body: JSON.stringify({ version: CURRENT_TERMS }) }));
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(sent.at(-1)?.target, "DynamoDB_20120810.TransactWriteItems");
});

/** A signed-in request from the stand-in's installation, on its Cognito device. */
const fromDevice = (routeKey: string, request: { body?: string } = {}) =>
  signedIn(routeKey, { sub: "user-123", token_use: "access", username: "user-123", device_key: DEVICE_KEY }, { ...request, headers: { "x-installation-id": INSTALLATION } });

test("the bundled POST /devices/register writes the device's transaction through the SDK it carries, and emails nothing", async () => {
  accepted = CURRENT_TERMS;
  more = [{ PK: { S: "USER#user-123" }, SK: { S: "SUBSCRIPTION" }, status: { S: "ACTIVE" }, plan: { S: "pro" } }];
  sent.length = 0;
  try {
    const response = await (await bundled("devicesRegister"))(fromDevice("POST /devices/register", { body: JSON.stringify({ platform: "darwin", appVersion: "1.4.0", label: "Mac" }) }));
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(JSON.parse(response.body ?? "").device.status, "ACTIVE");
    assert.deepEqual(sent.map((call) => call.target), ["DynamoDB_20120810.Query", "DynamoDB_20120810.GetItem", "DynamoDB_20120810.PutItem", "DynamoDB_20120810.TransactWriteItems"]);
  } finally {
    accepted = "2025-01";
    more = [];
  }
});

test("the bundled DELETE /devices/{id} removes the device in a transaction and has Cognito forget it", async () => {
  accepted = CURRENT_TERMS;
  const other = "1c6b5f8e-4d2e-4f3a-8b9c-8d7e6f5a4b3c";
  more = [
    { PK: { S: "USER#user-123" }, SK: { S: "SUBSCRIPTION" }, status: { S: "ACTIVE" }, plan: { S: "pro" } },
    { PK: { S: "USER#user-123" }, SK: { S: `DEVICE#${other}` }, status: { S: "ACTIVE" }, cognitoDeviceKey: { S: "us-east-1_bbbbbbbb-0000-4000-8000-000000000002" } },
  ];
  sent.length = 0;
  try {
    const response = await (await bundled("devicesRemove"))({ ...fromDevice("DELETE /devices/{installationId}"), pathParameters: { installationId: other } });
    assert.equal(response.statusCode, 200, response.body);
    assert.deepEqual(sent.map((call) => call.target), ["DynamoDB_20120810.Query", "DynamoDB_20120810.GetItem", "DynamoDB_20120810.PutItem", "DynamoDB_20120810.TransactWriteItems", "AWSCognitoIdentityProviderService.AdminForgetDevice"]);
    assert.deepEqual(sent[4]?.body, { UserPoolId: "us-east-1_Example1", Username: "user-123", DeviceKey: "us-east-1_bbbbbbbb-0000-4000-8000-000000000002" });
  } finally {
    accepted = "2025-01";
    more = [];
  }
});

test("the bundled GET /devices and POST /profiles/claim answer through the SDKs they carry", async () => {
  accepted = CURRENT_TERMS;
  more = [
    { PK: { S: "USER#user-123" }, SK: { S: "SUBSCRIPTION" }, status: { S: "ACTIVE" }, plan: { S: "run" } },
    { PK: { S: "USER#user-123" }, SK: { S: `DEVICE#${INSTALLATION}` }, status: { S: "ACTIVE" }, cognitoDeviceKey: { S: DEVICE_KEY } },
    // The session, which a claim needs, held by this installation.
    { PK: { S: "USER#user-123" }, SK: { S: "LEASE" }, installationId: { S: INSTALLATION }, sessionId: { S: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a" }, leaseUntil: { S: "2100-01-01T00:00:00Z" } },
  ];
  sent.length = 0;
  try {
    const listed = await (await bundled("devicesList"))(fromDevice("GET /devices"));
    assert.equal(listed.statusCode, 200, listed.body);
    assert.deepEqual(JSON.parse(listed.body ?? "").devices.map((device: { current: boolean }) => device.current), [true]);
    const claimed = await (await bundled("profilesClaim"))(fromDevice("POST /profiles/claim", { body: JSON.stringify({ fingerprint: "S".repeat(43), profile: "p".repeat(22) }) }));
    assert.equal(claimed.statusCode, 200, claimed.body);
    assert.equal(sent.at(-1)?.target, "DynamoDB_20120810.TransactWriteItems");
    assert.ok(!JSON.stringify(sent).includes("S".repeat(43)), "the fingerprint itself is never written");
    // The same function gives a removed profile's drafts back (none here): its own route, its own answer.
    const released = await (await bundled("profilesClaim"))(fromDevice("POST /profiles/release", { body: JSON.stringify({ profile: "p".repeat(22) }) }));
    assert.deepEqual([released.statusCode, JSON.parse(released.body ?? "")], [200, { released: 0, profiles: { used: 0 } }]);
  } finally {
    accepted = "2025-01";
    more = [];
  }
});

test("the bundled POST /trial/signups takes a trial's sign-up in one transaction, through the SDK it carries", async () => {
  accepted = CURRENT_TERMS;
  more = [
    { PK: { S: "USER#user-123" }, SK: { S: "TRIAL" }, plan: { S: "pro" }, startedAt: { S: "2026-10-14T00:00:00Z" }, signups: { N: "30" }, signupsUsed: { N: "2" } },
    { PK: { S: "USER#user-123" }, SK: { S: `DEVICE#${INSTALLATION}` }, status: { S: "ACTIVE" }, cognitoDeviceKey: { S: DEVICE_KEY } },
    { PK: { S: "USER#user-123" }, SK: { S: "LEASE" }, installationId: { S: INSTALLATION }, sessionId: { S: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a" }, leaseUntil: { S: "2100-01-01T00:00:00Z" } },
    // The person the profile is, claimed: keyed with the stand-in's fingerprint secret.
    { PK: { S: "USER#user-123" }, SK: { S: `PROFILE#${profileKeyOf("S".repeat(43), "f".repeat(64))}` }, claimedAt: { S: "2026-10-14T00:00:00Z" }, person: { S: "h".repeat(22) } },
  ];
  sent.length = 0;
  try {
    const response = await (await bundled("trialSignups"))(fromDevice("POST /trial/signups", { body: JSON.stringify({ profile: "p".repeat(22), site: "s".repeat(22), fingerprint: "S".repeat(43) }) }));
    assert.equal(response.statusCode, 200, response.body);
    assert.deepEqual(JSON.parse(response.body ?? ""), { signup: { taken: true, reason: "new_site" }, trial: { signups: 30, signupsUsed: 3, signupsLeft: 27 } });
    assert.deepEqual(sent.map((call) => call.target), ["DynamoDB_20120810.Query", "secretsmanager.GetSecretValue", "DynamoDB_20120810.TransactWriteItems"]);
  } finally {
    accepted = "2025-01";
    more = [];
  }
});

test("the bundled GET /sites reads the catalog's current.json from S3 and signs a link to its script, through the SDK it carries", async () => {
  accepted = CURRENT_TERMS;
  sent.length = 0;
  try {
    // Not an active device of the account: answered as the account checks answer it, before S3 is asked.
    more = [{ PK: { S: "USER#user-123" }, SK: { S: "SUBSCRIPTION" }, status: { S: "ACTIVE" }, plan: { S: "pro" } }];
    const refused = await (await bundled("sites"))(fromDevice("GET /sites"));
    assert.equal(refused.statusCode, 403, refused.body);
    assert.deepEqual(sent.map((call) => call.target), ["DynamoDB_20120810.Query"]);
    more.push({ PK: { S: "USER#user-123" }, SK: { S: `DEVICE#${INSTALLATION}` }, status: { S: "ACTIVE" }, cognitoDeviceKey: { S: DEVICE_KEY } });
    // The session, which GET /sites needs, held by this installation.
    more.push({ PK: { S: "USER#user-123" }, SK: { S: "LEASE" }, installationId: { S: INSTALLATION }, sessionId: { S: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a" }, leaseUntil: { S: "2100-01-01T00:00:00Z" } });
    sent.length = 0;
    const response = await (await bundled("sites"))(fromDevice("GET /sites"));
    assert.equal(response.statusCode, 200, response.body);
    const { catalog } = JSON.parse(response.body ?? "");
    assert.equal(catalog.version, CATALOG_VERSION);
    const link = new URL(catalog.url);
    assert.equal(link.pathname, `/prequal-checker-test-catalog/catalog/${CATALOG_VERSION}/sites.js`);
    assert.equal(link.searchParams.get("X-Amz-Expires"), "300");
    assert.ok(link.searchParams.get("X-Amz-Signature"));
    assert.deepEqual(sent.map((call) => call.target), ["DynamoDB_20120810.Query", "s3:GetObject /prequal-checker-test-catalog/catalog/current.json"]);
  } finally {
    accepted = "2025-01";
    more = [];
  }
});

test("the bundled POST /webhooks/stripe checks Stripe's signature with the SDK it carries, reading only the webhook's secret first", async () => {
  const webhook = await bundled("stripeWebhook");
  const payload = JSON.stringify({ id: "evt_1", object: "event", created: Math.floor(Date.now() / 1000), type: "customer.created", data: { object: { id: "cus_1" } } });
  const delivery = (body: string, signature: string, base64 = false) => ({ ...event("POST /webhooks/stripe"), body: base64 ? Buffer.from(body).toString("base64") : body, isBase64Encoded: base64, headers: { "stripe-signature": signature } });
  sent.length = 0;
  const forged = await webhook(delivery(payload, Stripe.webhooks.generateTestHeaderString({ payload, secret: "whsec_someone_elses" })));
  assert.deepEqual([forged.statusCode, JSON.parse(forged.body ?? "")], [400, { error: "signature_invalid" }]);
  assert.deepEqual(sent.map((call) => [call.target, call.body.SecretId]), [["secretsmanager.GetSecretValue", WEBHOOK_SECRET_ARN]], "nothing else is read for a request that isn't Stripe's");
  // Signed, of a kind it doesn't act on: answered, nothing asked of the table or of Stripe.
  sent.length = 0;
  const ignored = await webhook(delivery(payload, Stripe.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET }), true));
  assert.deepEqual([ignored.statusCode, JSON.parse(ignored.body ?? "")], [200, { received: true }]);
  assert.deepEqual(sent, [], "the secret kept from the first request");
});

test("the bundled billing routes run the account's checks before asking Stripe anything", async () => {
  sent.length = 0;
  const checkout = await (await bundled("billingCheckout"))(fromDevice("POST /billing/checkout", { body: JSON.stringify({ plan: "pro" }) }));
  assert.deepEqual([checkout.statusCode, JSON.parse(checkout.body ?? "").error], [403, "terms_required"]);
  const portal = await (await bundled("billingPortal"))(fromDevice("POST /billing/portal", { body: "{}" }));
  assert.deepEqual([portal.statusCode, JSON.parse(portal.body ?? "").error], [409, "no_billing_account"]);
  assert.deepEqual(sent.map((call) => call.target), ["DynamoDB_20120810.Query", "DynamoDB_20120810.Query"]);
});

test("the bundled POST /sessions/lease takes the session with one conditional put, and takes it over with another; DELETE gives it up", async () => {
  accepted = CURRENT_TERMS;
  const device = { PK: { S: "USER#user-123" }, SK: { S: `DEVICE#${INSTALLATION}` }, status: { S: "ACTIVE" }, platform: { S: "darwin" }, cognitoDeviceKey: { S: DEVICE_KEY } };
  more = [{ PK: { S: "USER#user-123" }, SK: { S: "SUBSCRIPTION" }, status: { S: "ACTIVE" }, plan: { S: "pro" } }, device];
  sent.length = 0;
  try {
    const taken = await (await bundled("sessionsLease"))(fromDevice("POST /sessions/lease", { body: "{}" }));
    assert.equal(taken.statusCode, 200, taken.body);
    assert.deepEqual(sent.map((call) => call.target), ["DynamoDB_20120810.Query", "DynamoDB_20120810.PutItem"]);
    assert.match(String(sent[1]?.body.ConditionExpression), /installationId = :installation OR leaseUntil <= :now/);
    // Held by another computer: taken over with one conditional put on the holding read.
    more = [...more, { PK: { S: "USER#user-123" }, SK: { S: "LEASE" }, installationId: { S: "1c6b5f8e-4d2e-4f3a-8b9c-8d7e6f5a4b3c" }, sessionId: { S: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a" }, acquiredAt: { S: "2026-10-14T00:00:00Z" }, renewedAt: { S: "2026-10-14T00:00:00Z" }, leaseUntil: { S: "2100-01-01T00:00:00Z" } }];
    sent.length = 0;
    const moved = await (await bundled("sessionsLease"))(fromDevice("POST /sessions/lease", { body: JSON.stringify({ takeOver: true }) }));
    assert.equal(moved.statusCode, 200, moved.body);
    assert.deepEqual(sent.map((call) => call.target), ["DynamoDB_20120810.Query", "DynamoDB_20120810.PutItem"]);
    assert.match(String(sent[1]?.body.ConditionExpression), /sessionId = :from/);
    // Given up by this installation, which holds the session again.
    more = [more[0]!, device, { ...(more[2] as Record<string, unknown>), installationId: { S: INSTALLATION } }];
    sent.length = 0;
    const released = await (await bundled("sessionsRelease"))(fromDevice("DELETE /sessions/lease"));
    assert.equal(released.statusCode, 204, released.body);
    assert.deepEqual(sent.map((call) => call.target), ["DynamoDB_20120810.Query", "DynamoDB_20120810.DeleteItem"]);
  } finally {
    accepted = "2025-01";
    more = [];
  }
});

test("the bundled pre sign-up trigger refuses an address of the wrong shape with its code, and leaves an administrator's account as it is", async () => {
  const trigger = (await import(pathToFileURL(path.join(BACKEND, "dist", "preSignUp", "index.mjs")).href)) as { handler: (event: unknown) => Promise<{ response: Record<string, unknown> }> };
  const event = (triggerSource: string, email: string) => ({ triggerSource, request: { userAttributes: { email } }, response: { autoConfirmUser: false, autoVerifyEmail: false, autoVerifyPhone: false } });
  await assert.rejects(trigger.handler(event("PreSignUp_SignUp", "sam@@example")), /^Error: \[email_syntax\]/);
  const admin = await trigger.handler(event("PreSignUp_AdminCreateUser", "tess@example.com"));
  assert.deepEqual(admin.response, { autoConfirmUser: false, autoVerifyEmail: false, autoVerifyPhone: false });
});

test("the bundled GET /health answers, and each bundle logs its requests", async () => {
  assert.equal((await (await bundled("health"))({ requestContext: { requestId: "r", routeKey: "GET /health" } })).statusCode, 200);
  assert.deepEqual(
    logged.flatMap((line) => (line as { route?: string }).route ?? []),
    ["GET /me", "GET /me", "POST /reports", "POST /site-outcomes", "POST /terms", "POST /devices/register", "DELETE /devices/{installationId}", "GET /devices", "POST /profiles/claim", "POST /profiles/release", "POST /trial/signups", "GET /sites", "GET /sites", "POST /webhooks/stripe", "POST /webhooks/stripe", "POST /billing/checkout", "POST /billing/portal", "POST /sessions/lease", "POST /sessions/lease", "DELETE /sessions/lease", "GET /health"],
  );
});

test("with a minimum app version, every bundled route the app calls refuses an older app 426 update_required before its own checks; GET /health says it, and Stripe's webhook is never refused", async () => {
  process.env.MIN_APP_VERSION_PARAMETER = "/prequal-checker/test/min-app-version";
  sent.length = 0;
  try {
    const routes = { me: "GET /me", terms: "POST /terms", devicesRegister: "POST /devices/register", devicesList: "GET /devices", devicesRemove: "DELETE /devices/{installationId}", sessionsLease: "POST /sessions/lease", sessionsRelease: "DELETE /sessions/lease", sites: "GET /sites", profilesClaim: "POST /profiles/claim", trialSignups: "POST /trial/signups", adminTestersCreate: "POST /admin/testers", adminTestersList: "GET /admin/testers", adminTestersCancel: "DELETE /admin/testers/{userId}", billingCheckout: "POST /billing/checkout", billingPortal: "POST /billing/portal", runsStart: "POST /runs", runsBegin: "POST /runs/{runId}/begin", runsRefund: "POST /runs/{runId}/refund" };
    // The functions that serve a second route: the same refusal on it.
    const second = [["profilesClaim", "POST /profiles/release"], ["adminTestersCancel", "POST /admin/accounts/{userId}/limits"]];
    for (const [name, routeKey] of [...Object.entries(routes), ...second] as [string, string][]) {
      for (const version of [undefined, "1.2.2", "not-a-version"]) {
        const request = signedIn(routeKey, { sub: "user-123", token_use: "access" }, { headers: version ? { "x-app-version": version } : {} });
        const response = await (await bundled(name))(request);
        assert.equal(response.statusCode, 426, `${routeKey} from ${version ?? "no version"}: ${response.body}`);
        assert.deepEqual({ ...JSON.parse(response.body ?? ""), message: undefined }, { error: "update_required", minimumVersion: "1.3.0", message: undefined });
      }
    }
    // Refused before anything of the account's was read: only the parameter was.
    assert.deepEqual([...new Set(sent.map((call) => call.target))], ["AmazonSSM.GetParameter"]);
    assert.deepEqual(sent[0]?.body, { Name: "/prequal-checker/test/min-app-version" });
    const current = await (await bundled("me"))(signedIn("GET /me", { sub: "user-123", token_use: "access" }, { headers: { "x-app-version": "1.3.0" } }));
    assert.equal(current.statusCode, 200, current.body);
    const health = await (await bundled("health"))(event("GET /health"));
    assert.equal(health.statusCode, 200);
    assert.equal(JSON.parse(health.body ?? "").minimumAppVersion, "1.3.0");
    const webhook = await (await bundled("stripeWebhook"))({ ...event("POST /webhooks/stripe"), body: "{}" });
    assert.equal(webhook.statusCode, 400, webhook.body);
  } finally {
    delete process.env.MIN_APP_VERSION_PARAMETER;
  }
});
