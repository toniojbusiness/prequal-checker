import assert from "node:assert/strict";
import { test } from "node:test";
import { GetParameterCommand, ParameterNotFound } from "@aws-sdk/client-ssm";
import { cachedMinimumVersion, isVersion, MINIMUM_TTL_MS, minimumParameterName, olderThan, type ParameterReader } from "../src/lib/appVersion.ts";
import { json, route } from "../src/lib/http.ts";
import { logger } from "../src/lib/log.ts";
import { event } from "./events.ts";

// The environment's minimum app version (appVersion.ts): read from its SSM parameter, kept a
// minute, and enforced by every route before its work.

const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });

test("a minimum is major.minor.patch, compared as numbers with the app's; an app version that isn't one (none sent) is older than any", () => {
  assert.ok(isVersion("1.2.2") && isVersion("0.0.0") && isVersion("10.20.30"));
  for (const bad of ["1.2", "v1.2.2", "1.2.2-beta.1", "01.2.2", "1.2.2 ", "", null, 1]) assert.ok(!isVersion(bad), String(bad));
  assert.ok(olderThan("1.2.2", "1.3.0"));
  assert.ok(olderThan("1.9.9", "1.10.0"));
  assert.ok(olderThan("0.99.99", "1.0.0"));
  assert.ok(!olderThan("1.3.0", "1.3.0"));
  assert.ok(!olderThan("1.10.0", "1.9.0"));
  assert.ok(!olderThan("2.0.0", "1.99.99"));
  assert.ok(olderThan(undefined, "0.0.1"));
  assert.ok(olderThan("garbage", "0.0.1"));
  // A prerelease of the minimum is older than it; of a later version, not.
  assert.ok(olderThan("1.3.0-beta.1", "1.3.0"));
  assert.ok(!olderThan("1.3.1-beta.1", "1.3.0"));
  assert.equal(minimumParameterName("prod"), "/prequal-checker/prod/min-app-version");
});

/** An SSM stand-in answering `answer` to each GetParameter, counting them. */
function ssm(answer: () => string | Error) {
  const asked: string[] = [];
  const client: ParameterReader = {
    async send(command: GetParameterCommand) {
      asked.push(String(command.input.Name));
      const value = answer();
      if (value instanceof Error) throw value;
      return { Parameter: { Value: value } };
    },
  };
  return { client, asked };
}

test("no parameter named, or none set, is no minimum", async () => {
  const { client, asked } = ssm(() => new ParameterNotFound({ message: "missing", $metadata: {} }));
  assert.equal(await cachedMinimumVersion(() => undefined, { client })(), null);
  assert.deepEqual(asked, []);
  assert.equal(await cachedMinimumVersion(() => "/prequal-checker/dev/min-app-version", { client, log: quiet })(), null);
  assert.deepEqual(asked, ["/prequal-checker/dev/min-app-version"]);
});

test("the minimum is read once a minute a container, so a new one applies within it with no deploy", async () => {
  let clock = 0;
  let value = "1.3.0";
  const { client, asked } = ssm(() => value);
  const minimum = cachedMinimumVersion(() => "p", { client, now: () => clock });
  assert.equal(await minimum(), "1.3.0");
  value = "1.4.0";
  clock = MINIMUM_TTL_MS - 1;
  assert.equal(await minimum(), "1.3.0");
  clock = MINIMUM_TTL_MS;
  assert.equal(await minimum(), "1.4.0");
  assert.equal(asked.length, 2);
});

test("a read that fails, or a value that isn't a version, keeps the last minimum, logged, and is tried again within seconds", async () => {
  let clock = 0;
  let answer: string | Error = "1.3.0";
  const errors: unknown[] = [];
  const log = logger({ info: () => undefined, warn: () => undefined, error: (line) => errors.push(line) });
  const { client, asked } = ssm(() => answer);
  const minimum = cachedMinimumVersion(() => "p", { client, now: () => clock, log });
  assert.equal(await minimum(), "1.3.0");
  answer = Object.assign(new Error("Rate exceeded"), { name: "ThrottlingException" });
  clock = MINIMUM_TTL_MS;
  assert.equal(await minimum(), "1.3.0");
  clock += 1000;
  assert.equal(await minimum(), "1.3.0");
  assert.equal(asked.length, 2, "not asked again at once");
  clock += 5000;
  answer = "not a version";
  assert.equal(await minimum(), "1.3.0");
  assert.equal(asked.length, 3);
  assert.equal(errors.length, 2);
  assert.match(JSON.stringify(errors), /ThrottlingException: Rate exceeded/);
  // A new container that can't read it serves every version rather than none.
  assert.equal(await cachedMinimumVersion(() => "p", { client: ssm(() => new Error("down")).client, log })(), null);
});

test("a route refuses an app older than the minimum, or one that sends no version, with 426 update_required, before its work", async () => {
  let worked = 0;
  const lines: unknown[] = [];
  const log = logger({ info: (line) => lines.push(line), warn: () => undefined, error: () => undefined });
  const handler = route(() => (worked++, json(200, { ok: true })), log, async () => "1.3.0");
  for (const headers of [{}, { "x-app-version": "1.2.2" }, { "x-app-version": "1.2" }]) {
    const response = await handler({ ...event("GET /me"), headers });
    assert.equal(response.statusCode, 426);
    assert.deepEqual(JSON.parse(response.body ?? ""), { error: "update_required", minimumVersion: "1.3.0", message: "This version of OneProfile is out of date: update to 1.3.0 or later to keep using it" });
  }
  assert.equal(worked, 0);
  assert.match(JSON.stringify(lines[0]), /"status":426/);
  for (const version of ["1.3.0", "1.3.1", "1.10.0", "2.0.0"]) assert.equal((await handler({ ...event("GET /me"), headers: { "x-app-version": version } })).statusCode, 200, version);
  assert.equal(worked, 4);
});

test("with no minimum, a route serves every app, one that sends no version too; and a route with no gate (null) none", async () => {
  const open = route(() => json(200, { ok: true }), quiet, async () => null);
  assert.equal((await open({ ...event("GET /me"), headers: {} })).statusCode, 200);
  const ungated = route(() => json(200, { ok: true }), quiet, null);
  assert.equal((await ungated({ ...event("POST /webhooks/stripe"), headers: {} })).statusCode, 200);
  // The default, in a function the infrastructure named no parameter for: no minimum.
  assert.equal((await route(() => json(200, { ok: true }), quiet)({ ...event("GET /me"), headers: {} })).statusCode, 200);
});
