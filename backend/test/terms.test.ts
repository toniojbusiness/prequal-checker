import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import type { DeleteCommand, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import assert from "node:assert/strict";
import { test } from "node:test";
import terms from "../../config/terms.json" with { type: "json" };
import { meHandler } from "../src/handlers/me.ts";
import { termsHandler } from "../src/handlers/terms.ts";
import { tableAccounts } from "../src/lib/accounts.ts";
import { networkOf } from "../src/lib/caller.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { signedIn } from "./events.ts";

const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const claims = { sub: "user-123", token_use: "access" };
const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const at = (iso: string) => () => new Date(iso);

test("the current terms are config/terms.json's version", () => {
  assert.equal(CURRENT_TERMS, terms.version);
  assert.match(CURRENT_TERMS, /^\d{4}-\d{2}$/);
});

test("POST /terms records the current version with the server's time, the installation and the network, making the account", async () => {
  const { accounts, item } = memoryAccounts();
  const handler = termsHandler(() => accounts, at("2026-10-14T01:30:00.250Z"));
  const response = await handler(signedIn("POST /terms", claims, { body: JSON.stringify({ version: CURRENT_TERMS }), headers: { "x-installation-id": INSTALLATION }, sourceIp: "203.0.113.77" }));
  assert.equal(response.statusCode, 200);
  assert.deepEqual(body(response), { terms: { current: CURRENT_TERMS, accepted: CURRENT_TERMS, acceptedAt: "2026-10-14T01:30:00Z" } });
  assert.deepEqual(item("USER#user-123", `TERMS#${CURRENT_TERMS}`), { acceptedAt: "2026-10-14T01:30:00Z", installationId: INSTALLATION, network: networkOf("203.0.113.77") });
  assert.deepEqual(item("USER#user-123", "ACCOUNT"), { createdAt: "2026-10-14T01:30:00Z", termsVersion: CURRENT_TERMS, termsAcceptedAt: "2026-10-14T01:30:00Z", version: 1 });
  const me = await meHandler(() => accounts)(signedIn("GET /me", claims));
  assert.deepEqual(body(me).terms, { current: CURRENT_TERMS, accepted: CURRENT_TERMS });
});

test("POST /terms again answers as the first time, and keeps the first acceptance", async () => {
  const { accounts, item } = memoryAccounts();
  const request = signedIn("POST /terms", claims, { body: JSON.stringify({ version: CURRENT_TERMS }) });
  await termsHandler(() => accounts, at("2026-10-14T01:30:00Z"))(request);
  const again = await termsHandler(() => accounts, at("2026-10-15T09:00:00Z"))(request);
  assert.equal(again.statusCode, 200);
  assert.equal(body(again).terms.acceptedAt, "2026-10-14T01:30:00Z");
  assert.equal(item("USER#user-123", "ACCOUNT")?.termsAcceptedAt, "2026-10-14T01:30:00Z");
});

test("POST /terms takes only the current version, and says which it is", async () => {
  const { accounts, item } = memoryAccounts();
  const response = await termsHandler(() => accounts)(signedIn("POST /terms", claims, { body: JSON.stringify({ version: "2020-01" }) }));
  assert.equal(response.statusCode, 400);
  assert.deepEqual(body(response), { error: "terms_version_unknown", current: CURRENT_TERMS });
  assert.equal(item("USER#user-123", "ACCOUNT"), undefined);
});

test("POST /terms without a version is a bad request", async () => {
  const { accounts } = memoryAccounts();
  for (const sent of [undefined, "", "not json", "[]", "{}", JSON.stringify({ version: 202610 })]) {
    const response = await termsHandler(() => accounts)(signedIn("POST /terms", claims, sent === undefined ? {} : { body: sent }));
    assert.equal(response.statusCode, 400, String(sent));
    assert.equal(body(response).error, "bad_request");
  }
  const encoded = await termsHandler(() => accounts)(signedIn("POST /terms", claims, { body: Buffer.from(JSON.stringify({ version: CURRENT_TERMS })).toString("base64"), isBase64Encoded: true }));
  assert.equal(encoded.statusCode, 200);
});

test("POST /terms takes an access token only, as every route does", async () => {
  const { accounts } = memoryAccounts();
  const response = await termsHandler(() => accounts)(signedIn("POST /terms", { sub: "user-123", token_use: "id" }, { body: JSON.stringify({ version: CURRENT_TERMS }) }));
  assert.equal(response.statusCode, 401);
  assert.deepEqual(body(response), { error: "access_token_required" });
});

test("an installation id that isn't one the app makes isn't kept", async () => {
  const { accounts, item } = memoryAccounts();
  await termsHandler(() => accounts)(signedIn("POST /terms", claims, { body: JSON.stringify({ version: CURRENT_TERMS }), headers: { "x-installation-id": "<script>" } }));
  assert.equal(item("USER#user-123", `TERMS#${CURRENT_TERMS}`)?.installationId, undefined);
});

test("in the table, an acceptance is one transaction: the record and the account, each written only if this version isn't accepted yet", async () => {
  const sent: Array<DeleteCommand | GetCommand | PutCommand | QueryCommand | TransactWriteCommand | UpdateCommand> = [];
  const accounts = tableAccounts("prequal-checker-test", {
    async send(command) {
      sent.push(command);
      return {};
    },
  });
  assert.equal(await accounts.acceptTerms("user-123", { version: "2026-10", at: "2026-10-14T01:30:00Z", installationId: INSTALLATION, network: "n" }), "2026-10-14T01:30:00Z");
  const [write] = sent as [TransactWriteCommand];
  const [put, update] = write.input.TransactItems ?? [];
  assert.deepEqual(put?.Put, { TableName: "prequal-checker-test", Item: { PK: "USER#user-123", SK: "TERMS#2026-10", acceptedAt: "2026-10-14T01:30:00Z", installationId: INSTALLATION, network: "n" }, ConditionExpression: "attribute_not_exists(PK)" });
  assert.deepEqual(update?.Update?.Key, { PK: "USER#user-123", SK: "ACCOUNT" });
  assert.equal(update?.Update?.ConditionExpression, "attribute_not_exists(termsVersion) OR termsVersion <> :version");
  assert.match(update?.Update?.UpdateExpression ?? "", /createdAt = if_not_exists\(createdAt, :at\)/);
  assert.deepEqual(update?.Update?.ExpressionAttributeValues, { ":version": "2026-10", ":at": "2026-10-14T01:30:00Z", ":one": 1 });
});

test("in the table, a version accepted before is read back rather than written again", async () => {
  const sent: Array<DeleteCommand | GetCommand | PutCommand | QueryCommand | TransactWriteCommand | UpdateCommand> = [];
  const accounts = tableAccounts("prequal-checker-test", {
    async send(command) {
      sent.push(command);
      if ("TransactItems" in command.input) throw new TransactionCanceledException({ message: "cancelled", $metadata: {}, CancellationReasons: [{ Code: "ConditionalCheckFailed" }, { Code: "ConditionalCheckFailed" }] });
      return { Item: { termsVersion: "2026-10", termsAcceptedAt: "2026-10-01T00:00:00Z" } };
    },
  });
  assert.equal(await accounts.acceptTerms("user-123", { version: "2026-10", at: "2026-10-14T01:30:00Z", installationId: null, network: null }), "2026-10-01T00:00:00Z");
  assert.deepEqual((sent[1] as GetCommand).input, { TableName: "prequal-checker-test", Key: { PK: "USER#user-123", SK: "ACCOUNT" }, ConsistentRead: true });
});

test("in the table, a write that fails for another reason fails the request", async () => {
  const accounts = tableAccounts("prequal-checker-test", {
    async send() {
      throw new TransactionCanceledException({ message: "cancelled", $metadata: {}, CancellationReasons: [{ Code: "None" }, { Code: "TransactionConflict" }] });
    },
  });
  await assert.rejects(accounts.acceptTerms("user-123", { version: "2026-10", at: "2026-10-14T01:30:00Z", installationId: null, network: null }), TransactionCanceledException);
});
