import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { signedIn } from "./events.ts";

// The handlers as Lambda runs them: build.mjs's bundles, the AWS SDK in them, against a stand-in
// for DynamoDB on a loopback port. The source-level tests can't catch a bundle that fails as it runs.

const BACKEND = path.resolve(import.meta.dirname, "..");
const sent: Array<{ target: string; body: Record<string, unknown> }> = [];
/** The terms the stand-in's account accepted. */
let accepted = "2025-01";
/** What the stand-in answers each call: the account's partition, no PLAN# item yet, the fingerprint secret, and an empty success for a write. */
const answers: Record<string, unknown> = {
  "DynamoDB_20120810.Query": () => ({ Items: [{ PK: { S: "USER#user-123" }, SK: { S: "ACCOUNT" }, termsVersion: { S: accepted } }], Count: 1 }),
  "DynamoDB_20120810.GetItem": () => ({ Item: { PK: { S: "USER#user-123" }, SK: { S: "ACCOUNT" }, termsVersion: { S: accepted } } }),
  "secretsmanager.GetSecretValue": () => ({ ARN: "arn:aws:secretsmanager:us-east-1:000000000000:secret:fp", Name: "fp", SecretString: "f".repeat(64) }),
};
const server = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk: Buffer) => (body += chunk.toString()));
  req.on("end", () => {
    const target = String(req.headers["x-amz-target"] ?? "");
    const parsed = JSON.parse(body || "{}") as Record<string, unknown>;
    sent.push({ target, body: parsed });
    res.writeHead(200, { "content-type": target.startsWith("secretsmanager.") ? "application/x-amz-json-1.1" : "application/x-amz-json-1.0" });
    // GetItem of a PLAN# item: there is none yet, so the bundle seeds it.
    const plan = target.endsWith("GetItem") && JSON.stringify(parsed.Key).includes("PLAN#");
    res.end(JSON.stringify(plan ? {} : ((answers[target] as (() => unknown) | undefined)?.() ?? {})));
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
    FINGERPRINT_SECRET_ARN: "arn:aws:secretsmanager:us-east-1:000000000000:secret:fp",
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

test("the bundled GET /me starts a trial: the plan seeded, the secret read from Secrets Manager, and the trial's transaction, through the SDKs it carries", async () => {
  accepted = "2026-10";
  sent.length = 0;
  try {
    const machineKey = "q5Yc0b5a4f7e3c1d4e2f9a8b7c6d5e4f3a2bQ5yC0b5";
    const response = await (await bundled("me"))(signedIn("GET /me", { sub: "user-123", token_use: "access" }, { headers: { "x-machine-key": machineKey } }));
    assert.equal(response.statusCode, 200, response.body);
    const answer = JSON.parse(response.body ?? "");
    assert.equal(answer.account.state, "TRIAL");
    assert.deepEqual(answer.entitlements, { maxDevices: 2, maxProfiles: 2, swapsPer30Days: 2, trialHours: 24 });
    assert.deepEqual(
      sent.map((call) => call.target),
      ["DynamoDB_20120810.Query", "DynamoDB_20120810.GetItem", "DynamoDB_20120810.PutItem", "secretsmanager.GetSecretValue", "DynamoDB_20120810.TransactWriteItems"],
    );
    assert.ok(!JSON.stringify(sent).includes(machineKey), "the machine key itself is never written");
  } finally {
    accepted = "2025-01";
  }
});

test("the bundled POST /terms writes its transaction through the SDK it carries", async () => {
  const response = await (await bundled("terms"))(signedIn("POST /terms", { sub: "user-123", token_use: "access" }, { body: JSON.stringify({ version: "2026-10" }) }));
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(sent.at(-1)?.target, "DynamoDB_20120810.TransactWriteItems");
});

test("the bundled GET /health answers, and each bundle logs its requests", async () => {
  assert.equal((await (await bundled("health"))({ requestContext: { requestId: "r", routeKey: "GET /health" } })).statusCode, 200);
  assert.deepEqual(
    logged.flatMap((line) => (line as { route?: string }).route ?? []),
    ["GET /me", "GET /me", "POST /terms", "GET /health"],
  );
});
