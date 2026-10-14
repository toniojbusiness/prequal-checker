import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import { withEnvironment as withOutputs } from "../scripts/appConfig.ts";

/** A P-256 public key, as KMS's GetPublicKey gives the catalog key's: base64 DER. */
const KEY = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).publicKey.export({ format: "der", type: "spki" }).toString("base64");
const KEY_ARN = "arn:aws:kms:us-east-1:123456789012:key/0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const keys: string[] = [];
/** withEnvironment, with the catalog key's public key read from KMS by a stand-in. */
const withEnvironment = (current: Record<string, unknown>, env: string, outputs: Parameters<typeof withOutputs>[2], key = KEY) => withOutputs(current, env, outputs, (arn) => (keys.push(arn), key));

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
    CatalogBucketName: `prequal-checker-${env}-catalogbucket-abc`,
    CatalogKeyArn: KEY_ARN,
    ...change,
  },
});

test("a deploy's outputs become its environment's entry in config/backend.json, the others kept", () => {
  const current = { $comment: "c", dev: null, staging: { apiUrl: "https://staging.example.com" }, prod: null };
  assert.deepEqual(withEnvironment(current, "dev", outputs("dev")), {
    $comment: "c",
    dev: {
      apiUrl: "https://abc123.execute-api.us-east-1.amazonaws.com",
      region: "us-east-1",
      userPoolId: "us-east-1_AbC123",
      userPoolClientId: "1example23456789abcdefghij",
      downloadsUrl: "https://d111111abcdef8.cloudfront.net",
      catalogPublicKey: KEY,
    },
    staging: { apiUrl: "https://staging.example.com" },
    prod: null,
  });
  assert.equal(keys.at(-1), KEY_ARN, "the public key of the stack's own catalog key");
});

test("only the app's public identifiers are written: not the table, the secret, the buckets or the key's id", () => {
  const entry = withEnvironment({}, "prod", outputs("prod")).prod as Record<string, string>;
  assert.deepEqual(Object.keys(entry).sort(), ["apiUrl", "catalogPublicKey", "downloadsUrl", "region", "userPoolClientId", "userPoolId"]);
});

test("the catalog key must be an ECDSA P-256 public key", () => {
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey.export({ format: "der", type: "spki" }).toString("base64");
  for (const key of ["", "not a key", rsa, generateKeyPairSync("ec", { namedCurve: "secp384r1" }).publicKey.export({ format: "der", type: "spki" }).toString("base64")]) {
    assert.throws(() => withEnvironment({}, "dev", outputs("dev"), key), /isn't an ECDSA P-256 key/);
  }
  assert.throws(() => withEnvironment({}, "dev", outputs("dev", { CatalogKeyArn: "" })), /no CatalogKeyArn/);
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
