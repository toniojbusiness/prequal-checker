import assert from "node:assert/strict";
import { test } from "node:test";
import { handler } from "../src/handlers/health.ts";
import { event } from "./events.ts";

test("GET /health answers ok, with the environment and version it runs as", async () => {
  process.env.APP_ENV = "staging";
  process.env.SERVICE_VERSION = "1.2.3";
  try {
    const response = await handler(event("GET /health"));
    assert.equal(response.statusCode, 200);
    assert.deepEqual(JSON.parse(response.body ?? ""), { status: "ok", environment: "staging", version: "1.2.3" });
    assert.equal(response.headers?.["content-type"], "application/json; charset=utf-8");
    assert.equal(response.headers?.["cache-control"], "no-store");
  } finally {
    delete process.env.APP_ENV;
    delete process.env.SERVICE_VERSION;
  }
});

test("GET /health still answers ok where the infrastructure set no environment", async () => {
  const response = await handler(event("GET /health"));
  assert.deepEqual(JSON.parse(response.body ?? ""), { status: "ok", environment: "unknown", version: "unknown" });
});
