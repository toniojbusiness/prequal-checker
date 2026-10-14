import assert from "node:assert/strict";
import { test } from "node:test";
import { meHandler } from "../src/handlers/me.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { signedIn } from "./events.ts";

const body = (response: { body?: string }) => JSON.parse(response.body ?? "");

test("GET /me says who the caller of an access token is, and that a new account has accepted no terms yet", async () => {
  const { accounts } = memoryAccounts();
  const response = await meHandler(() => accounts)(signedIn("GET /me", { sub: "user-123", token_use: "access", client_id: "client" }));
  assert.equal(response.statusCode, 200);
  assert.deepEqual(body(response), { userId: "user-123", terms: { current: CURRENT_TERMS, accepted: null } });
});

test("GET /me says which terms the account accepted", async () => {
  const { accounts } = memoryAccounts();
  await accounts.acceptTerms("user-123", { version: "2025-01", at: "2025-01-02T00:00:00Z", installationId: null, network: null });
  const handler = meHandler(() => accounts);
  const claims = { sub: "user-123", token_use: "access" };
  assert.deepEqual(body(await handler(signedIn("GET /me", claims))).terms, { current: CURRENT_TERMS, accepted: "2025-01" });
  await accounts.acceptTerms("user-123", { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
  assert.deepEqual(body(await handler(signedIn("GET /me", claims))).terms, { current: CURRENT_TERMS, accepted: CURRENT_TERMS });
});

test("GET /me takes no ID token, which is for the app, not the API, and reads nothing for one", async () => {
  const read: string[] = [];
  const { accounts } = memoryAccounts();
  const handler = meHandler(() => ({ ...accounts, account: async (id) => (read.push(id), null) }));
  const response = await handler(signedIn("GET /me", { sub: "user-123", token_use: "id", aud: "client" }));
  assert.equal(response.statusCode, 401);
  assert.deepEqual(body(response), { error: "access_token_required" });
  assert.deepEqual(read, []);
});

test("GET /me turns down a token without a subject", async () => {
  const { accounts } = memoryAccounts();
  for (const claims of [{ token_use: "access" }, { token_use: "access", sub: "" }] as Record<string, string>[]) {
    const response = await meHandler(() => accounts)(signedIn("GET /me", claims));
    assert.equal(response.statusCode, 401);
    assert.deepEqual(body(response), { error: "access_token_required" });
  }
});

test("GET /me says where the terms' documents are, under the environment's downloads URL", async () => {
  const { accounts } = memoryAccounts();
  process.env.DOWNLOADS_URL = "https://d1example.cloudfront.net/";
  try {
    const response = await meHandler(() => accounts)(signedIn("GET /me", { sub: "user-123", token_use: "access" }));
    assert.deepEqual(body(response).terms, {
      current: CURRENT_TERMS,
      accepted: null,
      documents: { termsOfService: "https://d1example.cloudfront.net/legal/terms-of-service.html", privacyPolicy: "https://d1example.cloudfront.net/legal/privacy-policy.html" },
    });
  } finally {
    delete process.env.DOWNLOADS_URL;
  }
});
