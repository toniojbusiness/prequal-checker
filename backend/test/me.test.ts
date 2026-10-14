import assert from "node:assert/strict";
import { test } from "node:test";
import { handler } from "../src/handlers/me.ts";
import { signedIn } from "./events.ts";

const body = (response: { body?: string }) => JSON.parse(response.body ?? "");

test("GET /me says who the caller of an access token is", async () => {
  const response = await handler(signedIn("GET /me", { sub: "user-123", token_use: "access", client_id: "client" }));
  assert.equal(response.statusCode, 200);
  assert.deepEqual(body(response), { userId: "user-123" });
});

test("GET /me takes no ID token, which is for the app, not the API", async () => {
  const response = await handler(signedIn("GET /me", { sub: "user-123", token_use: "id", aud: "client" }));
  assert.equal(response.statusCode, 401);
  assert.deepEqual(body(response), { error: "access_token_required" });
});

test("GET /me turns down a token without a subject", async () => {
  for (const claims of [{ token_use: "access" }, { token_use: "access", sub: "" }] as Record<string, string>[]) {
    const response = await handler(signedIn("GET /me", claims));
    assert.equal(response.statusCode, 401);
  }
});
