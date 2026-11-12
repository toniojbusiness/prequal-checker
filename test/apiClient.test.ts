// The app's API layer (src/main/api/) against a local HTTP server standing in for the backend:
// answers, time limits, retries, errors that say what went wrong without a token or a body, the
// access token, and what the backend's status and the subscription say.
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, test } from "node:test";
import { ApiClient, ApiError } from "../src/main/api/apiClient";
import { AuthService } from "../src/main/api/authService";
import { Backend } from "../src/main/api/backend";
import type { BackendConfig } from "../src/main/api/config";
import { RunService } from "../src/main/api/runService";
import { SubscriptionService, UNKNOWN_PLAN } from "../src/main/api/subscriptionService";
import { UpgradeService } from "../src/main/api/upgradeService";
import type { PlanView } from "../src/shared/types";

type Handler = (req: IncomingMessage, res: ServerResponse, body: string) => void;

/** A run's id, as the app makes them. */
const RUN = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
/** The fingerprint of a run's person, as claimed (profileService.ts). */
const FP = "F".repeat(43);
const OTHER_RUN = "7c6d5e4f-3a2b-4e2f-9a8b-0b5a4f7e3c1d";

/** What the server answers, request by request (the last one again once they run out), and what it was sent. */
let answers: Handler[] = [];
let seen: Array<{ method: string; url: string; headers: IncomingMessage["headers"]; body: string }> = [];
let server: Server;
let base = "";

const json = (status: number, value: unknown, headers: Record<string, string> = {}): Handler => (_req, res) => {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(JSON.stringify(value));
};
/** Never answers: the request runs into its time limit. */
const silent: Handler = () => undefined;

// A server of each test's own: a request a test's client gave up on (a timeout) that reaches it
// late, on a busy computer, never lands in the next test's count.
beforeEach(async () => {
  answers = [];
  seen = [];
  server = createServer((req, res) => {
    const request = { method: req.method ?? "", url: req.url ?? "", headers: req.headers, body: "" };
    seen.push(request);
    const answer = answers[Math.min(seen.length - 1, answers.length - 1)] ?? json(500, { error: "no_answer" });
    req.on("data", (chunk: Buffer) => (request.body += chunk.toString()));
    req.on("end", () => answer(req, res, request.body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** A fetch that counts the requests the client made, as the server may not have read one it gave up on. */
function counting(): { fetch: typeof fetch; calls: () => number } {
  let calls = 0;
  return { fetch: ((input, init) => (calls++, fetch(input, init))) as typeof fetch, calls: () => calls };
}

const client = (options: Partial<ConstructorParameters<typeof ApiClient>[0]> = {}) => new ApiClient({ baseUrl: base, retryDelayMs: 1, ...options });

/** The ApiError `promise` rejects with. */
async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (err) {
    assert.ok(err instanceof ApiError, `an ApiError, not ${String(err)}`);
    return err;
  }
  assert.fail("it should have failed");
}

test("a GET answers the backend's JSON, asking for JSON, with no Authorization while no one is signed in", async () => {
  answers = [json(200, { status: "ok" })];
  const answer = await client({ userAgent: "OneProfile/1.0.0 (darwin; arm64)" }).get<{ status: string }>("/health");
  assert.deepEqual(answer, { status: "ok" });
  assert.equal(seen.length, 1);
  assert.equal(seen[0]?.method, "GET");
  assert.equal(seen[0]?.url, "/health");
  assert.equal(seen[0]?.headers.accept, "application/json");
  assert.equal(seen[0]?.headers["user-agent"], "OneProfile/1.0.0 (darwin; arm64)");
  assert.equal(seen[0]?.headers.authorization, undefined);
});

test("every request says the app's version (X-App-Version), signed in or not, and a 426 update_required is an http error with the minimum it names", async () => {
  answers = [json(200, { status: "ok" }), json(426, { error: "update_required", minimumVersion: "1.3.0", message: "Update" })];
  const api = client({ appVersion: "1.2.2" });
  await api.get("/health");
  assert.equal(seen[0]?.headers["x-app-version"], "1.2.2");
  const err = await failure(api.post("/runs", {}));
  assert.equal(err.status, 426);
  assert.equal(err.code, "update_required");
  assert.deepEqual(err.details, { minimumVersion: "1.3.0" });
  assert.equal(seen[1]?.headers["x-app-version"], "1.2.2");
  assert.equal(seen.length, 2, "never tried again");
});

test("the access token goes as a Bearer Authorization, and never into an error", async () => {
  answers = [json(200, { userId: "u" }), json(403, { error: "forbidden" })];
  const api = client({ token: async () => "access-token-123" });
  await api.get("/me");
  assert.equal(seen[0]?.headers.authorization, "Bearer access-token-123");
  const err = await failure(api.get("/me", { retries: 0 }));
  assert.ok(!err.message.includes("access-token-123"));
  assert.ok(!JSON.stringify(err).includes("access-token-123"));
});

test("a request with no answer in its time limit fails as a timeout", async () => {
  answers = [silent];
  const err = await failure(client({ timeoutMs: 100 }).get("/health", { retries: 0 }));
  assert.equal(err.kind, "timeout");
  assert.match(err.message, /^GET \/health had no answer in 0\.1 s$/);
});

test("a GET is tried again after a timeout or a passing error, and answers once the backend does", async () => {
  answers = [json(503, { error: "unavailable" }), json(502, {}), json(200, { status: "ok" })];
  assert.deepEqual(await client().get("/health"), { status: "ok" });
  assert.equal(seen.length, 3);

  seen = [];
  answers = [silent];
  const attempts = counting();
  const err = await failure(client({ timeoutMs: 100, fetch: attempts.fetch }).get("/health", { retries: 1 }));
  assert.equal(err.kind, "timeout");
  assert.equal(attempts.calls(), 2);
});

test("a GET is tried at most `retries` times more, and a lasting error is the last one", async () => {
  answers = [json(503, { error: "unavailable" })];
  const err = await failure(client({ retries: 2 }).get("/health"));
  assert.equal(seen.length, 3);
  assert.equal(err.kind, "http");
  assert.equal(err.status, 503);
  assert.equal(err.code, "unavailable");
});

test("a POST is never tried again: it may have done its work", async () => {
  answers = [json(503, {})];
  const err = await failure(client().post("/devices", { installationId: "abc" }));
  assert.equal(err.status, 503);
  assert.equal(seen.length, 1);
  assert.equal(seen[0]?.headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(seen[0]?.body ?? ""), { installationId: "abc" });
});

test("an error status is an http error with the backend's code, and no part of its body", async () => {
  answers = [json(404, { error: "not_found", detail: "table prequal-checker-dev has no USER#123" })];
  const err = await failure(client().get("/me"));
  assert.equal(seen.length, 1, "a 404 isn't tried again");
  assert.equal(err.kind, "http");
  assert.equal(err.status, 404);
  assert.equal(err.code, "not_found");
  assert.equal(err.message, "GET /me answered 404 (not_found)");

  answers = [(_req, res) => res.writeHead(401).end("<html>Unauthorized</html>")];
  const unauthorized = await failure(client().get("/me"));
  assert.equal(unauthorized.status, 401);
  assert.equal(unauthorized.code, undefined);
  assert.equal(unauthorized.message, "GET /me answered 401");
});

test("a 429 is tried again after its Retry-After, unless that is too long to wait", async () => {
  answers = [json(429, {}, { "retry-after": "0" }), json(200, { status: "ok" })];
  assert.deepEqual(await client().get("/health"), { status: "ok" });
  assert.equal(seen.length, 2);

  seen = [];
  answers = [json(429, {}, { "retry-after": "60" })];
  const err = await failure(client().get("/health"));
  assert.equal(seen.length, 1);
  assert.equal(err.retryAfterMs, 60_000);
});

test("an answer that isn't JSON is an invalid response; an empty one is nothing", async () => {
  answers = [(_req, res) => res.writeHead(200, { "content-type": "text/html" }).end("<html>a captive portal</html>")];
  const err = await failure(client().get("/health"));
  assert.equal(err.kind, "invalid-response");
  assert.equal(err.status, 200);

  answers = [(_req, res) => res.writeHead(204).end()];
  assert.equal(await client().post("/devices/abc/seen", {}), undefined);
});

test("a backend that can't be reached is a network error naming why, not where", async () => {
  const closed = createServer();
  await new Promise<void>((resolve) => closed.listen(0, "127.0.0.1", resolve));
  const port = (closed.address() as AddressInfo).port;
  await new Promise<void>((resolve) => closed.close(() => resolve()));
  const err = await failure(new ApiClient({ baseUrl: `http://127.0.0.1:${port}`, retries: 0 }).get("/health"));
  assert.equal(err.kind, "network");
  assert.match(err.message, /^GET \/health couldn't reach the backend \(ECONNREFUSED\)$/);
});

test("a redirect is refused, not followed", async () => {
  answers = [(_req, res) => res.writeHead(302, { location: "https://elsewhere.example.com/" }).end()];
  const err = await failure(client({ retries: 0 }).get("/health"));
  assert.equal(err.kind, "network");
  assert.equal(seen.length, 1);
});

test("a request its caller gave up on fails as aborted, and isn't tried again", async () => {
  answers = [silent];
  const err = await failure(client().get("/health", { signal: AbortSignal.timeout(50) }));
  assert.equal(err.kind, "aborted");
  assert.equal(seen.length, 1);
});

test("a path must start with a single slash, so no request can be sent to another host", async () => {
  for (const bad of ["health", "//elsewhere.example.com/x", "https://elsewhere.example.com/x"]) {
    await assert.rejects(client().get(bad), /starts with a single \//);
  }
  assert.equal(seen.length, 0);
});

const configured = (port = base): BackendConfig => ({
  state: "configured",
  environment: "dev",
  apiUrl: port,
  region: "us-east-1",
  userPoolId: "us-east-1_Example1",
  userPoolClientId: "abcdefghijklmnopqrstuvwxyz",
  catalogPublicKey: "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE".padEnd(124, "A"),
});

/** Stands in for the OS key: what it "encrypts" is only marked as such. */
const vault = { encrypt: (text: string) => Buffer.from(`sealed:${text}`), decrypt: (data: Buffer) => data.toString().replace(/^sealed:/, "") };

/** A machine key, as machineKey.ts makes them: the tests never read the computer's own. */
const MACHINE_KEY = "q5Yc0b5a4f7e3c1d4e2f9a8b7c6d5e4f3a2bQ5yC0b5";

/** A Backend whose installation id and sign-in go to a temp folder. */
function backendWith(config: BackendConfig, fetch?: typeof globalThis.fetch): Backend {
  const userData = mkdtempSync(path.join(tmpdir(), "pq-backend-"));
  after(() => rmSync(userData, { recursive: true, force: true }));
  return new Backend({ userData, vault, appVersion: "1.0.0", config, machineKey: async () => MACHINE_KEY, ...(fetch ? { fetch } : {}) });
}

/** An AuthService that says someone is signed in, with "token" for an access token. */
class SignedIn extends AuthService {
  constructor() {
    super({ config: configured(), file: path.join(tmpdir(), "pq-unused-auth.json"), vault });
  }
  override signedIn(): boolean {
    return true;
  }
  override async accessToken(): Promise<string | null> {
    return "token";
  }
  override userId(): string | null {
    return "user-123";
  }
}

test("with no backend configured, its status says so and nothing is sent anywhere", async () => {
  const nowhere = (() => assert.fail("no request without a backend")) as unknown as typeof fetch;
  const backend = backendWith({ state: "unconfigured", environment: "dev", reason: "no dev backend is deployed yet (config/backend.json)" }, nowhere);
  assert.equal(backend.api, null);
  assert.deepEqual(await backend.status.check(), { environment: "dev", state: "unconfigured", detail: "no dev backend is deployed yet (config/backend.json)" });
  assert.deepEqual(await backend.subscription.current(), UNKNOWN_PLAN);
});

test("the backend's status: online with its version, a mismatch when it answers as another environment, offline when it doesn't answer", async () => {
  answers = [json(200, { status: "ok", environment: "dev", version: "0.1.0" })];
  const backend = backendWith(configured());
  assert.deepEqual(await backend.status.check(), { environment: "dev", state: "online", version: "0.1.0" });
  assert.match(String(seen[0]?.headers["user-agent"]), /^OneProfile\/1\.0\.0 \(/);

  answers = [json(200, { status: "ok", environment: "prod", version: "0.1.0" })];
  assert.deepEqual(await backend.status.check(), { environment: "dev", state: "mismatch", detail: "the API answers as prod, not dev" });

  answers = [json(503, {})];
  const offline = await backend.status.check();
  assert.equal(offline.state, "offline");
  assert.equal(offline.detail, "GET /health answered 503");
});

test("the subscription is unknown while no one is signed in, and asks for nothing", async () => {
  answers = [json(200, { userId: "u", account: { state: "ACTIVE", plan: "pro", access: { allowed: true, reason: "subscription_active" } } })];
  assert.deepEqual(await backendWith(configured()).subscription.current(), UNKNOWN_PLAN);
  assert.equal(seen.length, 0);
});

test("signed in, the subscription is GET /me's account: its state, plan, access, its trial's sign-ups left and when its paid period ends", async () => {
  const auth = new SignedIn();
  const subscription = new SubscriptionService(client({ token: () => auth.accessToken() }), auth);
  const trial = { plan: "pro", startedAt: "2026-10-14T00:00:00Z", signups: 30, signupsUsed: 4, signupsLeft: 26 };
  answers = [json(200, { userId: "u", account: { state: "TRIAL", plan: "pro", access: { allowed: true, reason: "trial" }, trial, subscription: null }, entitlements: { maxDevices: 2, maxProfiles: 1, swapsPer30Days: 2 } })];
  // The trial's sign-ups, as the backend counts them.
  assert.deepEqual(await subscription.current(), { state: "TRIAL", plan: "pro", maxProfiles: 1, profilesUsed: null, usage: null, role: null, testerEndsAt: null, businessPriceCents: null, businessEndsAt: null, allowed: true, reason: "trial", trialSignupsLeft: 26, trialSignups: 30, periodEnd: null, cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, interval: null });
  assert.equal(seen[0]?.url, "/me");
  assert.equal(seen[0]?.headers.authorization, "Bearer token");
  const run = { status: "ACTIVE", plan: "run", currentPeriodEnd: null, cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null };
  answers = [json(200, { userId: "u", account: { state: "ACTIVE", plan: "run", access: { allowed: true, reason: "subscription_active" }, trial: null, subscription: run, usage: { runs: 3, centsPerRun: 5000 } } })];
  assert.deepEqual(await subscription.current(), { state: "ACTIVE", plan: "run", maxProfiles: null, profilesUsed: null, usage: { runs: 3, centsPerRun: 5000 }, role: null, testerEndsAt: null, businessPriceCents: null, businessEndsAt: null, allowed: true, reason: "subscription_active", trialSignupsLeft: null, trialSignups: null, periodEnd: null, cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, interval: null });
  // Pro switching to Run: Run follows the Pro month paid for.
  const switching = { status: "CANCELLED", plan: "pro", currentPeriodEnd: "2026-11-13T00:00:00Z", cancelAtPeriodEnd: true, graceEndsAt: null, followedBy: "run" };
  answers = [json(200, { userId: "u", account: { state: "CANCELLED", plan: "pro", access: { allowed: true, reason: "cancelled_until_period_end" }, trial: null, subscription: switching } })];
  assert.deepEqual(await subscription.current(), { state: "CANCELLED", plan: "pro", maxProfiles: null, profilesUsed: null, usage: null, role: null, testerEndsAt: null, businessPriceCents: null, businessEndsAt: null, allowed: true, reason: "cancelled_until_period_end", trialSignupsLeft: null, trialSignups: null, periodEnd: "2026-11-13T00:00:00Z", cancelAtPeriodEnd: true, graceEndsAt: null, followedBy: "run", interval: null });
  // Pro yearly: how often it bills, as GET /me says it.
  answers = [json(200, { userId: "u", account: { state: "ACTIVE", plan: "pro", access: { allowed: true, reason: "subscription_active" }, trial: null, subscription: { status: "ACTIVE", plan: "pro", interval: "year", currentPeriodEnd: "2027-10-14T00:00:00Z", cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null } } })];
  assert.deepEqual([(await subscription.current()).interval, (await subscription.current()).periodEnd], ["year", "2027-10-14T00:00:00Z"]);
  // A discount on its renewals, and what the next charges, as GET /me says them; one it can't say is none, and no answer has either without one.
  const freeYear = { status: "ACTIVE", plan: "pro", interval: "month", currentPeriodEnd: "2026-11-17T08:00:00Z", cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, discount: { percentOff: 100, amountOffCents: null, until: "2027-11-17T08:00:00Z" }, nextChargeCents: 0 };
  answers = [json(200, { userId: "u", account: { state: "ACTIVE", plan: "pro", access: { allowed: true, reason: "subscription_active" }, trial: null, subscription: freeYear } })];
  assert.deepEqual([(await subscription.current()).discount, (await subscription.current()).nextChargeCents], [{ percentOff: 100, amountOffCents: null, until: "2027-11-17T08:00:00Z" }, 0]);
  for (const odd of [{ percentOff: 0 }, { percentOff: 120 }, { amountOffCents: -5 }, { percentOff: "20" }, "20%"]) {
    answers = [json(200, { userId: "u", account: { state: "ACTIVE", plan: "pro", access: { allowed: true, reason: "subscription_active" }, trial: null, subscription: { ...freeYear, discount: odd, nextChargeCents: -1 } } })];
    assert.deepEqual([(await subscription.current()).discount, (await subscription.current()).nextChargeCents], [undefined, undefined], JSON.stringify(odd));
  }
  answers = [json(200, { userId: "u", account: { state: "ACTIVE", plan: "pro", access: { allowed: true, reason: "subscription_active" }, trial: null, subscription: { ...freeYear, discount: { amountOffCents: 1000, until: "soon" }, nextChargeCents: "0" } } })];
  assert.deepEqual([(await subscription.current()).discount, (await subscription.current()).nextChargeCents], [{ percentOff: null, amountOffCents: 1000, until: null }, null]);
  const pastDue = { status: "PAST_DUE", plan: "pro", currentPeriodEnd: "2026-10-14T00:00:00Z", cancelAtPeriodEnd: false, graceEndsAt: "2026-10-16T09:00:00Z" };
  answers = [json(200, { userId: "u", account: { state: "PAST_DUE", plan: "pro", access: { allowed: true, reason: "past_due_grace" }, trial: null, subscription: pastDue } })];
  assert.deepEqual(await subscription.current(), { state: "PAST_DUE", plan: "pro", maxProfiles: null, profilesUsed: null, usage: null, role: null, testerEndsAt: null, businessPriceCents: null, businessEndsAt: null, allowed: true, reason: "past_due_grace", trialSignupsLeft: null, trialSignups: null, periodEnd: "2026-10-14T00:00:00Z", cancelAtPeriodEnd: false, graceEndsAt: "2026-10-16T09:00:00Z", followedBy: null, interval: null });
  answers = [json(200, { userId: "u", account: { state: "EXPIRED", plan: "starter", access: { allowed: "yes", reason: 7 }, trial: { signupsLeft: -5, signups: "30" }, subscription: { cancelAtPeriodEnd: "yes", graceEndsAt: 5, followedBy: "starter", interval: "fortnight" }, usage: { runs: -1, centsPerRun: "5000" } } })];
  assert.deepEqual(await subscription.current(), { state: "EXPIRED", plan: null, maxProfiles: null, profilesUsed: null, usage: null, role: null, testerEndsAt: null, businessPriceCents: null, businessEndsAt: null, allowed: false, reason: null, trialSignupsLeft: null, trialSignups: null, periodEnd: null, cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, interval: null }, "nothing it doesn't understand");
  // The owner's account and a tester's, as GET /me says them.
  answers = [json(200, { userId: "u", account: { state: "OWNER", plan: null, access: { allowed: true, reason: "owner" }, trial: null, subscription: null, role: "owner", tester: null }, entitlements: { maxDevices: null, maxProfiles: null, swapsPer30Days: null } })];
  assert.deepEqual(await subscription.current(), { state: "OWNER", plan: null, maxProfiles: null, profilesUsed: null, usage: null, role: "owner", testerEndsAt: null, businessPriceCents: null, businessEndsAt: null, allowed: true, reason: "owner", trialSignupsLeft: null, trialSignups: null, periodEnd: null, cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, interval: null });
  const grant = { state: "ACTIVE", grantedAt: "2026-10-14T00:00:00Z", endsAt: "2026-12-01T05:00:00Z", cancelledAt: null };
  answers = [json(200, { userId: "u", account: { state: "TESTER", plan: "pro", access: { allowed: true, reason: "tester" }, trial: null, subscription: null, role: "tester", tester: grant }, profiles: { used: 1, max: 2, salt: "s" }, entitlements: { maxDevices: 2, maxProfiles: 5, swapsPer30Days: 2 } })];
  // Its people: `profiles.max`, the account's own, before the plan's entitlements.
  assert.deepEqual(await subscription.current(), { state: "TESTER", plan: "pro", maxProfiles: 2, profilesUsed: 1, usage: null, role: "tester", testerEndsAt: "2026-12-01T05:00:00Z", businessPriceCents: null, businessEndsAt: null, allowed: true, reason: "tester", trialSignupsLeft: null, trialSignups: null, periodEnd: null, cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, interval: null });
  answers = [json(200, { userId: "u", account: { state: "EXPIRED", plan: null, access: { allowed: false, reason: "tester_ended" }, role: "admin", tester: { ...grant, state: "ENDED", endsAt: "soon" } } })];
  assert.deepEqual(await subscription.current(), { state: "EXPIRED", plan: null, maxProfiles: null, profilesUsed: null, usage: null, role: null, testerEndsAt: null, businessPriceCents: null, businessEndsAt: null, allowed: false, reason: "tester_ended", trialSignupsLeft: null, trialSignups: null, periodEnd: null, cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, interval: null }, "a role it doesn't know is none");
  // Invited to OneProfile Business: its price and, once the owner ended it, when its access ends.
  answers = [json(200, { userId: "u", account: { state: "EXPIRED", plan: "business", access: { allowed: false, reason: "business_invited" }, business: { state: "INVITED", priceCents: 49900, invitedAt: "2026-10-15T12:00:00Z", endsAt: null } }, entitlements: { maxDevices: null, maxProfiles: null, swapsPer30Days: null } })];
  assert.deepEqual(await subscription.current(), { state: "EXPIRED", plan: "business", maxProfiles: null, profilesUsed: null, usage: null, role: null, testerEndsAt: null, businessPriceCents: 49900, businessEndsAt: null, allowed: false, reason: "business_invited", trialSignupsLeft: null, trialSignups: null, periodEnd: null, cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, interval: null });
  answers = [json(200, { userId: "u", account: { state: "CANCELLED", plan: "business", access: { allowed: true, reason: "cancelled_until_period_end" }, business: { state: "CANCELLED", priceCents: "lots", endsAt: "2026-11-15T12:00:00Z" } } })];
  const ending = await subscription.current();
  assert.deepEqual([ending.plan, ending.businessPriceCents, ending.businessEndsAt], ["business", null, "2026-11-15T12:00:00Z"]);
  answers = [json(200, { userId: "u" })];
  assert.deepEqual(await subscription.current(), UNKNOWN_PLAN);
  answers = [json(200, { userId: "u", account: { state: "PAID" } })];
  assert.deepEqual(await subscription.current(), UNKNOWN_PLAN);
});

test("what GET /me said last is kept, without asking again, until signed out: whether a run waits on the backend (runService.ts)", async () => {
  let on = true;
  const subscription = new SubscriptionService(client({ token: async () => "token" }), { signedIn: () => on });
  assert.equal(subscription.last(), UNKNOWN_PLAN);
  answers = [json(200, { userId: "u", account: { state: "ACTIVE", plan: "run", access: { allowed: true, reason: "subscription_active" }, trial: null, subscription: null } })];
  await subscription.current();
  assert.equal(subscription.last().plan, "run");
  assert.equal(seen.length, 1, "not asked again");
  on = false;
  assert.equal(subscription.last(), UNKNOWN_PLAN, "signed out, nothing is known");
});

test("a refresh asks GET /me once however often it is asked meanwhile, tells its listeners, and offline tells nothing", async () => {
  const subscription = new SubscriptionService(client({ token: async () => "token" }), new SignedIn());
  const told: PlanView[] = [];
  subscription.onChange((view) => told.push(view));
  answers = [json(200, { userId: "u", account: { state: "DISABLED", plan: null, access: { allowed: false, reason: "account_disabled" }, trial: null, subscription: null } })];
  await Promise.all([subscription.refresh(), subscription.refresh()]);
  assert.equal(seen.length, 1);
  assert.deepEqual(told.map((view) => view.state), ["DISABLED"]);
  answers = [json(503, {})];
  await subscription.refresh();
  assert.equal(told.length, 1);
});

test("any GET /me answer that changed the account tells the listeners, as the access gate's ask every half hour does: another computer's trial sign-ups show on this one's card", async () => {
  const subscription = new SubscriptionService(client({ token: async () => "token" }), new SignedIn());
  const told: (number | null)[] = [];
  subscription.onChange((view) => told.push(view.trialSignupsLeft));
  const trial = (left: number) => ({ userId: "u", account: { state: "TRIAL", plan: "pro", access: { allowed: true, reason: "trial" }, trial: { plan: "pro", startedAt: "2026-10-14T12:00:00Z", signups: 30, signupsUsed: 30 - left, signupsLeft: left }, subscription: null } });
  answers = [json(200, trial(30)), json(200, trial(30)), json(200, trial(2)), json(200, trial(2))];
  await subscription.current();
  await subscription.current();
  assert.deepEqual(told, [30], "the same answer again tells nothing");
  await subscription.current();
  assert.deepEqual(told, [30, 2], "the other computer's 28 sign-ups are told");
  await subscription.refresh();
  assert.deepEqual(told, [30, 2, 2], "a refresh tells its answer once, changed or not");
});

test("in a build with no backend, the billing buttons say subscriptions open soon, and nothing is asked", async () => {
  const subscription = new SubscriptionService(null, new SignedIn());
  const upgrade = new UpgradeService({ api: null, signedIn: () => true, openUrl: async () => assert.fail("nothing opens"), subscription });
  assert.deepEqual(upgrade.view(), { open: false, message: "Subscriptions open soon" });
  for (const action of ["subscribe", "switch", "resubscribe", "fix-payment", "manage"] as const) assert.deepEqual(await upgrade.start(action), { open: false, message: "Subscriptions open soon" });
  assert.equal(seen.length, 0, "nothing is asked of the backend");
});

/** GET /me's account in `state`, as the backend answers it. */
const meIn = (state: string, plan = "pro") => ({ userId: "u", account: { state, plan, access: { allowed: true, reason: state === "TRIAL" ? "trial" : "subscription_active" }, trial: null, subscription: null } });
/** Answers each request by its path, the same each time it is asked. */
const byPath = (paths: Record<string, Handler>): Handler => (req, res, body) => (paths[(req.url ?? "").split("?")[0] ?? ""] ?? json(404, { message: "Not Found" }))(req, res, body);

/** An UpgradeService against the test server, signed in, its watch run at once on a short schedule, and the pages it opened. */
function upgradeService(schedule = [0, 0, 0], runConfirmation: () => string | null = () => null) {
  const api = client({ token: async () => "token" });
  const subscription = new SubscriptionService(api, new SignedIn());
  const opened: string[] = [];
  const told: PlanView[] = [];
  subscription.onChange((view) => told.push(view));
  const upgrade = new UpgradeService({ api, signedIn: () => true, openUrl: async (url) => void opened.push(url), subscription, schedule, later: (work) => setImmediate(work), runConfirmation });
  return { upgrade, opened, told };
}
/** Waits until `done` says so, for 3 seconds at most. */
async function until(done: () => boolean): Promise<void> {
  for (const started = Date.now(); !done(); await new Promise((resolve) => setTimeout(resolve, 10))) if (Date.now() - started > 3000) assert.fail("it never happened");
}

test("Subscribe opens Stripe Checkout for the plan in the browser, then asks GET /me again until the plan changes", async () => {
  let me = meIn("TRIAL");
  answers = [byPath({ "/billing/checkout": json(200, { url: "https://checkout.stripe.com/c/pay/cs_test_1", opens: "checkout" }), "/me": (req, res, body) => json(200, me)(req, res, body) })];
  const { upgrade, opened, told } = upgradeService([0, 0, 0, 0, 0, 0]);
  assert.deepEqual(upgrade.view(), { open: true, message: null });
  const said = await upgrade.start("subscribe", "run");
  assert.deepEqual(said, { open: true, message: "Stripe Checkout opened in your browser. Your plan shows here once your card is saved." });
  assert.deepEqual(opened, ["https://checkout.stripe.com/c/pay/cs_test_1"]);
  const asked = seen.find((request) => request.url === "/billing/checkout");
  assert.deepEqual([asked?.method, JSON.parse(asked?.body ?? "{}"), asked?.headers.authorization], ["POST", { plan: "run" }, "Bearer token"]);
  // The webhook told the backend: the next ask says so, and the watch stops.
  me = meIn("ACTIVE", "run");
  await until(() => told.at(-1)?.state === "ACTIVE");
  const asks = seen.filter((request) => request.url === "/me").length;
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(seen.filter((request) => request.url === "/me").length, asks, "no more asks once it changed");
  assert.ok(asks < 7, `${asks} asks of GET /me: the one before, then the watch's, stopped early`);
});

test("Switch asks for the other plan; Manage, Fix payment and Resubscribe open the customer portal; an account on the plan already is sent there by the checkout too", async () => {
  answers = [byPath({ "/billing/checkout": json(200, { url: "https://billing.stripe.com/p/session/test_1", opens: "portal" }), "/billing/portal": json(200, { url: "https://billing.stripe.com/p/session/test_2" }), "/me": json(200, meIn("ACTIVE")) })];
  const { upgrade, opened } = upgradeService([]);
  assert.match((await upgrade.start("switch", "pro")).message ?? "", /^Stripe's billing page opened in your browser/);
  assert.deepEqual(JSON.parse(seen.find((request) => request.url === "/billing/checkout")?.body ?? "{}"), { plan: "pro" });
  // Pro the other way: the interval asked for, and the portal's confirmation said.
  seen = [];
  assert.equal((await upgrade.start("switch", "pro", "year")).message, "Stripe's billing page opened in your browser. Confirm the move to yearly billing there, and it shows here within a minute.");
  assert.deepEqual(JSON.parse(seen.find((request) => request.url === "/billing/checkout")?.body ?? "{}"), { plan: "pro", interval: "year" });
  assert.match((await upgrade.start("switch", "pro", "month")).message ?? "", /Confirm the move to monthly billing there/);
  for (const action of ["manage", "fix-payment", "resubscribe"] as const) assert.match((await upgrade.start(action)).message ?? "", /^Stripe's billing page opened/);
  assert.deepEqual(opened, [...Array(3).fill("https://billing.stripe.com/p/session/test_1"), ...Array(3).fill("https://billing.stripe.com/p/session/test_2")]);
  assert.equal(seen.filter((request) => request.url === "/billing/portal" && request.method === "POST").length, 3);
});

test("Pro's Switch to the other interval asks GET /billing/switch what it comes to; no move to make, offline or an answer that isn't one, none", async () => {
  const quote = { interval: "year", priceCents: 69900, unusedCents: 13481, dueCents: 56419, creditCents: 0, renewsAt: "2027-10-28T02:07:35Z", at: "2026-10-28T02:07:35Z" };
  answers = [byPath({ "/billing/switch": json(200, quote) })];
  const { upgrade, opened } = upgradeService([]);
  assert.deepEqual(await upgrade.quote(), quote);
  const asked = seen.find((request) => request.url === "/billing/switch");
  assert.deepEqual([asked?.method, asked?.headers.authorization], ["GET", "Bearer token"]);
  for (const answer of [json(409, { error: "no_switch" }), json(500, { error: "internal_error" }), json(200, { ...quote, interval: "week" }), json(200, { ...quote, dueCents: -1 }), json(200, { ...quote, dueCents: 1.5 }), json(200, { ...quote, renewsAt: "soon" }), json(200, {})]) {
    answers = [byPath({ "/billing/switch": answer })];
    assert.equal(await upgradeService([]).upgrade.quote(), null);
  }
  assert.deepEqual(opened, [], "a quote opens nothing");
  const signedOut = new UpgradeService({ api: client(), signedIn: () => false, openUrl: async () => assert.fail("nothing opens"), subscription: new SubscriptionService(client(), new SignedIn()) });
  seen = [];
  assert.deepEqual([await signedOut.quote(), seen.length], [null, 0]);
  assert.equal(await new UpgradeService({ api: null, signedIn: () => true, openUrl: async () => undefined, subscription: new SubscriptionService(null, new SignedIn()) }).quote(), null);
});

test("a run that couldn't be paid for: Update card opens the portal; Confirm payment opens Stripe's page for the run, asking the backend nothing", async () => {
  answers = [byPath({ "/billing/portal": json(200, { url: "https://billing.stripe.com/p/session/test_2" }), "/me": json(200, meIn("ACTIVE", "run")) })];
  let page: string | null = "https://checkout.stripe.com/c/pay/cs_run_1";
  const { upgrade, opened } = upgradeService([], () => page);
  assert.deepEqual(await upgrade.start("update-card"), { open: true, message: "Stripe's billing page opened in your browser. Once your card is updated there, start the run again." });
  seen = [];
  assert.deepEqual(await upgrade.start("confirm-payment"), { open: true, message: "Stripe's page opened in your browser. Once you've confirmed the payment there, start the run again." });
  assert.deepEqual([opened, seen.length], [["https://billing.stripe.com/p/session/test_2", "https://checkout.stripe.com/c/pay/cs_run_1"], 0]);
  page = null;
  assert.deepEqual(await upgrade.start("confirm-payment"), { open: true, message: "There's no payment to confirm now. Start the run again." });
  assert.equal(opened.length, 2);
});

test("a billing button that couldn't open Stripe's page says why, in words, and opens nothing", async () => {
  const cases: Array<[Handler, RegExp]> = [
    [json(409, { error: "no_billing_account" }), /no subscription to manage yet/],
    [json(403, { error: "terms_required", current: "2026-10" }), /Accept the Terms of Service/],
    [json(403, { error: "account_disabled" }), /turned off/],
    [json(403, { error: "billing_exempt" }), /isn't billed/],
    [json(409, { error: "plan_too_small", plan: "run", maxDevices: 1, maxProfiles: null, devices: 2, profiles: 4 }), /^OneProfile Run allows 1 computer, and this account has 2\. Remove a computer from your account first, then switch\.$/],
    [json(409, { error: "plan_too_small", plan: "pro", maxDevices: 2, maxProfiles: 2, devices: 1, profiles: 3 }), /^OneProfile Pro allows 2 people's profiles, and this account has 3, so it stays on OneProfile Run, which allows any number\.$/],
    [json(500, { error: "internal_error" }), /couldn't be opened\. Try again/],
    [json(200, { url: "http://checkout.example.com/" }), /couldn't be opened/],
    [json(200, {}), /couldn't be opened/],
  ];
  for (const [answer, words] of cases) {
    answers = [byPath({ "/billing/portal": answer, "/me": json(200, meIn("ACTIVE")) })];
    const { upgrade, opened } = upgradeService([]);
    assert.match((await upgrade.start("manage")).message ?? "", words);
    assert.deepEqual(opened, []);
  }
  const signedOut = new UpgradeService({ api: client(), signedIn: () => false, openUrl: async () => assert.fail("nothing opens"), subscription: new SubscriptionService(client(), new SignedIn()) });
  assert.match((await signedOut.start("subscribe", "pro")).message ?? "", /Sign in/);
});
test("each service calls its route of docs/api-contract.md, signed in with the installation's id", async () => {
  const backend = backendWith(configured());
  Object.defineProperty(backend, "auth", { value: new SignedIn() });
  const id = backend.device.installationId();
  answers = [json(200, {})];
  await backend.device.register({ platform: "darwin", appVersion: "1.0.0" });
  await backend.device.list();
  await backend.device.remove("a b/c");
  await backend.session.lease();
  await backend.session.lease({ sessionId: "s-1" });
  await backend.session.release();
  await backend.sites.refresh();
  await backend.profiles.claim({ fingerprint: "fp", profile: "p" });
  await backend.runs.start({ runId: RUN, profileId: "p", kind: "site", siteId: "a", fingerprint: FP });
  assert.deepEqual(
    seen.map((r) => `${r.method} ${r.url} ${r.body}`),
    [
      'POST /devices/register {"platform":"darwin","appVersion":"1.0.0"}',
      "GET /devices ",
      "DELETE /devices/a%20b%2Fc ",
      "POST /sessions/lease {}",
      'POST /sessions/lease {"sessionId":"s-1"}',
      "DELETE /sessions/lease ",
      "GET /sites ",
      'POST /profiles/claim {"fingerprint":"fp","profile":"p"}',
      `POST /runs {"runId":"${RUN}","kind":"site","profile":"${backend.runs.profileCode("p")}","site":"${backend.runs.siteCode("p", "a")}","fingerprint":"${FP}"}`,
    ],
  );
  for (const request of seen) {
    assert.equal(request.headers.authorization, "Bearer token");
    assert.equal(request.headers["x-installation-id"], id);
    assert.equal(request.headers["x-machine-key"], MACHINE_KEY);
  }
});

test("signed out, no request names the installation or the computer", async () => {
  answers = [json(200, { status: "ok", environment: "dev", version: "0.1.0" })];
  await backendWith(configured()).status.check();
  assert.equal(seen[0]?.headers["x-installation-id"], undefined);
  assert.equal(seen[0]?.headers["x-machine-key"], undefined);
});

test("a computer whose machine id can't be read sends no machine key, and its requests go on", async () => {
  answers = [json(200, { userId: "u" })];
  const auth = new SignedIn();
  await client({ token: () => auth.accessToken(), machineKey: async () => null }).get("/me");
  assert.equal(seen[0]?.headers["x-machine-key"], undefined);
  assert.equal(seen[0]?.headers.authorization, "Bearer token");
});

test("without a backend, a service that needs one says so", async () => {
  const backend = backendWith({ state: "unconfigured", environment: "dev", reason: "no dev backend is deployed yet (config/backend.json)" });
  await assert.rejects(backend.device.list(), /No backend is configured/);
  await assert.rejects(backend.session.lease(), /No backend is configured/);
});

test("a run's profile and site go to the backend as codes, made with a key that never leaves this computer, kept in userData", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-run-key-"));
  try {
    const runs = new RunService(dir, null, { signedIn: () => true, plan: () => null });
    const code = runs.siteCode("profile-1", "chase-prequal");
    assert.match(code, /^[A-Za-z0-9_-]{22}$/);
    assert.equal(runs.siteCode("profile-1", "chase-prequal"), code, "the same profile's same site, the same code");
    assert.notEqual(runs.siteCode("profile-2", "chase-prequal"), code, "another profile's: another code");
    assert.notEqual(runs.siteCode("profile-1", "amex-prequal"), code);
    assert.ok(!code.toLowerCase().includes("chase"));
    const profile = runs.profileCode("profile-1");
    assert.match(profile, /^[A-Za-z0-9_-]{22}$/);
    assert.equal(runs.profileCode("profile-1"), profile);
    assert.ok(![code, runs.profileCode("profile-2")].includes(profile), "a profile's code is neither a site's nor another profile's");
    // Kept: another process of the same userData (a spool runner) makes the same codes; another computer's, others.
    assert.equal(new RunService(dir, null, { signedIn: () => true, plan: () => null }).siteCode("profile-1", "chase-prequal"), code);
    const kept = JSON.parse(readFileSync(path.join(dir, "run-key.json"), "utf8")) as { key: string };
    assert.match(kept.key, /^[A-Za-z0-9_-]{43}$/);
    if (process.platform !== "win32") assert.equal(statSync(path.join(dir, "run-key.json")).mode & 0o777, 0o600);
    const other = mkdtempSync(path.join(tmpdir(), "pq-run-key-"));
    assert.notEqual(new RunService(other, null, { signedIn: () => true, plan: () => null }).siteCode("profile-1", "chase-prequal"), code);
    rmSync(other, { recursive: true, force: true });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a run is said as it starts: its id, a YOLO start or a site alone, and its codes; a charged one has the card asked again, and says its first site", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-runs-"));
  try {
    let billed = 0;
    const runs = new RunService(dir, client({ token: async () => "token" }), { signedIn: () => true, plan: () => "run", billed: () => void billed++, wait: async () => undefined });
    const charged = { run: { id: RUN, charged: true, reason: "new_run", amountCents: 5000 }, usage: { runs: 0, centsPerRun: 5000 } };
    answers = [json(200, charged)];
    const started = await runs.start({ runId: RUN, profileId: "profile-1", kind: "yolo", fingerprint: FP });
    assert.deepEqual(started.answer, charged);
    assert.deepEqual([seen[0]?.method, seen[0]?.url, JSON.parse(seen[0]?.body ?? "{}")], ["POST", "/runs", { runId: RUN, kind: "yolo", profile: runs.profileCode("profile-1"), fingerprint: FP }]);
    assert.equal(billed, 1);
    // Its first site starting: said, and the card asked again for the month's runs.
    answers = [json(200, { run: { id: RUN, begun: true } })];
    await started.begin();
    assert.deepEqual([seen[1]?.method, seen[1]?.url, billed], ["POST", `/runs/${RUN}/begin`, 2]);
    answers = [json(200, { run: { id: RUN, charged: false, reason: "retry" }, usage: { runs: 1, centsPerRun: 5000 } })];
    const retry = await runs.start({ runId: RUN, profileId: "profile-1", kind: "site", siteId: "a", fingerprint: FP });
    assert.deepEqual(JSON.parse(seen[2]?.body ?? "{}"), { runId: RUN, kind: "site", profile: runs.profileCode("profile-1"), site: runs.siteCode("profile-1", "a"), fingerprint: FP });
    assert.equal(billed, 2, "a retry is charged nothing");
    // A retry's first site is said too (it begins the run it is part of), but a retry has nothing to refund.
    answers = [json(200, { run: { id: RUN, begun: true } })];
    await retry.begin();
    seen = [];
    await retry.failed(new Error("no"));
    assert.equal(seen.length, 0);
    // A run not charged (Pro's): nothing more is said of it.
    answers = [json(200, { run: { id: RUN, charged: false, reason: "not_charged" }, usage: null })];
    const pro = await runs.start({ runId: RUN, profileId: "profile-1", kind: "yolo", fingerprint: FP });
    seen = [];
    await pro.begin();
    await pro.failed("no");
    assert.equal(seen.length, 0);
    // Signed out, or no backend: nothing is said.
    assert.equal((await new RunService(dir, client(), { signedIn: () => false, plan: () => "run" }).start({ runId: RUN, profileId: "p", kind: "yolo", fingerprint: FP })).answer, null);
    assert.equal((await new RunService(dir, null, { signedIn: () => true, plan: () => "run", wait: async () => undefined }).start({ runId: RUN, profileId: "p", kind: "yolo", fingerprint: FP })).answer, null);
    assert.equal(seen.length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a sign-up on the free trial takes one of its sign-ups first, by the site's and profile's codes; refused, it says why in words", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-runs-"));
  try {
    let told = 0;
    const waits: number[] = [];
    const runs = new RunService(dir, client({ token: async () => "token" }), { signedIn: () => true, plan: () => "pro", billed: () => void told++, wait: async (ms) => void waits.push(ms) });
    answers = [json(200, { signup: { taken: true, reason: "new_site" }, trial: { signups: 30, signupsUsed: 1, signupsLeft: 29 } })];
    assert.equal(await runs.trialSignup("profile-1", "a", FP), null);
    assert.deepEqual([seen[0]?.method, seen[0]?.url, JSON.parse(seen[0]?.body ?? "{}")], ["POST", "/trial/signups", { profile: runs.profileCode("profile-1"), site: runs.siteCode("profile-1", "a"), fingerprint: FP }]);
    assert.equal(told, 1, "the card is asked again: one fewer left");
    answers = [json(200, { signup: { taken: false, reason: "taken_before" }, trial: { signups: 30, signupsUsed: 1, signupsLeft: 29 } })];
    assert.equal(await runs.trialSignup("profile-1", "a", FP), null, "a site taken before runs, taking none");
    answers = [json(200, { signup: { taken: false, reason: "not_trial" }, trial: null })];
    assert.equal(await runs.trialSignup("profile-1", "b", FP), null, "an account not on the trial runs as it would");
    assert.equal(told, 1);
    // Refused: why, the card asked again; a refusal isn't asked again, a failure that may pass is, with the same codes.
    seen = [];
    answers = [json(403, { error: "trial_signups_used", trial: { signups: 30, signupsUsed: 30, signupsLeft: 0 } })];
    assert.equal(await runs.trialSignup("profile-1", "c", FP), "You've used your free trial's 30 sign-ups. Choose a plan to keep signing up.");
    assert.deepEqual([seen.length, told], [1, 2]);
    seen = [];
    answers = [json(503, {}), json(503, {}), json(503, {})];
    assert.match((await runs.trialSignup("profile-1", "c", FP)) ?? "", /couldn't count this sign-up/);
    assert.equal(new Set(seen.map((request) => request.body)).size, 1);
    assert.equal(seen.length, 3);
    assert.deepEqual(waits, [1000, 2000], "a second more each time");
    // Too many requests at once passes: said again after a wait, and taken.
    seen = [];
    answers = [json(429, { message: "Too Many Requests" }), json(200, { signup: { taken: true, reason: "new_site" }, trial: { signups: 30, signupsUsed: 2, signupsLeft: 28 } })];
    assert.equal(await runs.trialSignup("profile-1", "d", FP), null);
    assert.equal(seen.length, 2);
    // Signed out, or no backend: nothing is asked.
    seen = [];
    assert.equal(await new RunService(dir, client(), { signedIn: () => false, plan: () => "pro" }).trialSignup("p", "a", FP), null);
    assert.equal(await new RunService(dir, null, { signedIn: () => true, plan: () => "pro" }).trialSignup("p", "a", FP), null);
    assert.equal(seen.length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("on OneProfile Run, a run the backend couldn't charge doesn't start, saying why; it is said again with the same id first; any other plan's goes on", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-runs-"));
  try {
    let plan: PlanView["plan"] = "run";
    const runs = new RunService(dir, client({ token: async () => "token" }), { signedIn: () => true, plan: () => plan, wait: async () => undefined });
    answers = [json(503, { error: "unavailable" }), json(502, {}), json(200, { run: { id: RUN, charged: true, reason: "new_run", amountCents: 5000 }, usage: { runs: 0, centsPerRun: 5000 } })];
    assert.equal((await runs.start({ runId: RUN, profileId: "p", kind: "yolo", fingerprint: FP })).answer?.run.charged, true, "answered at the third try");
    assert.deepEqual(new Set(seen.map((request) => request.body)).size, 1, "the same run each time");
    seen = [];
    answers = [json(500, { error: "internal_error" })];
    await assert.rejects(runs.start({ runId: RUN, profileId: "p", kind: "yolo", fingerprint: FP }), /^Error: This run didn't start: OneProfile's server couldn't take it, and OneProfile Run charges each run before it starts\. Try again in a moment\.$/);
    assert.equal(seen.length, 3);
    seen = [];
    answers = [json(403, { error: "account_expired", reason: "subscription_ended" })];
    await assert.rejects(runs.start({ runId: RUN, profileId: "p", kind: "yolo", fingerprint: FP }), /This run didn't start: your OneProfile plan has ended/);
    assert.equal(seen.length, 1, "a refusal isn't asked again");
    plan = "pro";
    assert.equal((await runs.start({ runId: RUN, profileId: "p", kind: "yolo", fingerprint: FP })).answer, null, "Pro's run goes on, as no run is gated by the account's state");
    plan = null;
    answers = [json(500, { error: "internal_error" })];
    assert.equal((await runs.start({ runId: RUN, profileId: "p", kind: "yolo", fingerprint: FP })).answer, null, "nor one whose plan isn't known");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a run, or a trial's sign-up, of a person the account didn't claim doesn't start on any plan; with no person claimed (the backend not reached), Run's doesn't and another plan's goes on unsaid", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-runs-"));
  try {
    let plan: PlanView["plan"] = "pro";
    const runs = new RunService(dir, client({ token: async () => "token" }), { signedIn: () => true, plan: () => plan, wait: async () => undefined });
    for (const which of ["pro", "run", null] as const) {
      plan = which;
      answers = [json(409, { error: "profile_not_claimed" })];
      seen = [];
      await assert.rejects(runs.start({ runId: RUN, profileId: "p", kind: "yolo", fingerprint: FP }), /^Error: This run didn't start: this profile is now a person your plan doesn't cover\./, String(which));
      assert.equal(seen.length, 1, "a refusal isn't asked again");
    }
    answers = [json(409, { error: "profile_not_claimed" })];
    assert.match((await runs.trialSignup("p", "a", FP)) ?? "", /^This sign-up didn't start: this profile is now a person your plan doesn't cover/);
    seen = [];
    plan = "run";
    await assert.rejects(runs.start({ runId: RUN, profileId: "p", kind: "yolo", fingerprint: null }), /This run didn't start: OneProfile's server couldn't be reached/);
    plan = "pro";
    assert.equal((await runs.start({ runId: RUN, profileId: "p", kind: "yolo", fingerprint: null })).answer, null);
    assert.match((await runs.trialSignup("p", "a", null)) ?? "", /couldn't be reached to count this sign-up/);
    assert.equal(seen.length, 0, "nothing said without a person");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a card refused, or none saved: the run doesn't start, and the Account card is told why, with Update card, until a run starts", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-runs-"));
  try {
    const runs = new RunService(dir, client({ token: async () => "token" }), { signedIn: () => true, plan: () => "run", wait: async () => undefined });
    const told: unknown[] = [];
    runs.onPayment((view) => told.push(view));
    answers = [json(402, { error: "payment_declined", code: "insufficient_funds", declineMessage: "Your card has insufficient funds." })];
    await assert.rejects(runs.start({ runId: RUN, profileId: "p", kind: "yolo", fingerprint: FP }), /^Error: This run didn't start\. Your card has insufficient funds, so nothing was charged\. Update your card, then start the run again\.$/);
    assert.equal(seen.length, 1, "a refusal isn't asked again");
    assert.deepEqual(runs.payment(), { kind: "declined", title: "Card declined", text: "Your card has insufficient funds, so nothing was charged. Update your card, then start the run again.", action: "update-card" });
    answers = [json(402, { error: "payment_method_missing" })];
    await assert.rejects(runs.start({ runId: OTHER_RUN, profileId: "p", kind: "yolo", fingerprint: FP }), /There's no card on your account for OneProfile Run, which charges each run as it starts/);
    assert.equal(runs.payment()?.kind, "no-card");
    // A run settled already (refunded): it doesn't start, and isn't a payment problem.
    answers = [json(409, { error: "run_refunded", reason: "start_failed" })];
    await assert.rejects(runs.start({ runId: RUN, profileId: "p", kind: "yolo", fingerprint: FP }), /refunded or never taken\. Start it again\./);
    // Card updated, the next run charged: the problem is gone.
    answers = [json(200, { run: { id: OTHER_RUN, charged: true, reason: "new_run", amountCents: 5000 }, usage: { runs: 0, centsPerRun: 5000 } })];
    await runs.start({ runId: OTHER_RUN, profileId: "p", kind: "yolo", fingerprint: FP });
    assert.equal(runs.payment(), null);
    assert.deepEqual(told.map((view) => (view as { kind?: string } | null)?.kind ?? null), ["declined", "no-card", null]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a card whose bank asks to confirm the payment: Stripe's page for it, and the same run started again keeps its id, so the payment confirmed is its charge", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-runs-"));
  try {
    const runs = new RunService(dir, client({ token: async () => "token" }), { signedIn: () => true, plan: () => "run", wait: async () => undefined });
    answers = [json(402, { error: "payment_needs_authentication", url: "https://checkout.stripe.com/c/pay/cs_run_1", expiresAt: "2026-10-14T13:00:00Z" })];
    await assert.rejects(runs.start({ runId: RUN, profileId: "p", kind: "yolo", fingerprint: FP }), /^Error: This run didn't start\. Your card's bank asks you to confirm this payment\./);
    assert.deepEqual([runs.payment()?.action, runs.confirmationUrl()], ["confirm-payment", "https://checkout.stripe.com/c/pay/cs_run_1"]);
    // Another profile's run, or a site alone: runs of their own, with their own ids.
    answers = [json(200, { run: { id: OTHER_RUN, charged: false, reason: "not_charged" }, usage: null })];
    await runs.start({ runId: OTHER_RUN, profileId: "q", kind: "yolo", fingerprint: FP });
    assert.equal(JSON.parse(seen.at(-1)?.body ?? "{}").runId, OTHER_RUN);
    assert.equal(runs.confirmationUrl(), null, "a run started: the page is forgotten");
    // Asked again, then confirmed, the same profile's YOLO started again: the run whose payment was confirmed.
    answers = [json(402, { error: "payment_needs_authentication", url: "https://checkout.stripe.com/c/pay/cs_run_2" })];
    await assert.rejects(runs.start({ runId: RUN, profileId: "p", kind: "yolo", fingerprint: FP }));
    answers = [json(200, { run: { id: RUN, charged: true, reason: "new_run", amountCents: 5000 }, usage: { runs: 0, centsPerRun: 5000 } })];
    await runs.start({ runId: OTHER_RUN, profileId: "p", kind: "yolo", fingerprint: FP });
    assert.equal(JSON.parse(seen.at(-1)?.body ?? "{}").runId, RUN);
    assert.deepEqual([runs.payment(), runs.confirmationUrl()], [null, null]);
    // Signed out: forgotten.
    answers = [json(402, { error: "payment_needs_authentication", url: "https://checkout.stripe.com/c/pay/cs_run_3" })];
    await assert.rejects(runs.start({ runId: RUN, profileId: "p", kind: "yolo", fingerprint: FP }));
    runs.reset();
    assert.deepEqual([runs.payment(), runs.confirmationUrl()], [null, null]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a charged run's first site waits on the backend: refunded meanwhile, or not reached, it stops; one that failed to start is refunded with why", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-runs-"));
  try {
    const runs = new RunService(dir, client({ token: async () => "token" }), { signedIn: () => true, plan: () => "run", wait: async () => undefined });
    const start = async () => {
      answers = [json(200, { run: { id: RUN, charged: true, reason: "new_run", amountCents: 5000 }, usage: { runs: 0, centsPerRun: 5000 } })];
      return runs.start({ runId: RUN, profileId: "p", kind: "yolo", fingerprint: FP });
    };
    let started = await start();
    answers = [json(409, { error: "run_refunded", reason: "never_began" })];
    await assert.rejects(started.begin(), /^Error: This run stopped before its first site: its payment was refunded, as it hadn't started\. Start it again\.$/);
    started = await start();
    seen = [];
    answers = [json(503, {}), json(503, {}), json(503, {})];
    await assert.rejects(started.begin(), / Start it again\. Within 24 hours it starts without another charge\. A run whose first site never starts is refunded\.$/);
    assert.equal(seen.length, 3, "said again, the same run");
    started = await start();
    seen = [];
    answers = [json(200, { run: { id: RUN, refunded: true, reason: "start_failed" } })];
    await started.failed(new Error(`The site panel\n couldn't open ${"x".repeat(300)}`));
    assert.deepEqual([seen[0]?.url, JSON.parse(seen[0]?.body ?? "{}")], [`/runs/${RUN}/refund`, { reason: "start_failed", detail: `The site panel couldn't open ${"x".repeat(171)}` }]);
    // Not heard: nothing thrown, as the backend's sweep refunds it within the day.
    answers = [json(503, {}), json(503, {}), json(503, {})];
    await started.failed("no");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
