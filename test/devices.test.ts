// This computer as one of the OneProfile account's devices (src/main/api/deviceService.ts), against
// a local HTTP server standing in for the backend's device routes: registering at the card's ask,
// the emailed code, the plan's limit, removing a computer, the refusals in the user's words, and a
// removed computer signed out here at its next request, whichever service made it.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, test } from "node:test";
import { ApiClient, ApiError } from "../src/main/api/apiClient";
import { AuthService } from "../src/main/api/authService";
import { Backend } from "../src/main/api/backend";
import type { BackendConfig } from "../src/main/api/config";
import { DeviceService, UNKNOWN_DEVICES } from "../src/main/api/deviceService";
import { SubscriptionService } from "../src/main/api/subscriptionService";

type Handler = (req: IncomingMessage, res: ServerResponse, body: string) => void;
let answers: Handler[] = [];
let seen: Array<{ method: string; url: string; body: string; headers: IncomingMessage["headers"] }> = [];
let server: Server;
let base = "";
const json = (status: number, value: unknown): Handler => (_req, res) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(value));
};

beforeEach(async () => {
  answers = [];
  seen = [];
  server = createServer((req, res) => {
    const request = { method: req.method ?? "", url: req.url ?? "", body: "", headers: req.headers };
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

let dirs: string[] = [];
const userData = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-devices-"));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs = [];
});

const MAC = { installationId: "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b", status: "ACTIVE", label: "Sam's MacBook Pro", platform: "darwin", lastSeenAt: "2026-10-12T09:00:00Z", current: false };
const PC = { installationId: "1c6b5f8e-4d2e-4f3a-8b9c-8d7e6f5a4b3c", status: "PENDING", label: "SAMS-PC", platform: "win32", lastSeenAt: "2026-10-14T09:00:00Z", current: true };
const LIMITS = { maxDevices: 2, used: 2, swapsPer30Days: 2, swapsLeft: 1, nextSwapAt: null };

/** The device service of a signed-in computer named "Sam's Mac", against the stand-in. */
function devices(signedIn = true) {
  const api = new ApiClient({ baseUrl: base, token: async () => "token", retryDelayMs: 1 });
  return new DeviceService(userData(), api, { signedIn: () => signedIn, appVersion: "1.4.0", platform: "darwin", label: async () => "Sam's Mac" });
}

/** What `promise` rejects with, in words. */
async function refusal(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
  assert.fail("it should have been refused");
}

test("signed out, nothing is asked", async () => {
  assert.deepEqual(await devices(false).current(), UNKNOWN_DEVICES);
  assert.equal(seen.length, 0);
});

test("a new computer registers with its platform, the app's version and its name, and waits on the code emailed to the account", async () => {
  answers = [json(202, { device: { installationId: PC.installationId, status: "PENDING" }, codeSentTo: "s•••@example.com" }), json(200, { devices: [MAC, PC], limits: LIMITS })];
  const view = await devices().current();
  assert.deepEqual(JSON.parse(seen[0]?.body ?? ""), { platform: "darwin", appVersion: "1.4.0", label: "Sam's Mac" });
  assert.deepEqual([seen[0]?.method, seen[0]?.url, seen[1]?.method, seen[1]?.url], ["POST", "/devices/register", "GET", "/devices"]);
  assert.deepEqual(view, {
    state: "code",
    sentTo: "s•••@example.com",
    codeNotSent: false,
    devices: [
      { installationId: MAC.installationId, label: "Sam's MacBook Pro", platform: "darwin", status: "ACTIVE", current: false, lastSeenAt: "2026-10-12T09:00:00Z" },
      { installationId: PC.installationId, label: "SAMS-PC", platform: "win32", status: "PENDING", current: true, lastSeenAt: "2026-10-14T09:00:00Z" },
    ],
    limits: LIMITS,
    problem: null,
    notice: null,
  });
});

test("the card's asks at once are one registration", async () => {
  answers = [json(200, { device: { status: "ACTIVE" } }), json(200, { devices: [MAC], limits: LIMITS })];
  const service = devices();
  const [first, second] = await Promise.all([service.current(), service.current()]);
  assert.equal(first, second);
  assert.equal(seen.filter((request) => request.method === "POST").length, 1);
});

test("each answer of the registration, for the card: active, the plan's limit, not now, and offline", async () => {
  answers = [json(200, { device: { status: "ACTIVE" } }), json(200, { devices: [{ ...MAC, current: true }], limits: LIMITS })];
  assert.equal((await devices().current()).state, "active");
  answers = [json(409, { error: "device_limit_reached", maxDevices: 1 }), json(200, { devices: [MAC], limits: { ...LIMITS, maxDevices: 1, used: 1 } })];
  seen = [];
  const limit = await devices().current();
  assert.deepEqual([limit.state, limit.devices.length, limit.limits?.maxDevices], ["limit", 1, 1]);
  for (const error of ["terms_required", "account_expired", "account_disabled"]) {
    answers = [json(403, { error })];
    assert.equal((await devices().current()).state, "unavailable", error);
  }
  answers = [json(403, { error: "review_required" })];
  assert.equal((await devices().current()).state, "review", "unusual use: verified again with an emailed code");
  answers = [json(503, { message: "Service Unavailable" })];
  const offline = await devices().current();
  assert.equal(offline.state, "unknown");
  assert.match(offline.problem ?? "", /couldn't be reached/);
});

test("the emailed code adds the computer; a wrong, expired or exhausted one is refused in words", async () => {
  const service = devices();
  assert.match(await refusal(service.verify("12 34")), /Enter the 6-digit code/);
  assert.equal(seen.length, 0, "nothing is sent for a code that can't be one");
  answers = [json(400, { error: "code_invalid", attemptsLeft: 3 })];
  assert.equal(await refusal(service.verify("123456")), "That code isn't right. 3 tries left.");
  answers = [json(400, { error: "code_invalid", attemptsLeft: 1 })];
  assert.equal(await refusal(service.verify("123456")), "That code isn't right. 1 try left.");
  answers = [json(400, { error: "code_invalid", attemptsLeft: 0 })];
  assert.match(await refusal(service.verify("123456")), /last try/);
  answers = [json(410, { error: "code_expired" })];
  assert.equal(await refusal(service.verify("123456")), "That code has expired. Send a new one.");
  answers = [json(429, { error: "code_attempts_exceeded" })];
  assert.equal(await refusal(service.verify("123456")), "Too many wrong codes. Send a new one.");
  seen = [];
  answers = [json(200, { device: { status: "ACTIVE" } }), json(200, { devices: [{ ...PC, status: "ACTIVE" }], limits: LIMITS })];
  const added = await service.verify(" 481 503 ");
  assert.deepEqual(JSON.parse(seen[0]?.body ?? "").code, "481503");
  assert.deepEqual([added.state, added.notice], ["active", "This computer is added to your account."]);
});

test("a new code is asked for with resend, and too soon is refused with when it can be", async () => {
  const service = devices();
  answers = [json(202, { device: { status: "PENDING" }, codeSentTo: "s•••@example.com" })];
  const resent = await service.resend();
  assert.equal(JSON.parse(seen[0]?.body ?? "").resend, true);
  assert.deepEqual([resent.state, resent.notice], ["code", "A new code is on its way."]);
  answers = [json(429, { error: "code_rate_limited", retryAt: new Date(Date.now() + 60_000).toISOString() })];
  assert.match(await refusal(service.resend()), /^Wait until .+ to ask for another code\.$/);
});

test("a code that couldn't be emailed says why in words, with no code to enter, and asking again sends one at once", async () => {
  const service = devices();
  answers = [json(503, { error: "code_not_sent", reason: "address_unverified", message: "words" }), json(200, { devices: [PC], limits: LIMITS })];
  const first = await service.current();
  assert.deepEqual([first.state, first.codeNotSent, first.sentTo, first.devices.length], ["code", true, null, 1]);
  assert.match(first.problem ?? "", /^We couldn't email your code: this test version of OneProfile can only email addresses approved for it, and yours isn't yet\. Open the link in the email from Amazon Web Services/);
  // Asked again and still not sent: the view says so, rather than a refusal, with the reason's words.
  answers = [json(503, { error: "code_not_sent", reason: "busy" })];
  const busy = await service.resend();
  assert.deepEqual([busy.state, busy.codeNotSent, busy.problem, busy.notice], ["code", true, "We couldn't email your code: the email service is busy. Try again in a few minutes.", null]);
  answers = [json(503, { error: "code_not_sent" })];
  assert.equal((await service.resend()).problem, "We couldn't email your code just now. Try again in a few minutes.", "a reason the app doesn't know");
  // Sent: the code's field, and no problem left.
  answers = [json(202, { device: { status: "PENDING" }, codeSentTo: "s•••@example.com" })];
  const sent = await service.resend();
  assert.deepEqual([sent.state, sent.codeNotSent, sent.sentTo, sent.problem, sent.notice], ["code", false, "s•••@example.com", null, "Your code is on its way."]);
  assert.deepEqual(seen.filter((request) => request.method === "POST").map((request) => JSON.parse(request.body).resend), [undefined, true, true, true]);
});

test("removing a computer refused for the limit registers this one again; past the plan's removals, it is refused with the day the next frees up", async () => {
  const service = devices();
  answers = [json(409, { error: "device_limit_reached", maxDevices: 1 }), json(200, { devices: [MAC], limits: { ...LIMITS, maxDevices: 1, used: 1 } })];
  await service.current();
  seen = [];
  answers = [json(409, { error: "swap_limit_reached", nextSwapAt: "2026-11-13T12:00:00Z" })];
  assert.match(await refusal(service.removeComputer(MAC.installationId)), /^You've removed 2 computers in the last 30 days, the most your plan allows\. You can remove another on Nov 1[34]\.$/);
  seen = [];
  answers = [
    json(200, { device: { installationId: MAC.installationId, status: "REMOVED" }, swapsLeft: 0 }),
    json(202, { device: { status: "PENDING" }, codeSentTo: "s•••@example.com" }),
    json(200, { devices: [PC], limits: { ...LIMITS, maxDevices: 1, used: 1, swapsLeft: 0 } }),
  ];
  const next = await service.removeComputer(MAC.installationId);
  assert.deepEqual(seen.map((request) => `${request.method} ${request.url}`), [`DELETE /devices/${MAC.installationId}`, "POST /devices/register", "GET /devices"]);
  assert.deepEqual([next.state, next.notice], ["code", "Removed Sam's MacBook Pro. It's signed out of OneProfile."]);
});

test("the backend's error fields are kept with its refusal, never its message: plain values, and objects of them (a session's heldBy)", async () => {
  answers = [json(400, { error: "code_invalid", attemptsLeft: 2, message: "words", heldBy: { label: "Mac", since: "2026-10-14T00:00:00Z", deeper: { no: 1 }, list: [1] }, list: ["no"] })];
  const err = await new ApiClient({ baseUrl: base }).post("/devices/register", {}).catch((e: unknown) => e);
  assert.ok(err instanceof ApiError);
  assert.equal(err.code, "code_invalid");
  assert.deepEqual(err.details, { attemptsLeft: 2, heldBy: { label: "Mac", since: "2026-10-14T00:00:00Z" } });
});

const configured = (): BackendConfig => ({ state: "configured", environment: "dev", apiUrl: base, region: "us-east-1", userPoolId: "us-east-1_Example1", userPoolClientId: "abcdefghijklmnopqrstuvwxyz" });
const vault = { encrypt: (text: string) => Buffer.from(`sealed:${text}`), decrypt: (data: Buffer) => data.toString().replace(/^sealed:/, "") };

/** An AuthService that is signed in, with "token", and counts the times it was told this computer was removed. */
class SignedIn extends AuthService {
  removed = 0;
  constructor() {
    super({ config: configured(), file: path.join(tmpdir(), "pq-unused-auth.json"), vault });
  }
  override signedIn(): boolean {
    return true;
  }
  override async accessToken(): Promise<string | null> {
    return "token";
  }
  override removedHere(): void {
    this.removed++;
  }
}

test("an answer saying this computer was removed signs it out here, whichever service asked; others don't", async () => {
  const backend = new Backend({ userData: userData(), vault, appVersion: "1.4.0", config: configured(), machineKey: async () => null, computerName: async () => "Mac" });
  const auth = new SignedIn();
  Object.defineProperty(backend, "auth", { value: auth });
  answers = [json(403, { error: "device_removed" })];
  await assert.rejects(backend.profiles.claim("f".repeat(43)));
  assert.equal(auth.removed, 1);
  answers = [json(200, { userId: "u", device: { status: "REMOVED", swapsLeft: 1 } })];
  await backend.api?.get("/me");
  assert.equal(auth.removed, 2);
  answers = [json(200, { userId: "u", device: { status: "ACTIVE", swapsLeft: 1 } })];
  await backend.api?.get("/me");
  answers = [json(403, { error: "device_pending" })];
  await assert.rejects(backend.profiles.claim("f".repeat(43)));
  assert.equal(auth.removed, 2);
  await backend.device.current();
});

test("a request refused for the account asks the backend again what it is, for the card; the device routes' own refusals are theirs", async () => {
  const backend = new Backend({ userData: userData(), vault, appVersion: "1.4.0", config: configured(), machineKey: async () => null, computerName: async () => "Mac" });
  let termsAsked = 0;
  const auth = new (class extends SignedIn {
    override termsRefused(): void {
      termsAsked++;
    }
  })();
  Object.defineProperty(backend, "auth", { value: auth });
  Object.defineProperty(backend, "subscription", { value: new SubscriptionService(backend.api, auth) });
  const told: string[] = [];
  backend.subscription.onChange((view) => told.push(`${view.state} ${view.reason}`));
  const route = (req: IncomingMessage, res: ServerResponse, refusal: string) =>
    req.url === "/me"
      ? json(200, { userId: "u", account: { state: "EXPIRED", plan: "pro", access: { allowed: false, reason: "trial_ended" }, trial: null, subscription: null } })(req, res, "")
      : req.url === "/devices/register"
        ? json(403, { error: "review_required" })(req, res, "")
        : json(403, { error: refusal })(req, res, "");
  answers = [(req, res) => route(req, res, "account_expired")];
  await assert.rejects(backend.profiles.claim("f".repeat(43)));
  await backend.subscription.refresh();
  assert.deepEqual(told, ["EXPIRED trial_ended"]);
  assert.deepEqual(seen.map((r) => `${r.method} ${r.url}`), ["POST /profiles/claim", "GET /me"]);

  seen = [];
  answers = [(req, res) => route(req, res, "terms_required")];
  await assert.rejects(backend.profiles.claim("f".repeat(43)));
  await backend.subscription.refresh();
  assert.equal(termsAsked, 1, "the terms are asked for again");

  // Unusual use: this computer is registered again, which the backend answers with the review.
  seen = [];
  answers = [(req, res) => route(req, res, "review_required")];
  await assert.rejects(backend.profiles.claim("f".repeat(43)));
  assert.equal((await backend.device.current()).state, "review");
  assert.deepEqual(seen.map((r) => `${r.method} ${r.url}`), ["POST /profiles/claim", "POST /devices/register"], "the registration's own refusal asks nothing more");
});
