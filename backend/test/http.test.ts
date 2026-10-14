import assert from "node:assert/strict";
import { test } from "node:test";
import { json, route } from "../src/lib/http.ts";
import { logger } from "../src/lib/log.ts";
import { event } from "./events.ts";

/** A log whose lines are kept, to look at. */
function kept() {
  const lines: { level: string; line: unknown }[] = [];
  const sink = { info: (line: unknown) => lines.push({ level: "info", line }), warn: (line: unknown) => lines.push({ level: "warn", line }), error: (line: unknown) => lines.push({ level: "error", line }) };
  return { lines, log: logger(sink) };
}

test("a route logs one line a request: its route, status, time and request id, and nothing it was sent", async () => {
  const { lines, log } = kept();
  const request = { ...event("POST /devices"), body: '{"installationId":"abc"}', headers: { authorization: "Bearer secret-token" } };
  await route(() => json(201, { ok: true }), log)(request);
  assert.equal(lines.length, 1);
  const [{ level, line }] = lines as [{ level: string; line: Record<string, unknown> }];
  assert.equal(level, "info");
  assert.deepEqual(Object.keys(line).sort(), ["apiRequestId", "event", "ms", "route", "status"]);
  assert.equal(line.route, "POST /devices");
  assert.equal(line.status, 201);
  assert.ok(!JSON.stringify(lines).includes("secret-token"));
  assert.ok(!JSON.stringify(lines).includes("installationId"));
});

test("a route's error answers a bare 500 and is logged, not sent back", async () => {
  const { lines, log } = kept();
  const response = await route(() => {
    throw new Error("table prequal-checker-dev is missing");
  }, log)(event("GET /me"));
  assert.equal(response.statusCode, 500);
  assert.deepEqual(JSON.parse(response.body ?? ""), { error: "internal_error" });
  assert.equal(lines[0]?.level, "error");
  assert.match(JSON.stringify(lines[0]?.line), /table prequal-checker-dev is missing/);
});

test("a log line never writes a field named for a credential", () => {
  const { lines, log } = kept();
  log.info("signed in", { accessToken: "a", refresh_token: "b", Authorization: "c", password: "d", clientSecret: "e", body: "f", ssn: "g", userId: "u" });
  assert.deepEqual(lines[0]?.line, { event: "signed in", accessToken: "[redacted]", refresh_token: "[redacted]", Authorization: "[redacted]", password: "[redacted]", clientSecret: "[redacted]", body: "[redacted]", ssn: "[redacted]", userId: "u" });
});
