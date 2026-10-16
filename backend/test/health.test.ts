import assert from "node:assert/strict";
import { test } from "node:test";
import { handler, healthHandler } from "../src/handlers/health.ts";
import { event } from "./events.ts";

test("GET /health answers ok, with the environment and version it runs as", async () => {
  process.env.APP_ENV = "staging";
  process.env.SERVICE_VERSION = "1.2.3";
  try {
    const response = await handler(event("GET /health"));
    assert.equal(response.statusCode, 200);
    assert.deepEqual(JSON.parse(response.body ?? ""), { status: "ok", environment: "staging", version: "1.2.3", minimumAppVersion: null });
    assert.equal(response.headers?.["content-type"], "application/json; charset=utf-8");
    assert.equal(response.headers?.["cache-control"], "no-store");
  } finally {
    delete process.env.APP_ENV;
    delete process.env.SERVICE_VERSION;
  }
});

test("GET /health still answers ok where the infrastructure set no environment", async () => {
  const response = await handler(event("GET /health"));
  assert.deepEqual(JSON.parse(response.body ?? ""), { status: "ok", environment: "unknown", version: "unknown", minimumAppVersion: null });
});

test("GET /health says the environment's minimum app version, and answers an app older than it, or one that says no version", async () => {
  const health = healthHandler(async () => "1.3.0");
  for (const headers of [{}, { "x-app-version": "1.2.2" }, { "x-app-version": "1.3.0" }]) {
    const response = await health({ ...event("GET /health"), headers });
    assert.equal(response.statusCode, 200);
    assert.equal(JSON.parse(response.body ?? "").minimumAppVersion, "1.3.0");
  }
});
