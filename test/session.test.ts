// The account's one session at a time, as the app holds it (src/main/api/sessionService.ts), against
// a local HTTP server standing in for POST and DELETE /sessions/lease: taken once this computer is
// one of the account's, renewed on the backend's schedule, kept through a moment offline, another
// computer's said with which it is, the emailed code that moves it here, the computer that lost it
// told at its next request on any route, a route that needs it having it taken, and given up.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, test } from "node:test";
import { ApiClient } from "../src/main/api/apiClient";
import { AuthService } from "../src/main/api/authService";
import { Backend } from "../src/main/api/backend";
import type { BackendConfig } from "../src/main/api/config";
import { BACK_HERE, NO_SESSION, SessionService } from "../src/main/api/sessionService";

type Reply = { status: number; body?: unknown };
/** What the stand-in answers each route with: a function of the request's body, by "METHOD /path". */
let routes: Record<string, (body: Record<string, unknown>) => Reply> = {};
let seen: Array<{ route: string; body: string }> = [];
let server: Server;
let base = "";

beforeEach(async () => {
  routes = {};
  seen = [];
  server = createServer((req: IncomingMessage, res: ServerResponse) => {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", () => {
      const route = `${req.method} ${req.url}`;
      seen.push({ route, body });
      const reply = routes[route]?.(body ? (JSON.parse(body) as Record<string, unknown>) : {}) ?? { status: 500, body: { error: "no_answer" } };
      res.writeHead(reply.status, { "content-type": "application/json" });
      res.end(reply.body === undefined ? "" : JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const SESSION = "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a";
const leased = (sessionId = SESSION): Reply => ({ status: 200, body: { session: { sessionId, leaseUntil: "2026-10-14T12:05:00Z", renewEverySeconds: 120 } } });
const HELD_BY = { label: "SAMS-WORK-PC", platform: "win32", since: "2026-10-14T10:00:00Z", lastSeenAt: "2026-10-14T11:59:00Z" };
const VIEW_HELD_BY = { label: "SAMS-WORK-PC", platform: "win32", since: "2026-10-14T10:00:00Z", lastSeenAt: "2026-10-14T11:59:00Z" };

/** A session service on the stand-in, signed in (or not), its timers kept for the test to run. */
function service(signedIn = true) {
  const timers: Array<{ ms: number; work: () => void; cancelled: boolean }> = [];
  const api = new ApiClient({ baseUrl: base, token: async () => "token", retryDelayMs: 1 });
  const session = new SessionService(api, {
    signedIn: () => signedIn,
    schedule: (work, ms) => {
      const timer = { ms, work, cancelled: false };
      timers.push(timer);
      return { cancel: () => void (timer.cancelled = true) };
    },
  });
  const pending = () => timers.filter((timer) => !timer.cancelled);
  /** Runs the one renewal waiting, as its time came, and waits for its answer (the ask it began, which take() shares). */
  const tick = async () => {
    const [next] = pending();
    assert.ok(next, "a renewal is waiting");
    next.cancelled = true;
    next.work();
    await session.take();
  };
  return { session, timers, pending, tick };
}

test("signed out, nothing is asked", async () => {
  const { session } = service(false);
  assert.deepEqual(await session.take(), NO_SESSION);
  assert.equal(seen.length, 0);
});

test("the session is taken, renewed every renewEverySeconds with its holding, and taken just once while nothing changes", async () => {
  const { session, pending, tick } = service();
  routes["POST /sessions/lease"] = () => leased();
  const view = await session.start();
  assert.deepEqual(view, { ...NO_SESSION, state: "held" });
  assert.deepEqual(seen.map((r) => [r.route, r.body]), [["POST /sessions/lease", "{}"]]);
  assert.deepEqual(pending().map((timer) => timer.ms), [120_000]);
  assert.ok(session.holds());
  // Asked again as the card shows the computer active: held already, nothing is sent.
  await session.start();
  assert.equal(seen.length, 1);
  await tick();
  assert.deepEqual(seen.map((r) => r.body), ["{}", JSON.stringify({ sessionId: SESSION })]);
  assert.deepEqual(pending().map((timer) => timer.ms), [120_000]);
});

test("offline, a session held here stays held and is asked again in 30 seconds; the backend's 5 minutes decide", async () => {
  const { session, pending, tick } = service();
  routes["POST /sessions/lease"] = () => leased();
  await session.take();
  routes["POST /sessions/lease"] = () => ({ status: 503, body: { message: "Service Unavailable" } });
  await tick();
  assert.equal(session.current().state, "held");
  assert.deepEqual(pending().map((timer) => timer.ms), [30_000]);
  routes["POST /sessions/lease"] = () => leased();
  await tick();
  assert.deepEqual(pending().map((timer) => timer.ms), [120_000]);
});

test("another computer has it: which one, and the in-use screen, until Cancel; asked again at most once a minute", async () => {
  const { session, pending } = service();
  routes["POST /sessions/lease"] = () => ({ status: 409, body: { error: "session_in_use", heldBy: HELD_BY } });
  const changes: string[] = [];
  session.onChange((view) => changes.push(`${view.state}${view.screen ? "+screen" : ""}`));
  const view = await session.take();
  assert.deepEqual(view, { ...NO_SESSION, state: "elsewhere", heldBy: VIEW_HELD_BY, screen: true });
  assert.equal(pending().length, 0, "nothing is renewed");
  assert.deepEqual(session.dismiss().screen, false);
  // Still elsewhere when asked again: the screen stays closed, as the user closed it for the same.
  session.retry();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(seen.length, 1, "not again within the minute");
  assert.deepEqual(session.show().screen, true);
  assert.deepEqual(changes, ["elsewhere+screen", "elsewhere", "elsewhere+screen"]);
  // The other computer quit: the next ask takes it, and says so.
  routes["POST /sessions/lease"] = () => leased();
  assert.deepEqual(await session.take(), { ...NO_SESSION, state: "held", notice: BACK_HERE });
});

test("a takeover asked for before anything was known says another computer has the session, which the answer names", async () => {
  const { session } = service();
  routes["POST /sessions/lease"] = () => ({ status: 202, body: { takeOver: { codeSentTo: "s•••@example.com", codeExpiresAt: "2026-10-14T12:10:00Z" }, heldBy: HELD_BY } });
  const view = await session.takeOver();
  assert.deepEqual([view.state, view.heldBy?.label, view.code?.sentTo], ["elsewhere", "SAMS-WORK-PC", "s•••@example.com"]);
});

test("Use it here instead: the code is emailed, then entered, and the session is here at once; refusals are in words", async () => {
  const { session } = service();
  routes["POST /sessions/lease"] = (body) => {
    if (!body.takeOver) return { status: 409, body: { error: "session_in_use", heldBy: HELD_BY } };
    if (body.code === "111111") return { status: 400, body: { error: "code_invalid", attemptsLeft: 4 } };
    if (body.code === "222222") return { status: 410, body: { error: "code_expired" } };
    if (body.code) return leased("9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d");
    if (body.resend) return { status: 429, body: { error: "code_rate_limited", retryAt: "2026-10-14T12:01:00Z" } };
    return { status: 202, body: { takeOver: { codeSentTo: "s•••@example.com", codeExpiresAt: "2026-10-14T12:10:00Z" }, heldBy: HELD_BY } };
  };
  await session.take();
  const asked = await session.takeOver();
  assert.deepEqual(asked, { ...NO_SESSION, state: "elsewhere", heldBy: VIEW_HELD_BY, code: { sentTo: "s•••@example.com", expiresAt: "2026-10-14T12:10:00Z" }, screen: true });
  assert.equal(seen.at(-1)?.body, JSON.stringify({ takeOver: true }));
  await assert.rejects(session.resendCode(), /^Error: Wait until .+ to ask for another code\.$/);
  await assert.rejects(session.confirm("12"), /Enter the 6-digit code from the email\./);
  await assert.rejects(session.confirm("111111"), /That code isn't right\. 4 tries left\./);
  await assert.rejects(session.confirm("222222"), /That code has expired\. Send a new one\./);
  const moved = await session.confirm("333 333");
  assert.deepEqual(moved, { ...NO_SESSION, state: "held", notice: BACK_HERE });
  assert.equal(seen.at(-1)?.body, JSON.stringify({ takeOver: true, code: "333333" }));
  assert.ok(session.holds());
});

test("a takeover code that couldn't be emailed is refused with why, in words, and asking again isn't held back", async () => {
  const { session } = service();
  let sendable = false;
  routes["POST /sessions/lease"] = (body) => {
    if (!body.takeOver) return { status: 409, body: { error: "session_in_use", heldBy: HELD_BY } };
    if (!sendable) return { status: 503, body: { error: "code_not_sent", reason: "address_unverified" } };
    return { status: 202, body: { takeOver: { codeSentTo: "s•••@example.com", codeExpiresAt: "2026-10-14T12:10:00Z" }, heldBy: HELD_BY } };
  };
  await session.take();
  await assert.rejects(session.takeOver(), /^Error: We couldn't email your code: this test version of OneProfile can only email addresses approved for it/);
  sendable = true;
  assert.deepEqual((await session.takeOver()).code, { sentTo: "s•••@example.com", expiresAt: "2026-10-14T12:10:00Z" });
});

test("the computer the session was taken from is told at its next renewal, or its next request on any route, which says by which", async () => {
  const { session, pending, tick } = service();
  routes["POST /sessions/lease"] = () => leased();
  await session.take();
  routes["POST /sessions/lease"] = () => ({ status: 409, body: { error: "session_taken_over", takenBy: { label: "Sam's MacBook Pro", platform: "darwin", at: "2026-10-14T12:01:00Z" } } });
  await tick();
  assert.deepEqual(session.current(), { ...NO_SESSION, state: "taken-over", heldBy: { label: "Sam's MacBook Pro", platform: "darwin", since: "2026-10-14T12:01:00Z", lastSeenAt: null }, screen: true });
  assert.equal(pending().length, 0);
  assert.equal(session.holds(), false);

  // Any other route's answer says the same.
  const other = service();
  routes["POST /sessions/lease"] = () => leased();
  await other.session.take();
  other.session.observe({ path: "/profiles/claim", status: 409, code: "session_taken_over", details: { takenBy: { label: "Den iMac", platform: "darwin", at: "2026-10-14T12:02:00Z" } } });
  assert.deepEqual([other.session.current().state, other.session.current().heldBy?.label], ["taken-over", "Den iMac"]);
  other.session.observe({ path: "/profiles/claim", status: 403, code: "device_pending" });
  assert.equal(other.session.current().state, "taken-over");
});

test("a route that needs the session has it taken, and is asked once more: a process that never took it shares the installation's", async () => {
  const userData = mkdtempSync(path.join(tmpdir(), "pq-session-"));
  dirs.push(userData);
  const config: BackendConfig = { state: "configured", environment: "dev", apiUrl: base, region: "us-east-1", userPoolId: "us-east-1_Example1", userPoolClientId: "abcdefghijklmnopqrstuvwxyz" };
  const vault = { encrypt: (text: string) => Buffer.from(text), decrypt: (data: Buffer) => data.toString() };
  const backend = new Backend({ userData, vault, appVersion: "1.4.0", config, machineKey: async () => null });
  class SignedIn extends AuthService {
    constructor() {
      super({ config, file: path.join(userData, "auth.json"), vault });
    }
    override signedIn(): boolean {
      return true;
    }
    override async accessToken(): Promise<string | null> {
      return "token";
    }
  }
  Object.defineProperty(backend, "auth", { value: new SignedIn() });
  let claims = 0;
  routes["POST /profiles/claim"] = () => (++claims === 1 ? { status: 403, body: { error: "session_required" } } : { status: 200, body: { profile: { new: true }, profiles: { used: 1, max: 2 } } });
  routes["POST /sessions/lease"] = () => leased();
  const answer = await backend.profiles.claim("f".repeat(43));
  assert.deepEqual(answer, { profile: { new: true }, profiles: { used: 1, max: 2 } });
  assert.deepEqual(seen.map((r) => r.route), ["POST /profiles/claim", "POST /sessions/lease", "POST /profiles/claim"]);
  assert.equal(backend.session.current().state, "held");
  // Held elsewhere: the route's refusal stands, and the session says which computer has it.
  claims = 0;
  routes["POST /sessions/lease"] = () => ({ status: 409, body: { error: "session_in_use", heldBy: HELD_BY } });
  backend.session.reset();
  await assert.rejects(backend.profiles.claim("f".repeat(43)), /session_required/);
  assert.equal(backend.session.current().state, "elsewhere");
  // And an answer of session_taken_over from a route is the session's to hear.
  routes["POST /profiles/claim"] = () => ({ status: 409, body: { error: "session_taken_over", takenBy: { label: "Den iMac", at: "2026-10-14T12:02:00Z" } } });
  await assert.rejects(backend.profiles.claim("f".repeat(43)));
  assert.deepEqual([backend.session.current().state, backend.session.current().heldBy?.label], ["taken-over", "Den iMac"]);
});

test("the session is given up as the app quits or signs out, within a few seconds, and only by the process that holds it", async () => {
  const { session, pending } = service();
  routes["DELETE /sessions/lease"] = () => ({ status: 204 });
  await session.end();
  assert.equal(seen.length, 0, "nothing held, nothing given up");
  routes["POST /sessions/lease"] = () => leased();
  await session.take();
  await session.end();
  assert.deepEqual(seen.map((r) => r.route), ["POST /sessions/lease", "DELETE /sessions/lease"]);
  assert.deepEqual(session.current(), NO_SESSION);
  assert.equal(pending().length, 0);
  // Offline as it quits: it quits all the same.
  await session.take();
  routes["DELETE /sessions/lease"] = () => ({ status: 503, body: {} });
  await session.end();
  assert.deepEqual(session.current(), NO_SESSION);
});

test("not one of the account's computers yet, or the account can't be used: nothing is held, and nothing renewed", async () => {
  const { session, pending } = service();
  routes["POST /sessions/lease"] = () => ({ status: 403, body: { error: "device_pending" } });
  assert.deepEqual(await session.take(), NO_SESSION);
  routes["POST /sessions/lease"] = () => ({ status: 403, body: { error: "account_expired", reason: "trial_ended" } });
  assert.deepEqual(await session.take(), NO_SESSION);
  assert.equal(pending().length, 0);
});

test("the Backend takes the session once this computer is one of the account's, and forgets it signed out", async () => {
  const userData = mkdtempSync(path.join(tmpdir(), "pq-session-"));
  dirs.push(userData);
  const config: BackendConfig = { state: "configured", environment: "dev", apiUrl: base, region: "us-east-1", userPoolId: "us-east-1_Example1", userPoolClientId: "abcdefghijklmnopqrstuvwxyz" };
  const vault = { encrypt: (text: string) => Buffer.from(text), decrypt: (data: Buffer) => data.toString() };
  let signedIn = true;
  class Auth extends AuthService {
    constructor() {
      super({ config, file: path.join(userData, "auth.json"), vault });
    }
    override signedIn(): boolean {
      return signedIn;
    }
    override async accessToken(): Promise<string | null> {
      return signedIn ? "token" : null;
    }
  }
  const backend = new Backend({ userData, vault, appVersion: "1.4.0", config, machineKey: async () => null, computerName: async () => "Mac" });
  Object.defineProperty(backend, "auth", { value: new Auth() });
  routes["POST /devices/register"] = () => ({ status: 200, body: { device: { installationId: backend.device.installationId(), status: "ACTIVE" } } });
  routes["GET /devices"] = () => ({ status: 200, body: { devices: [], limits: { maxDevices: 2, used: 1, swapsPer30Days: 2, swapsLeft: 2, nextSwapAt: null } } });
  routes["POST /sessions/lease"] = () => leased();
  await backend.device.current();
  // Taken in the background, as the device view says active.
  for (let i = 0; i < 100 && backend.session.current().state !== "held"; i++) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(backend.session.current().state, "held");
  assert.ok(seen.some((r) => r.route === "POST /sessions/lease"));
  backend.session.reset();
  signedIn = false;
  assert.deepEqual(await backend.session.take(), NO_SESSION);
});
