// The owner's testers (src/main/api/testerService.ts), against a local HTTP server standing in for
// the backend's /admin/testers routes: listing, inviting by email with an optional last day,
// cancelling, and each refusal in the owner's words. Whether the account may is the backend's to say.
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, test } from "node:test";
import { ApiClient } from "../src/main/api/apiClient";
import { TesterService, UNKNOWN_TESTERS } from "../src/main/api/testerService";

type Handler = (req: IncomingMessage, res: ServerResponse, body: string) => void;
let answers: Handler[] = [];
let seen: Array<{ method: string; url: string; body: string }> = [];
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
    const request = { method: req.method ?? "", url: req.url ?? "", body: "" };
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

const service = (signedIn = true) => new TesterService(new ApiClient({ baseUrl: base, token: async () => "token", retryDelayMs: 1 }), () => signedIn);
const TESS = { userId: "7e57e700-0000-4000-8000-000000000001", email: "tess@example.com", state: "ACTIVE", signedIn: false, grantedAt: "2026-10-14T12:00:00Z", endsAt: "2026-12-01T05:00:00Z", cancelledAt: null };
const OLLIE = { userId: "7e57e700-0000-4000-8000-000000000002", email: "ollie@example.com", state: "CANCELLED", signedIn: true, grantedAt: "2026-10-10T12:00:00Z", endsAt: null, cancelledAt: "2026-10-12T08:00:00Z" };
const AHEAD = new Date(Date.now() + 30 * 86_400_000).toISOString();

async function refusal(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
  assert.fail("it should have been refused");
}

test("signed out, nothing is asked", async () => {
  assert.deepEqual(await service(false).current(), UNKNOWN_TESTERS);
  assert.equal(seen.length, 0);
});

test("the testers are listed as the backend answers them, and only those the card can show", async () => {
  answers = [json(200, { testers: [TESS, OLLIE, { userId: 7, state: "ACTIVE" }, { ...TESS, userId: "x", state: "PAUSED" }, { ...OLLIE, userId: "y", email: null }] })];
  const view = await service().current();
  assert.equal(view.state, "ready");
  assert.deepEqual(view.testers.map((row) => [row.email, row.state, row.signedIn, row.endsAt]), [
    ["tess@example.com", "ACTIVE", false, "2026-12-01T05:00:00Z"],
    ["ollie@example.com", "CANCELLED", true, null],
    ["", "CANCELLED", true, null],
  ]);
  assert.deepEqual(seen.map((r) => `${r.method} ${r.url}`), ["GET /admin/testers"]);
});

test("a refused or failed list says so in words, and never throws", async () => {
  answers = [json(403, { error: "owner_required" })];
  assert.deepEqual(await service().current(), { ...UNKNOWN_TESTERS, state: "offline", problem: "Only the owner's account can manage testers." });
  answers = [json(403, { error: "device_unregistered" })];
  assert.equal((await service().current()).problem, "This computer isn't added to your account yet. Open the Account card to add it, then try again.");
});

test("inviting sends the email and the end, shows a new tester's temporary password once, and lists the tester even before the index has it", async () => {
  // The list after the invite, from an index that hasn't caught up yet: the answer's row stands.
  answers = [json(200, { tester: TESS, invited: true, temporaryPassword: "kQ7#vHn2-pXw9Rt4=mZa" }), json(200, { testers: [OLLIE] })];
  const testers = service();
  const view = await testers.invite(" tess@example.com ", AHEAD);
  assert.deepEqual(JSON.parse(seen[0]?.body ?? ""), { email: "tess@example.com", endsAt: AHEAD });
  assert.deepEqual(seen.map((r) => `${r.method} ${r.url}`), ["POST /admin/testers", "GET /admin/testers"]);
  assert.deepEqual(view.testers.map((row) => row.email), ["tess@example.com", "ollie@example.com"]);
  assert.equal(view.notice, "Invited tess@example.com.");
  assert.deepEqual(view.issued, { email: "tess@example.com", password: "kQ7#vHn2-pXw9Rt4=mZa" });
  assert.equal(testers.issuedPassword(), "kQ7#vHn2-pXw9Rt4=mZa", "for the clipboard, from the main process");
  // Closed, it is forgotten; and the next view the panel asks for has none either.
  assert.deepEqual(testers.dismissPassword().issued, null);
  assert.equal(testers.issuedPassword(), null);
  // No end: none sent. An account already in use: no password.
  seen = [];
  answers = [json(200, { tester: { ...OLLIE, state: "ACTIVE", cancelledAt: null }, invited: false }), json(200, { testers: [TESS, OLLIE] })];
  const again = await testers.invite("ollie@example.com", null);
  assert.deepEqual(JSON.parse(seen[0]?.body ?? ""), { email: "ollie@example.com" });
  assert.equal(again.notice, "ollie@example.com already has an account: it's now a tester's, with its own password.");
  assert.equal(again.issued, null);
  assert.deepEqual(again.testers.map((row) => [row.email, row.state]), [["tess@example.com", "ACTIVE"], ["ollie@example.com", "ACTIVE"]]);
});

test("an invite sends its profiles and computers; the list says each tester's limits and a new one's defaults", async () => {
  const limits = { maxProfiles: 3, maxDevices: 2, set: { maxProfiles: 3, maxDevices: "plan" }, defaults: { maxProfiles: 2, maxDevices: 2 }, profiles: 0, computers: 0 };
  answers = [json(200, { tester: { ...TESS, limits }, invited: true, temporaryPassword: "kQ7#vHn2-pXw9Rt4=mZa" }), json(200, { testers: [{ ...TESS, limits }], defaults: { maxProfiles: 2, maxDevices: 2 } })];
  const view = await service().invite("tess@example.com", null, { maxProfiles: 3, maxDevices: "plan" });
  assert.deepEqual(JSON.parse(seen[0]?.body ?? ""), { email: "tess@example.com", limits: { maxProfiles: 3, maxDevices: "plan" } });
  assert.deepEqual([view.testers[0]?.limits, view.defaults], [limits, { maxProfiles: 2, maxDevices: 2 }]);
  // A backend before limits: none shown, and none sent where none were chosen.
  seen = [];
  answers = [json(200, { tester: TESS, invited: false }), json(200, { testers: [TESS] })];
  const old = await service().invite("tess@example.com", null);
  assert.deepEqual(JSON.parse(seen[0]?.body ?? ""), { email: "tess@example.com" });
  assert.deepEqual([old.testers[0]?.limits, old.defaults], [null, null]);
});

test("a temporary password shown goes with the owner's next step: the list asked again, or a refusal", async () => {
  answers = [json(200, { tester: TESS, invited: true, temporaryPassword: "kQ7#vHn2-pXw9Rt4=mZa" }), json(200, { testers: [TESS] })];
  const testers = service();
  assert.ok((await testers.invite("tess@example.com", null)).issued);
  seen = [];
  answers = [json(200, { testers: [TESS] })];
  assert.equal((await testers.current()).issued, null);
  seen = [];
  answers = [json(200, { tester: TESS, invited: true, temporaryPassword: "kQ7#vHn2-pXw9Rt4=mZa" }), json(200, { testers: [TESS] })];
  assert.ok((await testers.invite("tess@example.com", null)).issued);
  seen = [];
  answers = [json(503, { message: "Service Unavailable" })];
  assert.equal((await testers.current()).issued, null);
});

test("inviting again one who never signed in says their first temporary password stands, and how the operator makes another", async () => {
  answers = [json(200, { tester: TESS, invited: false }), json(200, { testers: [TESS] })];
  const view = await service().invite("tess@example.com", null);
  assert.equal(view.notice, "tess@example.com was invited before and hasn't signed in yet: they use the temporary password shown then. For a new one, run npm run admin -- temporary-password tess@example.com.");
  assert.equal(view.issued, null);
});

test("what an invite is refused for, in words; a bad email or a past day is caught before anything is sent", async () => {
  assert.equal(await refusal(service().invite("not an email", null)), "Enter the tester's email address.");
  assert.equal(await refusal(service().invite("tess@example.com", "2020-01-01T00:00:00Z")), "Pick an end date after today, or leave it empty for no end.");
  assert.equal(seen.length, 0);
  for (const [error, words] of [
    ["owner_required", "Only the owner's account can manage testers."],
    ["tester_is_owner", "That's your own account."],
    ["tester_email_invalid", "That email address can't be used for an account."],
    ["tester_end_past", "Pick an end date after today, or leave it empty for no end."],
    ["bad_request", "Check the email address, the end date and the limits."],
    ["internal_error", "That didn't work. Try again in a moment."],
  ] as const) {
    answers = [json(error === "owner_required" ? 403 : error === "internal_error" ? 500 : 400, { error })];
    assert.equal(await refusal(service().invite("tess@example.com", null)), words, error);
  }
});

test("cancelling a tester sends their id and lists them as cancelled", async () => {
  const cancelled = { ...TESS, state: "CANCELLED", cancelledAt: "2026-10-14T13:00:00Z" };
  answers = [json(200, { tester: cancelled }), json(200, { testers: [TESS] })];
  const view = await service().cancel("7e57e700-0000-4000-8000-000000000001");
  assert.deepEqual(seen.map((r) => `${r.method} ${r.url}`), ["DELETE /admin/testers/7e57e700-0000-4000-8000-000000000001", "GET /admin/testers"]);
  assert.deepEqual(view.testers.map((row) => row.state), ["CANCELLED"]);
  assert.equal(view.notice, "Ended tess@example.com's access.");
  answers = [json(404, { error: "tester_not_found" })];
  assert.equal(await refusal(service().cancel("nobody")), "That tester isn't on the list any more.");
});
