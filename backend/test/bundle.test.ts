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
const server = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk: Buffer) => (body += chunk.toString()));
  req.on("end", () => {
    const target = String(req.headers["x-amz-target"] ?? "");
    sent.push({ target, body: JSON.parse(body || "{}") as Record<string, unknown> });
    res.writeHead(200, { "content-type": "application/x-amz-json-1.0" });
    res.end(target.endsWith("GetItem") ? JSON.stringify({ Item: { PK: { S: "USER#user-123" }, SK: { S: "ACCOUNT" }, termsVersion: { S: "2025-01" } } }) : "{}");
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
  });
});
after(() => {
  console.info = info;
  server.close();
});

const bundled = async (name: string) => ((await import(pathToFileURL(path.join(BACKEND, "dist", name, "index.mjs")).href)) as { handler: (event: unknown) => Promise<{ statusCode: number; body?: string }> }).handler;

test("the bundled GET /me reads the account from DynamoDB through the SDK it carries", async () => {
  const response = await (await bundled("me"))(signedIn("GET /me", { sub: "user-123", token_use: "access" }));
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(JSON.parse(response.body ?? "").terms.accepted, "2025-01");
  assert.equal(sent.at(-1)?.target, "DynamoDB_20120810.GetItem");
  assert.deepEqual(sent.at(-1)?.body.Key, { PK: { S: "USER#user-123" }, SK: { S: "ACCOUNT" } });
});

test("the bundled POST /terms writes its transaction through the SDK it carries", async () => {
  const response = await (await bundled("terms"))(signedIn("POST /terms", { sub: "user-123", token_use: "access" }, { body: JSON.stringify({ version: "2026-10" }) }));
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(sent.at(-1)?.target, "DynamoDB_20120810.TransactWriteItems");
});

test("the bundled GET /health answers, and each bundle logs its requests", async () => {
  assert.equal((await (await bundled("health"))({ requestContext: { requestId: "r", routeKey: "GET /health" } })).statusCode, 200);
  assert.deepEqual(
    logged.map((line) => (line as { route?: string }).route),
    ["GET /me", "POST /terms", "GET /health"],
  );
});
