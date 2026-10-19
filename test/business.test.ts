// The owner's OneProfile Business accounts (src/main/api/businessService.ts), against a local HTTP
// server standing in for the backend's /admin/business routes, and what an invited or Business
// account's card says (src/shared/plan.ts). Whether the account may is the backend's to say.
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, test } from "node:test";
import { ApiClient } from "../src/main/api/apiClient";
import { BusinessService, UNKNOWN_BUSINESS } from "../src/main/api/businessService";
import { centsOf, dollarsOf } from "../src/renderer/business";
import { planStatus } from "../src/shared/plan";
import type { PlanView } from "../src/shared/types";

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

const service = (signedIn = true) => new BusinessService(new ApiClient({ baseUrl: base, token: async () => "token", retryDelayMs: 1 }), () => signedIn);
const ACME = { userId: "b0000000-0000-4000-8000-000000000001", email: "ops@acme.example", signedIn: false, state: "INVITED", priceCents: 49900, note: "Acme Lending", invitedAt: "2026-10-15T12:00:00Z", periodEnd: null, endedAt: null, endsAt: null };
const BRIGHT = { userId: "b0000000-0000-4000-8000-000000000002", email: "it@bright.example", signedIn: true, state: "ACTIVE", priceCents: 125000, note: null, invitedAt: "2026-10-10T12:00:00Z", periodEnd: "2026-11-10T12:00:00Z", endedAt: null, endsAt: null };

async function refusal(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
  assert.fail("it should have been refused");
}

test("a price is typed in dollars, with or without its sign and thousands' commas, and is at least $1.00", () => {
  assert.equal(centsOf("499"), 49900);
  assert.equal(centsOf("$1,250.5"), 125050);
  assert.equal(centsOf(" 1.00 "), 100);
  for (const bad of ["", "0.99", "abc", "1.234", "-5", "1e3", "12,34"]) assert.equal(centsOf(bad), null, bad);
  assert.equal(dollarsOf(125000), "$1,250.00");
});

test("the accounts are listed as the backend says, newest first; signed out, nothing is asked", async () => {
  answers = [json(200, { business: [ACME, BRIGHT, { userId: "x", state: "SOMETHING" }] })];
  const view = await service().current();
  assert.deepEqual(view.accounts.map((row) => [row.email, row.state, row.priceCents, row.note]), [["ops@acme.example", "INVITED", 49900, "Acme Lending"], ["it@bright.example", "ACTIVE", 125000, ""]]);
  assert.deepEqual(seen.map((r) => `${r.method} ${r.url}`), ["GET /admin/business"]);
  assert.deepEqual(await service(false).current(), UNKNOWN_BUSINESS);
  assert.equal(seen.length, 1);
});

test("an invite sends the email, the price in cents and the note, and shows a new account's temporary password once", async () => {
  answers = [json(200, { business: ACME, invited: true, temporaryPassword: "R4v#tQ9m-Lp2Xw7=nKs" }), json(200, { business: [] })];
  const businesses = service();
  const view = await businesses.invite(" ops@acme.example ", 49900, " Acme Lending ");
  assert.deepEqual(JSON.parse(seen[0]!.body), { email: "ops@acme.example", priceCents: 49900, note: "Acme Lending" });
  assert.deepEqual(view.issued, { email: "ops@acme.example", password: "R4v#tQ9m-Lp2Xw7=nKs" });
  assert.equal(view.accounts[0]?.email, "ops@acme.example", "the answer's row stands over a list that lags it");
  assert.equal(businesses.issuedPassword(), "R4v#tQ9m-Lp2Xw7=nKs");
  assert.equal(businesses.dismissPassword().issued, null);
  assert.equal(businesses.issuedPassword(), null);
  // Checked before anything is sent.
  assert.equal(await refusal(businesses.invite("not an email", 49900, "")), "Enter the account's email address.");
  assert.equal(await refusal(businesses.invite("a@b.example", 99, "")), "Enter a monthly price of at least $1.00.");
  assert.equal(seen.length, 2);
});

test("an invite sends its profiles and computers; the list says each account's limits and a new one's defaults", async () => {
  const limits = { maxProfiles: 10, maxDevices: null, set: { maxProfiles: 10, maxDevices: "plan" }, defaults: { maxProfiles: null, maxDevices: null }, profiles: 0, computers: 0 };
  answers = [json(200, { business: { ...ACME, limits }, invited: true, temporaryPassword: "R4v#tQ9m-Lp2Xw7=nKs" }), json(200, { business: [{ ...ACME, limits }], defaults: { maxProfiles: null, maxDevices: null } })];
  const view = await service().invite("ops@acme.example", 49900, "", { maxProfiles: 10, maxDevices: "plan" });
  assert.deepEqual(JSON.parse(seen[0]!.body), { email: "ops@acme.example", priceCents: 49900, limits: { maxProfiles: 10, maxDevices: "plan" } });
  assert.deepEqual([view.accounts[0]?.limits, view.defaults], [limits, { maxProfiles: null, maxDevices: null }]);
});

test("a price change and an end go to the account's routes, and each refusal is said in the owner's words", async () => {
  answers = [json(200, { business: { ...BRIGHT, priceCents: 59900 } }), json(200, { business: [BRIGHT] })];
  const changed = await service().changePrice(BRIGHT.userId, 59900);
  assert.deepEqual([seen[0]?.method, seen[0]?.url, JSON.parse(seen[0]!.body)], ["POST", `/admin/business/${BRIGHT.userId}/price`, { priceCents: 59900 }]);
  assert.match(changed.notice ?? "", /^it@bright\.example pays \$599\.00 a month from its next billing period, Nov \d+\.$/);
  assert.equal(changed.accounts[0]?.priceCents, 59900);

  seen = [];
  answers = [json(200, { business: { ...BRIGHT, state: "CANCELLED", endedAt: "2026-10-15T12:00:00Z", endsAt: "2099-11-10T12:00:00Z" } }), json(200, { business: [] })];
  const ended = await service().end(BRIGHT.userId, "period_end");
  assert.deepEqual([seen[0]?.url, JSON.parse(seen[0]!.body)], [`/admin/business/${BRIGHT.userId}/end`, { when: "period_end" }]);
  assert.match(ended.notice ?? "", /^it@bright\.example's Business access ends Nov \d+\.$/);

  const refused = async (code: string) => {
    seen = [];
    answers = [json(409, { error: code })];
    return refusal(service().invite("a@b.example", 49900, ""));
  };
  assert.equal(await refused("business_exists"), "That account is invited already. Change its price from the list instead.");
  assert.equal(await refused("business_has_subscription"), "That account has a OneProfile Pro subscription on. Invite it once that ends.");
  assert.equal(await refused("business_is_tester"), "That account is a tester's. End its tester access first, then invite it.");
  assert.equal(await refused("owner_required"), "Only the owner's account can manage Business accounts.");
});

const plan = (view: Partial<PlanView>): PlanView => ({ state: "EXPIRED", plan: "business", maxProfiles: null, usage: null, role: null, testerEndsAt: null, businessPriceCents: 49900, businessEndsAt: null, allowed: false, reason: "business_invited", trialSignupsLeft: null, trialSignups: null, periodEnd: null, cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, interval: null, ...view });
const format = { locale: "en-US", timeZone: "UTC" };

test("an invited account is offered Business alone, at its own price; on it, its line renews; ended by the owner, it ends with no Resubscribe", () => {
  const invited = planStatus(plan({}), Date.parse("2026-10-15T12:00:00Z"), format);
  assert.equal(invited?.kind, "business-invited");
  assert.equal(invited?.title, "OneProfile Business");
  assert.match(invited?.text ?? "", /for \$499\.00 a month\.$/);
  assert.deepEqual(invited?.actions.map((action) => [action.kind, action.plan, action.label]), [["subscribe", "business", "OneProfile Business · $499.00/mo · unlimited computers and profiles"]]);

  const active = planStatus(plan({ state: "ACTIVE", allowed: true, reason: "subscription_active", periodEnd: "2026-11-15T12:00:00Z" }), Date.parse("2026-10-15T12:00:00Z"), format);
  assert.deepEqual([active?.kind, active?.title, active?.text, active?.actions.map((action) => action.kind)], ["active", "Business plan", "renews Nov 15", ["manage"]], "no switch from Business");

  const ending = planStatus(plan({ state: "CANCELLED", allowed: true, reason: "cancelled_until_period_end", periodEnd: "2026-11-15T12:00:00Z", businessEndsAt: "2026-11-15T12:00:00Z" }), Date.parse("2026-10-15T12:00:00Z"), format);
  assert.deepEqual([ending?.kind, ending?.actions.length], ["ending", 0]);
  assert.match(ending?.text ?? "", /until Nov 15/);

  const ended = planStatus(plan({ reason: "business_ended" }), Date.parse("2026-10-15T12:00:00Z"), format);
  assert.equal(ended?.kind, "business-ended");
  assert.deepEqual(ended?.actions.map((action) => [action.plan, action.interval]), [["run", undefined], ["pro", "year"], ["pro", undefined]], "once ended, any plan");
});
