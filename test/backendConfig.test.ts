// Which backend a build of the app talks to: PQ_ENV's environment and its entry in
// config/backend.json, chosen when the app is built (scripts/backend.mjs), and checked when it
// runs (src/main/api/config.ts), with no backend at all being fine.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { BACKEND_ENVIRONMENTS, builtBackend, resolveBackend } from "../src/main/api/config";

const endpoints = (env: string) => ({ apiUrl: `https://${env}api.execute-api.us-east-1.amazonaws.com/`, region: "us-east-1", userPoolId: "us-east-1_AbC123", userPoolClientId: "1example23456789abcdefghij" });

test("each environment's entry is its backend, its URL without a trailing slash", () => {
  for (const environment of BACKEND_ENVIRONMENTS) {
    assert.deepEqual(resolveBackend({ environment, endpoints: endpoints(environment) }), {
      state: "configured",
      environment,
      apiUrl: `https://${environment}api.execute-api.us-east-1.amazonaws.com`,
      region: "us-east-1",
      userPoolId: "us-east-1_AbC123",
      userPoolClientId: "1example23456789abcdefghij",
    });
  }
});

test("an environment with no backend deployed, or a build that names none, is unconfigured", () => {
  assert.deepEqual(resolveBackend({ environment: "prod", endpoints: null }), { state: "unconfigured", environment: "prod", reason: "no prod backend is deployed yet (config/backend.json)" });
  assert.deepEqual(resolveBackend(undefined), { state: "unconfigured", environment: null, reason: "this build names no backend" });
  assert.equal(resolveBackend({ environment: "production", endpoints: endpoints("prod") }).state, "unconfigured");
  // The tests' bundle isn't made by build.mjs, so it names none.
  assert.deepEqual(builtBackend(), { state: "unconfigured", environment: null, reason: "this build names no backend" });
});

test("a test's stand-in for the user pool is taken on this computer alone, never elsewhere", () => {
  const local = resolveBackend({ environment: "dev", endpoints: { ...endpoints("dev"), cognitoUrl: "http://127.0.0.1:4567/" } });
  assert.equal(local.state === "configured" && local.cognitoUrl, "http://127.0.0.1:4567/");
  assert.deepEqual(resolveBackend({ environment: "dev", endpoints: { ...endpoints("dev"), cognitoUrl: "https://cognito.example.com/" } }), { state: "unconfigured", environment: "dev", reason: "config/backend.json's dev cognitoUrl is for a test's stand-in on this computer only" });
  assert.equal(resolveBackend({ environment: "dev", endpoints: { ...endpoints("dev"), cognitoUrl: "not a url" } }).state, "unconfigured");
});

test("an entry that isn't what the generator writes is unconfigured, saying what is wrong", () => {
  const broken = (change: Record<string, unknown>) => resolveBackend({ environment: "dev", endpoints: { ...endpoints("dev"), ...change } });
  for (const [change, reason] of [
    [{ apiUrl: "http://devapi.execute-api.us-east-1.amazonaws.com" }, /must be https/],
    [{ apiUrl: "https://user:pass@devapi.example.com" }, /must be https/],
    [{ apiUrl: "https://devapi.example.com/?token=x" }, /must be https/],
    [{ apiUrl: "not a url" }, /isn't a URL/],
    [{ region: "us east" }, /region/],
    [{ userPoolId: "eu-west-1_AbC123" }, /userPoolId isn't a user pool of us-east-1/],
    [{ userPoolClientId: "Has-Upper-Case" }, /userPoolClientId/],
  ] as const) {
    const config = broken(change);
    assert.equal(config.state, "unconfigured");
    assert.match(config.state === "unconfigured" ? config.reason : "", reason);
  }
  // A test's backend on this computer may be plain http.
  assert.equal(broken({ apiUrl: "http://127.0.0.1:4010" }).state, "configured");
});

test("an entry's downloads (Phase 7) are its CloudFront URL, without a trailing slash; an older entry has none", () => {
  const config = resolveBackend({ environment: "dev", endpoints: { ...endpoints("dev"), downloadsUrl: "https://d111111abcdef8.cloudfront.net/" } });
  assert.equal(config.state === "configured" ? config.downloadsUrl : null, "https://d111111abcdef8.cloudfront.net");
  const older = resolveBackend({ environment: "dev", endpoints: endpoints("dev") });
  assert.equal(older.state, "configured");
  assert.ok(!("downloadsUrl" in older));
  for (const downloadsUrl of ["http://d111111abcdef8.cloudfront.net", "https://d1.cloudfront.net/?x=1", "not a url"]) {
    const bad = resolveBackend({ environment: "dev", endpoints: { ...endpoints("dev"), downloadsUrl } });
    assert.equal(bad.state, "unconfigured", downloadsUrl);
    assert.match(bad.state === "unconfigured" ? bad.reason : "", /downloadsUrl/);
  }
});

/** scripts/backend.mjs's backendFor(env, file), as build.mjs runs it, in plain Node. */
function backendFor(env: string | undefined, file: string): unknown {
  const script = path.resolve("scripts/backend.mjs");
  const code = `import(${JSON.stringify(script)}).then(({ backendFor }) => console.log(JSON.stringify(backendFor(process.env.PQ_ENV || "dev", ${JSON.stringify(file)}))))`;
  const env_ = { ...process.env, ELECTRON_RUN_AS_NODE: "1" } as NodeJS.ProcessEnv;
  if (env === undefined) delete env_.PQ_ENV;
  else env_.PQ_ENV = env;
  return JSON.parse(execFileSync(process.execPath, ["-e", code], { env: env_, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
}

test("a build takes PQ_ENV's entry alone, dev's by default, and refuses an unknown PQ_ENV", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-backend-config-"));
  try {
    const file = path.join(dir, "backend.json");
    writeFileSync(file, JSON.stringify({ $comment: "x", dev: endpoints("dev"), staging: null, prod: endpoints("prod") }));
    assert.deepEqual(backendFor(undefined, file), { environment: "dev", endpoints: endpoints("dev") });
    assert.deepEqual(backendFor("staging", file), { environment: "staging", endpoints: null });
    assert.deepEqual(backendFor("prod", file), { environment: "prod", endpoints: endpoints("prod") });
    assert.throws(() => backendFor("production", file), /PQ_ENV is one of dev, staging, prod/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("config/backend.json has an entry for every environment, each not deployed or a backend", () => {
  const all = JSON.parse(readFileSync("config/backend.json", "utf8")) as Record<string, unknown>;
  assert.deepEqual(Object.keys(all).filter((key) => key !== "$comment").sort(), [...BACKEND_ENVIRONMENTS].sort());
  for (const environment of BACKEND_ENVIRONMENTS) {
    const endpoints = all[environment];
    if (endpoints !== null) assert.equal(resolveBackend({ environment, endpoints }).state, "configured", `${environment}'s entry`);
  }
});
