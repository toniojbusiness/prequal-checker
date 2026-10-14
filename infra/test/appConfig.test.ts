import assert from "node:assert/strict";
import { test } from "node:test";
import { withEnvironment } from "../scripts/appConfig.ts";

const outputs = (env: string, change: Record<string, string> = {}) => ({
  [`PrequalChecker-${env}`]: {
    Environment: env,
    Region: "us-east-1",
    ApiUrl: "https://abc123.execute-api.us-east-1.amazonaws.com/",
    UserPoolId: "us-east-1_AbC123",
    UserPoolClientId: "1example23456789abcdefghij",
    TableName: `prequal-checker-${env}`,
    PaymentWebhookSecretArn: "arn:aws:secretsmanager:us-east-1:123456789012:secret:x",
    DownloadsUrl: "https://d111111abcdef8.cloudfront.net",
    DownloadsBucketName: `prequal-checker-${env}-downloadsbucket-abc`,
    ...change,
  },
});

test("a deploy's outputs become its environment's entry in config/backend.json, the others kept", () => {
  const current = { $comment: "c", dev: null, staging: { apiUrl: "https://staging.example.com" }, prod: null };
  assert.deepEqual(withEnvironment(current, "dev", outputs("dev")), {
    $comment: "c",
    dev: { apiUrl: "https://abc123.execute-api.us-east-1.amazonaws.com", region: "us-east-1", userPoolId: "us-east-1_AbC123", userPoolClientId: "1example23456789abcdefghij", downloadsUrl: "https://d111111abcdef8.cloudfront.net" },
    staging: { apiUrl: "https://staging.example.com" },
    prod: null,
  });
});

test("only the app's public identifiers are written: not the table, the secret or the bucket", () => {
  const entry = withEnvironment({}, "prod", outputs("prod")).prod as Record<string, string>;
  assert.deepEqual(Object.keys(entry).sort(), ["apiUrl", "downloadsUrl", "region", "userPoolClientId", "userPoolId"]);
});

test("outputs of another stack, or missing one, are refused", () => {
  assert.throws(() => withEnvironment({}, "prod", outputs("dev")), /no PrequalChecker-prod stack/);
  assert.throws(() => withEnvironment({}, "prod", { "PrequalChecker-prod": outputs("dev")["PrequalChecker-dev"] }), /says it is dev/);
  assert.throws(() => withEnvironment({}, "dev", outputs("dev", { UserPoolClientId: "" })), /no UserPoolClientId/);
  assert.throws(() => withEnvironment({}, "dev", outputs("dev", { ApiUrl: "http://abc.example.com" })), /ApiUrl isn't https/);
  assert.throws(() => withEnvironment({}, "dev", outputs("dev", { DownloadsUrl: "http://d1.cloudfront.net" })), /DownloadsUrl isn't https/);
  assert.throws(() => withEnvironment({}, "dev", outputs("dev", { DownloadsUrl: "" })), /no DownloadsUrl/);
  assert.throws(() => withEnvironment({}, "production", outputs("production")), /one of dev, staging, prod/);
});
