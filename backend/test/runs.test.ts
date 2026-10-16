import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import type { DeleteCommand, GetCommand, PutCommand, QueryCommand, TransactWriteCommand } from "@aws-sdk/lib-dynamodb";
import assert from "node:assert/strict";
import { test } from "node:test";
import { meHandler } from "../src/handlers/me.ts";
import { beginHandler } from "../src/handlers/runsBegin.ts";
import { refundHandler } from "../src/handlers/runsRefund.ts";
import { runsHandler } from "../src/handlers/runsStart.ts";
import { sweepHandler } from "../src/handlers/runsSweep.ts";
import { logger } from "../src/lib/log.ts";
import { profileKeyOf } from "../src/lib/profiles.ts";
import { chargedIn, type CoverItem, monthEnd, RETRY_HOURS, retryOf, type RunAsked, runsIn, type Sender, tableRuns, usageAfter } from "../src/lib/runs.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { type FakeCard, fakeProvider, memoryRewards, memoryRuns } from "./billingFakes.ts";
import { signedIn } from "./events.ts";
import { reservedIn } from "./reservedWords.ts";

// OneProfile Run's runs, each charged as it starts, before the app starts it (docs/aws-architecture.md, "OneProfile Run, charged as each run starts").

const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const KEY = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
const RUN_1 = "11111111-1111-4111-8111-111111111111";
const RUN_2 = "22222222-2222-4222-8222-222222222222";
const RUN_3 = "33333333-3333-4333-8333-333333333333";
const RUN_4 = "44444444-4444-4444-8444-444444444444";
const RUN_5 = "55555555-5555-4555-8555-555555555555";
/** A profile's and a site's codes, as the app makes them. */
const SAM = "profileSam000000000000";
const JO = "profileJo0000000000000";
const site = (n: number) => `site${String(n).padStart(18, "0")}`;
/** A run's body as the app says it, but its person's fingerprint: a YOLO start of `profile`'s (a section, its Continue, a pass over Needs you), and a site run alone. */
type Said = Omit<RunAsked, "person"> & { fingerprint?: string };
const YOLO: Said = { kind: "yolo", profile: SAM };
const alone = (n: number, profile = SAM): Said => ({ kind: "site", profile, site: site(n) });
const SECRET = "backend-secret-of-the-tests-0123456789";
/** The fingerprint of the person a profile is, unless edited (fingerprint), as the app claims it before each run. */
const personOf = (profile: string) => profile.padEnd(43, "f");
/** Another person's: the profile edited into them. */
const ROBIN = "R".repeat(43);
const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });
const PAGES = { success: "https://downloads.example.com/billing/success.html", cancel: "https://downloads.example.com/billing/cancel.html" };
const CHARGED = (id: string) => ({ run: { id, charged: true, reason: "new_run", amountCents: 5000, listCents: 5000, promotion: null, creditCents: 0 }, usage: { runs: 0, centsPerRun: 5000 } });

/**
 * An account on `plan` (Run by default: its card saved through Stripe, which behaves as `card`), its
 * installation an active device holding the session, and POST /runs, its begin and refund, the
 * sweep and GET /me for it.
 */
async function account(plan: "run" | "pro" | null = "run", more: { provider?: string; tester?: boolean; owner?: boolean; card?: FakeCard | null } = {}) {
  const memory = memoryAccounts();
  const userId = "user-123";
  await memory.accounts.acceptTerms(userId, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
  memory.put(`USER#${userId}`, "ACCOUNT", { providerCustomerId: "cus_1" });
  if (plan === "run") memory.put(`USER#${userId}`, "SUBSCRIPTION", { status: "ACTIVE", plan, provider: more.provider ?? "stripe", cancelAtPeriodEnd: false, lastEventAt: "2026-10-14T00:00:00Z" });
  else if (plan) memory.put(`USER#${userId}`, "SUBSCRIPTION", { status: "ACTIVE", plan, provider: more.provider ?? "stripe", providerSubscriptionId: "sub_1", currentPeriodEnd: "2026-11-14T12:00:00Z", cancelAtPeriodEnd: false });
  else memory.put(`USER#${userId}`, "TRIAL", { plan: "pro", startedAt: "2026-10-14T00:00:00Z", endsAt: "2026-10-15T00:00:00Z" });
  if (more.tester) memory.put(`USER#${userId}`, "TESTER", { grantedBy: "owner-1", grantedAt: "2026-10-01T00:00:00Z" });
  memory.put(`USER#${userId}`, `DEVICE#${INSTALLATION}`, { status: "ACTIVE", cognitoDeviceKey: KEY });
  memory.put(`USER#${userId}`, "LEASE", { installationId: INSTALLATION, sessionId: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a", acquiredAt: "2026-10-14T11:58:00Z", renewedAt: "2026-10-14T11:58:00Z", leaseUntil: "2099-01-01T00:00:00Z", expiresAt: 0 });
  const stripe = fakeProvider();
  stripe.customers.set("cus_1", { userId, email: "sam@example.com" });
  if (more.card !== null) stripe.card("cus_1", more.card ?? "pays");
  const { runs, before } = memoryRuns(memory);
  let now = new Date("2026-10-14T12:00:00Z");
  const claims = { sub: userId, token_use: "access", device_key: KEY, ...(more.owner ? { "cognito:groups": "[owners]" } : {}) };
  const { rewards } = memoryRewards(memory);
  const options = { now: () => now, provider: stripe.provider, runs, rewards, accounts: () => memory.accounts, pages: PAGES, secret: async () => SECRET, log: quiet };
  const headers = { "x-installation-id": INSTALLATION };
  const startHandler = runsHandler(() => memory.accounts, options);
  /** The person `fingerprint` claimed (POST /profiles/claim) as the person `person`, as the app claims a profile before it runs. */
  const claim = (fingerprint: string, person = `person-${fingerprint.slice(0, 8)}`) => {
    const sk = `PROFILE#${profileKeyOf(fingerprint, SECRET)}`;
    if (!memory.item(`USER#${userId}`, sk)) memory.put(`USER#${userId}`, sk, { claimedAt: "2026-10-14T00:00:00Z", person });
  };
  /** POST /runs: the run `asked`, for its profile's person (claimed, unless `fingerprint` names another), as the app says it. */
  const start = async (runId: unknown, asked: unknown) => {
    const said = asked as Partial<Said> | undefined;
    const fingerprint = said?.fingerprint ?? (typeof said?.profile === "string" && said.profile.length === 22 ? personOf(said.profile) : undefined);
    if (!said?.fingerprint && fingerprint) claim(fingerprint);
    return startHandler(signedIn("POST /runs", claims, { headers, body: JSON.stringify({ runId, ...(said as object), ...(fingerprint ? { fingerprint } : {}) }) }));
  };
  const begin = async (runId: string) => beginHandler(() => memory.accounts, options)({ ...signedIn("POST /runs/{runId}/begin", claims, { headers }), pathParameters: { runId } });
  const refund = async (runId: string, said: unknown = { reason: "start_failed", detail: "The site panel couldn't open" }) =>
    refundHandler(() => memory.accounts, options)({ ...signedIn("POST /runs/{runId}/refund", claims, { headers, body: JSON.stringify(said) }), pathParameters: { runId } });
  const sweep = () => sweepHandler(options)();
  const me = async () => body(await meHandler(() => memory.accounts, { now: () => now, computerKey: async () => "computer", log: quiet })(signedIn("GET /me", claims, { headers })));
  const run = (runId: string) => memory.item("RUNS#user-123", `RUN#${runId}`);
  const open = () => memory.keys().filter((key) => key.startsWith("OPENRUNS|"));
  /** The Stripe calls of `call` made. */
  const made = (call: string) => stripe.calls.filter((c) => c.call === call).length;
  return { ...memory, stripe, before, start, claim, begin, refund, sweep, me, run, open, made, at: (iso: string) => (now = new Date(iso)) };
}

test("a new run is charged before it may start, once: its id said again, or twice at once, is the same charge", async () => {
  const t = await account();
  const first = await t.start(RUN_1, YOLO);
  assert.deepEqual([first.statusCode, body(first)], [200, CHARGED(RUN_1)]);
  assert.deepEqual(t.stripe.calls.filter((c) => c.call === "prepareRunPayment"), [{ call: "prepareRunPayment", userId: "user-123", customerId: "cus_1", runId: RUN_1, amountCents: 5000 }]);
  assert.deepEqual(t.run(RUN_1), { runId: RUN_1, kind: "yolo", person: `person-${personOf(SAM).slice(0, 8)}`, startedAt: "2026-10-14T12:00:00Z", state: "paid", amountCents: 5000, listCents: 5000, paymentIntentId: "pi_2", paidAt: "2026-10-14T12:00:00Z", expiresAt: 1_791_979_200 + 400 * 86_400 });
  assert.deepEqual(t.item("RUNS#user-123", `COVER#2026-10-14T12:00:00Z#${RUN_1}`), { runId: RUN_1, startedAt: "2026-10-14T12:00:00Z", kind: "yolo", profile: SAM, person: `person-${personOf(SAM).slice(0, 8)}`, expiresAt: 1_791_979_200 + 48 * 3600 });
  assert.deepEqual(t.open(), [`OPENRUNS|2026-10-14T12:00:00Z#user-123#${RUN_1}`], "its money at stake until its first site starts");
  // The app trying again after a timeout: the same answer, nothing asked of Stripe again.
  t.at("2026-10-14T12:00:30Z");
  assert.deepEqual(body(await t.start(RUN_1, YOLO)), CHARGED(RUN_1));
  assert.deepEqual([t.made("prepareRunPayment"), t.made("confirmRunPayment"), t.stripe.kept().length], [1, 1, 1]);

  // Two requests of a new run at once: one payment, both told it was charged.
  const both = await Promise.all([t.start(RUN_2, { kind: "yolo", profile: JO }), t.start(RUN_2, { kind: "yolo", profile: JO })]);
  assert.deepEqual(both.map((answer) => [answer.statusCode, body(answer).run.charged]), [[200, true], [200, true]]);
  assert.equal(t.stripe.kept().filter((payment) => payment.runId === RUN_2).length, 1);
});

test("a declined card blocks the run: 402 with why in words, nothing charged or covered; with a card that pays, a new run is charged", async () => {
  const t = await account("run", { card: "declines" });
  const refused = await t.start(RUN_1, YOLO);
  assert.deepEqual([refused.statusCode, body(refused)], [402, { error: "payment_declined", code: "insufficient_funds", declineMessage: "Your card has insufficient funds." }]);
  assert.deepEqual([t.run(RUN_1)?.state, t.run(RUN_1)?.declined], ["declined", { code: "insufficient_funds", message: "Your card has insufficient funds." }]);
  assert.deepEqual([t.stripe.kept(), t.open(), t.keys().filter((key) => key.includes("|COVER#"))], [[], [], []]);
  // Said again, the same answer: the card isn't tried again under that run's id.
  assert.deepEqual(body(await t.start(RUN_1, YOLO)).error, "payment_declined");
  assert.equal(t.made("confirmRunPayment"), 1);
  // The card updated (in Stripe's portal): the app's next start is a new run, charged.
  t.stripe.card("cus_1", "pays");
  assert.deepEqual(body(await t.start(RUN_2, YOLO)), CHARGED(RUN_2));
});

test("with no card saved, the run doesn't start: 402 payment_method_missing", async () => {
  const t = await account("run", { card: null });
  const refused = await t.start(RUN_1, alone(1));
  assert.deepEqual([refused.statusCode, body(refused)], [402, { error: "payment_method_missing" }]);
  assert.deepEqual([t.run(RUN_1)?.state, t.made("confirmRunPayment"), t.open()], ["declined", 0, []]);
});

test("a card whose bank asks to confirm each payment: Stripe's page for the run, after which the same run id is charged and may start", async () => {
  const t = await account("run", { card: "authenticates" });
  const held = await t.start(RUN_1, YOLO);
  assert.deepEqual([held.statusCode, body(held)], [402, { error: "payment_needs_authentication", url: "https://checkout.stripe.com/c/pay/cs_run_3", expiresAt: "2026-10-14T13:00:00Z" }]);
  assert.deepEqual(t.stripe.calls.find((c) => c.call === "createRunConfirmation"), { call: "createRunConfirmation", userId: "user-123", customerId: "cus_1", runId: RUN_1, amountCents: 5000, expiresAt: "2026-10-14T13:00:00Z" });
  assert.equal(t.stripe.payments.get("pi_2")?.status, "canceled", "the off-session payment closed: only the page can pay the run");
  assert.equal(t.run(RUN_1)?.state, "confirming");
  // Asked again before it is paid: the same page, nothing charged.
  assert.equal(body(await t.start(RUN_1, YOLO)).url, "https://checkout.stripe.com/c/pay/cs_run_3");
  // Confirmed on Stripe's page: the same run id is charged now, on the card confirmed, which the runs after are charged on.
  const paid = t.stripe.confirm("cs_run_3");
  assert.deepEqual(body(await t.start(RUN_1, YOLO)), CHARGED(RUN_1));
  assert.deepEqual([t.run(RUN_1)?.paymentIntentId, t.stripe.customers.get("cus_1")?.card], [paid, "pm_confirmed_4"]);
  assert.equal(t.stripe.kept().length, 1);

  // A page never paid, past its hour: the run doesn't start, and nothing can charge it.
  const late = await account("run", { card: "authenticates" });
  await late.start(RUN_2, YOLO);
  late.stripe.confirmations.get("cs_run_3")!.status = "expired";
  late.at("2026-10-14T13:00:01Z");
  const expired = await late.start(RUN_2, YOLO);
  assert.deepEqual([expired.statusCode, body(expired)], [402, { error: "payment_declined", code: "authentication_expired", declineMessage: "The payment wasn't confirmed in time." }]);
  assert.deepEqual([late.stripe.kept(), late.open()], [[], []]);
});

test("within 24 hours of a charged pass, every start of the same profile is part of it, charged nothing; another profile's, or after, a new charge", async () => {
  const t = await account();
  await t.start(RUN_1, YOLO);
  for (const [hour, id] of [["13", RUN_2], ["20", RUN_3]] as const) {
    t.at(`2026-10-14T${hour}:00:00Z`);
    assert.deepEqual(body(await t.start(id, YOLO)), { run: { id, charged: false, reason: "retry" }, usage: { runs: 0, centsPerRun: 5000 } }, hour);
  }
  assert.deepEqual([t.run(RUN_2)?.state, t.run(RUN_2)?.retryOf], ["retry", RUN_1]);
  assert.deepEqual(t.open(), [`OPENRUNS|2026-10-14T12:00:00Z#user-123#${RUN_1}`], "a retry has no money at stake");
  // Any site run alone: one of the pass's sites, run again.
  assert.equal(body(await t.start(RUN_4, alone(7))).run.reason, "retry");
  // Another profile's pass: a run of its own.
  assert.equal(body(await t.start(RUN_5, { kind: "yolo", profile: JO })).run.reason, "new_run");
  // 24 hours after the pass began, its profile's next YOLO start is a new pass, charged.
  t.at("2026-10-15T12:00:00Z");
  assert.equal(body(await t.start("66666666-6666-4666-8666-666666666666", YOLO)).run.charged, true);
  assert.equal(t.stripe.kept().length, 3, "two passes of Sam's and Jo's");
});

test("a run is for a person the account claimed: one not claimed is refused on any plan, nothing charged or written", async () => {
  for (const [plan, more] of [["run", {}], ["pro", {}], [null, {}], ["run", { owner: true }]] as const) {
    const t = await account(plan, more);
    // The profile edited into Robin, whose claim was refused (or never asked).
    for (const asked of [{ ...YOLO, fingerprint: ROBIN }, { ...alone(1), fingerprint: ROBIN }]) {
      const refused = await t.start(RUN_1, asked);
      assert.deepEqual([refused.statusCode, body(refused).error], [409, "profile_not_claimed"], JSON.stringify([plan, more, asked.kind]));
    }
    assert.deepEqual([t.stripe.calls, t.keys().filter((key) => key.startsWith("RUNS#") || key.startsWith("OPENRUNS"))], [[], []]);
  }
});

test("a profile edited into another person between runs is a new run, charged again; its name corrected (the same person) is still part of the pass", async () => {
  const t = await account();
  assert.equal(body(await t.start(RUN_1, YOLO)).run.reason, "new_run");
  await t.begin(RUN_1);
  // Sam's profile edited into Robin, claimed (any number on Run): its next YOLO start and site alone are Robin's runs, charged.
  t.claim(ROBIN, "person-robin");
  t.at("2026-10-14T13:00:00Z");
  assert.deepEqual(body(await t.start(RUN_2, { ...YOLO, fingerprint: ROBIN })).run, CHARGED(RUN_2).run);
  assert.equal(t.run(RUN_2)?.person, "person-robin");
  await t.begin(RUN_2);
  assert.equal(body(await t.start(RUN_3, { ...alone(1), fingerprint: ROBIN })).run.reason, "retry", "Robin's own pass covers Robin's sites");
  // Back to Sam: Sam's pass still covers Sam.
  assert.equal(body(await t.start(RUN_4, YOLO)).run.reason, "retry");
  // Sam's name corrected: the claim moved, the person kept (POST /profiles/claim, a correction), so it is still Sam's pass.
  t.claim("T".repeat(43), `person-${personOf(SAM).slice(0, 8)}`);
  assert.equal(body(await t.start(RUN_5, { ...YOLO, fingerprint: "T".repeat(43) })).run.reason, "retry");
  assert.equal(t.stripe.kept().length, 2, "Sam's pass and Robin's");
});

test("a site run alone is one run, and running that site again within 24 hours is part of it; another site, or a YOLO start, is a run of its own", async () => {
  const t = await account();
  assert.deepEqual(body(await t.start(RUN_1, alone(1))).run, { id: RUN_1, charged: true, reason: "new_run", amountCents: 5000, listCents: 5000, promotion: null, creditCents: 0 });
  assert.deepEqual(t.item("RUNS#user-123", `COVER#2026-10-14T12:00:00Z#${RUN_1}`), { runId: RUN_1, startedAt: "2026-10-14T12:00:00Z", kind: "site", profile: SAM, person: `person-${personOf(SAM).slice(0, 8)}`, site: site(1), expiresAt: 1_791_979_200 + 48 * 3600 });
  t.at("2026-10-14T18:00:00Z");
  assert.equal(body(await t.start(RUN_2, alone(1))).run.reason, "retry");
  assert.equal(body(await t.start(RUN_3, alone(2))).run.reason, "new_run");
  // A site run alone covers no section: a YOLO start after it is a pass of its own, which then covers every site.
  assert.equal(body(await t.start(RUN_4, YOLO)).run.reason, "new_run");
  assert.equal(body(await t.start(RUN_5, alone(9))).run.reason, "retry");
  assert.equal(t.stripe.kept().length, 3);
});

test("the first site starting begins the run: never refunded after, and counted in the month's runs; a retry's begins the run it is part of", async () => {
  const t = await account();
  await t.start(RUN_1, YOLO);
  const begun = await t.begin(RUN_1);
  assert.deepEqual([begun.statusCode, body(begun)], [200, { run: { id: RUN_1, begun: true } }]);
  assert.deepEqual([t.run(RUN_1)?.state, t.run(RUN_1)?.begunAt, t.open()], ["begun", "2026-10-14T12:00:00Z", []]);
  assert.deepEqual(t.item("USER#user-123", "USAGE"), { periodEnd: "2026-11-01T00:00:00Z", runs: 1, cents: 5000, lastRunAt: "2026-10-14T12:00:00Z" });
  // Said again (a timeout): the same, counted once.
  assert.equal((await t.begin(RUN_1)).statusCode, 200);
  assert.equal(t.item("USER#user-123", "USAGE")?.runs, 1);
  assert.deepEqual((await t.me()).account.usage, { runs: 1, centsPerRun: 5000, chargedCents: 5000 });
  assert.deepEqual(body(await t.start(RUN_1, YOLO)).usage, { runs: 1, centsPerRun: 5000 });

  // The app crashed after a pass was charged; started again within the day, the retry's first site begins the pass.
  t.at("2026-10-14T13:00:00Z");
  await t.start(RUN_2, { kind: "yolo", profile: JO });
  t.at("2026-10-14T14:00:00Z");
  await t.start(RUN_3, { kind: "yolo", profile: JO });
  assert.equal((await t.begin(RUN_3)).statusCode, 200);
  assert.deepEqual([t.run(RUN_2)?.state, t.run(RUN_3)?.state, t.item("USER#user-123", "USAGE")?.runs], ["begun", "retry", 2]);
  // A new month counts from 1.
  t.at("2026-11-01T00:00:00Z");
  assert.deepEqual((await t.me()).account.usage, { runs: 0, centsPerRun: 5000, chargedCents: 0 });

  // A run never started, or charged nothing, has nothing to begin.
  assert.deepEqual([(await t.begin(RUN_5)).statusCode, body(await t.begin(RUN_5))], [404, { error: "run_not_found" }]);
  const declined = await account("run", { card: "declines" });
  await declined.start(RUN_1, YOLO);
  assert.deepEqual(body(await declined.begin(RUN_1)), { error: "run_not_paid" });
});

test("two runs begun at once count both: the second reads the count again", async () => {
  const t = await account();
  await t.start(RUN_1, YOLO);
  await t.start(RUN_2, { kind: "yolo", profile: JO });
  let raced = false;
  t.before.move = (transition) => {
    if (raced || !transition.usage) return;
    raced = true;
    t.put("USER#user-123", "USAGE", { periodEnd: "2026-11-01T00:00:00Z", runs: 5 });
  };
  assert.equal((await t.begin(RUN_1)).statusCode, 200);
  assert.equal(t.item("USER#user-123", "USAGE")?.runs, 6);
});

test("a run whose app crashed before its first site is refunded by the sweep once its 24 hours are over; one begun, or begun under a retry, isn't", async () => {
  const t = await account();
  await t.start(RUN_1, YOLO);
  await t.start(RUN_2, { kind: "yolo", profile: JO });
  await t.begin(RUN_2);
  await t.start(RUN_3, alone(4, "profileX0000000000000a"));
  t.at("2026-10-15T11:00:00Z");
  await t.start(RUN_4, alone(4, "profileX0000000000000a"));
  await t.begin(RUN_4);
  // Within the day, nothing: a run started again under its cover would start without another charge.
  t.at("2026-10-15T11:59:59Z");
  assert.deepEqual(await t.sweep(), { settled: {}, failed: 0 });
  t.at("2026-10-15T12:00:01Z");
  assert.deepEqual(await t.sweep(), { settled: { refunded: 1 }, failed: 0 });
  assert.deepEqual(
    { state: t.run(RUN_1)?.state, reason: t.run(RUN_1)?.refundReason, refundId: t.run(RUN_1)?.refundId, refundedAt: t.run(RUN_1)?.refundedAt },
    { state: "refunded", reason: "never_began", refundId: "re_5", refundedAt: "2026-10-15T12:00:01Z" },
  );
  assert.deepEqual([t.stripe.refunds.get(t.run(RUN_1)?.paymentIntentId as string), t.run(RUN_2)?.state, t.run(RUN_3)?.state], [{ id: "re_5", reason: "never_began" }, "begun", "begun"]);
  assert.deepEqual([t.open(), t.keys().filter((key) => key.includes(`COVER#2026-10-14T12:00:00Z#${RUN_1}`))], [[], []], "settled, its cover gone");
  // A refunded run doesn't begin, nor start again; the profile's next start is a new charge.
  assert.deepEqual(body(await t.begin(RUN_1)), { error: "run_refunded", reason: "never_began" });
  assert.deepEqual(body(await t.start(RUN_1, YOLO)), { error: "run_refunded", reason: "never_began" });
  assert.equal(body(await t.start("66666666-6666-4666-8666-666666666666", YOLO)).run.charged, true);
  // Swept again: nothing more refunded.
  assert.deepEqual(await t.sweep(), { settled: {}, failed: 0 });
  assert.equal(t.made("refundRunPayment"), 1);
});

test("a charge whose request gave up is closed by the sweep: refunded where it went through, given up where it didn't", async () => {
  const t = await account();
  t.stripe.failing.add("confirmRunPayment");
  assert.equal((await t.start(RUN_1, YOLO)).statusCode, 500, "the app is told it didn't start");
  assert.deepEqual([t.run(RUN_1)?.state, t.run(RUN_1)?.paymentIntentId], ["charging", "pi_2"]);
  await t.start(RUN_2, { kind: "yolo", profile: JO });
  // The second went through at Stripe, as its answer was lost.
  t.stripe.payments.get("pi_3")!.status = "succeeded";
  t.stripe.failing.clear();
  t.at("2026-10-15T12:01:00Z");
  assert.deepEqual(await t.sweep(), { settled: { abandoned: 1, refunded: 1 }, failed: 0 });
  assert.deepEqual([t.run(RUN_1)?.state, t.stripe.payments.get("pi_2")?.status], ["abandoned", "canceled"]);
  assert.deepEqual([t.run(RUN_2)?.state, t.run(RUN_2)?.refundReason], ["refunded", "charge_unfinished"]);
  assert.deepEqual([t.stripe.kept(), t.open()], [[], []]);
});

test("a sweep that can't settle a run says so and leaves it for the next", async () => {
  const t = await account();
  await t.start(RUN_1, YOLO);
  t.stripe.failing.add("refundRunPayment");
  t.at("2026-10-15T12:01:00Z");
  await assert.rejects(t.sweep(), /1 run couldn't be settled/);
  assert.equal(t.run(RUN_1)?.state, "refunding", "a begin now is refused, as its refund is on its way");
  assert.deepEqual(body(await t.begin(RUN_1)), { error: "run_refunded", reason: "never_began" });
  t.stripe.failing.clear();
  assert.deepEqual(await t.sweep(), { settled: { refunded: 1 }, failed: 0 });
  assert.equal(t.stripe.kept().length, 0);
});

test("a run that failed to start is refunded at once, with the app's words; a run begun, a retry and one never charged aren't", async () => {
  const t = await account();
  await t.start(RUN_1, YOLO);
  const refunded = await t.refund(RUN_1);
  assert.deepEqual([refunded.statusCode, body(refunded)], [200, { run: { id: RUN_1, refunded: true, reason: "start_failed" } }]);
  assert.deepEqual([t.run(RUN_1)?.state, t.run(RUN_1)?.refundReason, t.run(RUN_1)?.refundDetail, t.stripe.kept(), t.open()], ["refunded", "start_failed", "The site panel couldn't open", [], []]);
  // Said again: the same, one refund.
  assert.deepEqual(body(await t.refund(RUN_1)), { run: { id: RUN_1, refunded: true, reason: "start_failed" } });
  assert.equal(t.made("refundRunPayment"), 1);
  // Its cover gone: starting the pass again is a new charge.
  assert.equal(body(await t.start(RUN_2, YOLO)).run.charged, true);
  await t.begin(RUN_2);
  assert.deepEqual([(await t.refund(RUN_2)).statusCode, body(await t.refund(RUN_2))], [409, { error: "run_begun" }]);
  await t.start(RUN_3, YOLO);
  assert.deepEqual(body(await t.refund(RUN_3)), { run: { id: RUN_3, refunded: false } }, "a retry has nothing to refund");
  assert.equal(t.run(RUN_2)?.state, "begun", "nor its pass");
  // The app's words: one line, at most 200 characters; a reason that isn't one is refused.
  await t.start(RUN_4, { kind: "yolo", profile: JO });
  await t.refund(RUN_4, { reason: "start_failed", detail: `  two\n  lines ${"x".repeat(300)}` });
  assert.equal(t.run(RUN_4)?.refundDetail, `two lines ${"x".repeat(190)}`);
  assert.equal((await t.refund(RUN_4, { reason: "changed_my_mind" })).statusCode, 400);
  assert.equal((await t.refund(RUN_5)).statusCode, 404);
});

test("a run that failed to start while its bank's confirmation was open: the page closed, and refunded only if it was paid", async () => {
  const t = await account("run", { card: "authenticates" });
  await t.start(RUN_1, YOLO);
  assert.deepEqual(body(await t.refund(RUN_1)), { run: { id: RUN_1, refunded: false } });
  assert.deepEqual([t.run(RUN_1)?.state, t.stripe.confirmations.get("cs_run_3")?.status], ["abandoned", "expired"]);
  await t.start(RUN_2, YOLO);
  t.stripe.confirm((t.run(RUN_2)?.confirmation as { sessionId: string }).sessionId);
  assert.deepEqual(body(await t.refund(RUN_2)), { run: { id: RUN_2, refunded: true, reason: "start_failed" } });
  assert.deepEqual(t.stripe.kept(), []);
});

test("Pro, a trial, a tester's, the owner's and a test subscription's runs are charged nothing and write nothing", async () => {
  for (const [plan, more] of [["pro", {}], [null, {}], ["run", { tester: true }], ["run", { owner: true }], ["run", { provider: "admin" }]] as const) {
    const other = await account(plan, more);
    const answer = await other.start(RUN_1, YOLO);
    assert.deepEqual([answer.statusCode, body(answer)], [200, { run: { id: RUN_1, charged: false, reason: "not_charged" }, usage: null }], JSON.stringify([plan, more]));
    assert.deepEqual([other.stripe.calls, other.keys().filter((key) => key.startsWith("RUNS#") || key.startsWith("OPENRUNS") || key.endsWith("|USAGE"))], [[], []]);
    assert.equal((await other.me()).account.usage, null);
    assert.equal((await other.begin(RUN_1)).statusCode, 404);
  }
});

test("a run's body is checked: a UUID, a kind, the profile's code, a site's for a site run alone, and its person's fingerprint", async () => {
  const t = await account();
  for (const [runId, asked] of [
    [RUN_1, { ...YOLO, fingerprint: "short" }],
    [RUN_1, { ...YOLO, fingerprint: 42 }],
    [undefined, YOLO],
    ["not-a-uuid", YOLO],
    [RUN_1, { kind: "section", profile: SAM }],
    [RUN_1, { kind: "yolo" }],
    [RUN_1, { kind: "yolo", profile: "short" }],
    [RUN_1, { kind: "yolo", profile: SAM, site: site(1) }],
    [RUN_1, { kind: "site", profile: SAM }],
    [RUN_1, { kind: "site", profile: SAM, site: 42 }],
  ] as const) {
    assert.equal((await t.start(runId, asked)).statusCode, 400, JSON.stringify([runId, asked]));
  }
  assert.deepEqual(t.stripe.calls, []);
  assert.equal((await t.start(RUN_1, alone(1))).statusCode, 200);
  assert.equal((await t.begin("not-a-uuid")).statusCode, 404);
});

test("the rules: a pass covers its profile's every start for 24 hours, a site run alone that site's; the month's count", () => {
  const now = new Date("2026-10-15T12:00:00Z");
  const as = (asked: Said, person = "sam"): RunAsked => ({ ...asked, person });
  const cover = (runId: string, startedAt: string, asked: RunAsked): CoverItem => ({ runId, startedAt, ...asked, expiresAt: 0 });
  const covers = [cover("pass", "2026-10-14T12:00:01Z", as(YOLO)), cover("one", "2026-10-15T11:00:00Z", as(alone(3, JO), "jo"))];
  assert.equal(retryOf(as(YOLO), covers, now), "pass");
  assert.equal(retryOf(as(alone(5)), covers, now), "pass");
  assert.equal(retryOf(as({ kind: "yolo", profile: JO }, "jo"), covers, now), null, "a site alone covers no YOLO start");
  assert.equal(retryOf(as(alone(3, JO), "jo"), covers, now), "one");
  assert.equal(retryOf(as(alone(4, JO), "jo"), covers, now), null);
  assert.equal(retryOf(as(YOLO, "robin"), covers, now), null, "the profile edited into another person: a new run");
  assert.equal(retryOf(as(alone(3, JO), "robin"), covers, now), null);
  const { person: _person, ...before } = covers[0]!;
  assert.equal(retryOf(as(YOLO), [before as CoverItem], now), null, "a cover from before people were kept covers nothing more");
  assert.equal(retryOf(as(YOLO), covers, new Date(Date.parse("2026-10-14T12:00:01Z") + RETRY_HOURS * 3_600_000)), null, "at 24 hours, over");
  assert.deepEqual([monthEnd(new Date("2026-10-31T23:59:59Z")), monthEnd(new Date("2026-12-01T00:00:00Z"))], ["2026-11-01T00:00:00Z", "2027-01-01T00:00:00Z"]);
  // What they were charged: a month counted before charges could be less than Run's price was charged its price for each.
  assert.deepEqual(usageAfter({ periodEnd: "p1", runs: 4 }, "p1", "t", 4000), { periodEnd: "p1", runs: 5, cents: 24000, lastRunAt: "t" });
  assert.deepEqual(usageAfter({ periodEnd: "p1", runs: 4, cents: 15000 }, "p1", "t", 50), { periodEnd: "p1", runs: 5, cents: 15050, lastRunAt: "t" });
  assert.deepEqual(usageAfter({ periodEnd: "p0", runs: 4, cents: 20000 }, "p1", "t", 5000), { periodEnd: "p1", runs: 1, cents: 5000, lastRunAt: "t" });
  assert.deepEqual([chargedIn({ periodEnd: "p1", runs: 4 }, "p1"), chargedIn({ periodEnd: "p1", runs: 2, cents: 5050 }, "p1"), chargedIn({ periodEnd: "p0", runs: 4 }, "p1"), chargedIn(null, "p1")], [20000, 5050, 0, 0]);
  assert.deepEqual([runsIn({ periodEnd: "p1", runs: 4 }, "p1"), runsIn({ periodEnd: "p0", runs: 4 }, "p1"), runsIn(null, "p1"), runsIn({ periodEnd: "p1", runs: 4 }, null)], [4, 0, 0, 0]);
});

type Command = DeleteCommand | GetCommand | PutCommand | QueryCommand | TransactWriteCommand;

test("in DynamoDB: a run's items are in a partition of their own, its money at stake in OPENRUNS; each move is one transaction on its state", async () => {
  const sent: Command[] = [];
  let answer: (command: Command) => unknown = () => ({});
  const client: Sender = {
    async send(command) {
      sent.push(command);
      return answer(command);
    },
  };
  const runs = tableRuns("prequal-checker-test", client);
  const T = "prequal-checker-test";
  assert.equal(await runs.run("u", RUN_1), null);
  assert.deepEqual(sent.at(-1)?.input, { TableName: T, Key: { PK: "RUNS#u", SK: `RUN#${RUN_1}` }, ConsistentRead: true });
  answer = () => ({ Items: [{ PK: "RUNS#u", SK: `COVER#2026-10-14T12:00:00Z#${RUN_1}`, runId: RUN_1, startedAt: "2026-10-14T12:00:00Z", kind: "yolo", profile: SAM, expiresAt: 1 }] });
  assert.deepEqual(await runs.covering("u", "2026-10-14T00:00:00Z"), [{ runId: RUN_1, startedAt: "2026-10-14T12:00:00Z", kind: "yolo", profile: SAM, expiresAt: 1 }]);
  assert.deepEqual(sent.at(-1)?.input, { TableName: T, KeyConditionExpression: "PK = :pk AND SK BETWEEN :from AND :to", ExpressionAttributeValues: { ":pk": "RUNS#u", ":from": "COVER#2026-10-14T00:00:00Z", ":to": "COVER#~" }, ConsistentRead: true });

  answer = () => ({});
  const run = { runId: RUN_1, kind: "yolo" as const, startedAt: "2026-10-14T12:00:00Z", state: "charging" as const, amountCents: 5000, expiresAt: 1 };
  assert.equal(await runs.start("u", run, true), "written");
  assert.deepEqual((sent.at(-1) as TransactWriteCommand).input.TransactItems, [
    { Put: { TableName: T, Item: { PK: "RUNS#u", SK: `RUN#${RUN_1}`, ...run }, ConditionExpression: "attribute_not_exists(PK)" } },
    { Put: { TableName: T, Item: { PK: "OPENRUNS", SK: `2026-10-14T12:00:00Z#u#${RUN_1}`, userId: "u", runId: RUN_1, startedAt: "2026-10-14T12:00:00Z", expiresAt: 1_791_979_200 + 30 * 86_400 } } },
  ]);
  await runs.start("u", { ...run, state: "retry", retryOf: RUN_2 }, false);
  assert.equal((sent.at(-1) as TransactWriteCommand).input.TransactItems?.length, 1, "a retry has no money at stake");
  answer = () => {
    throw new TransactionCanceledException({ message: "cancelled", $metadata: {}, CancellationReasons: [{ Code: "ConditionalCheckFailed" }, { Code: "None" }] });
  };
  assert.equal(await runs.start("u", run, true), "conflict");

  answer = () => ({});
  const cover: CoverItem = { runId: RUN_1, startedAt: "2026-10-14T12:00:00Z", kind: "yolo", profile: SAM, person: "sam", expiresAt: 2 };
  assert.equal(await runs.move("u", run, { from: ["charging", "confirming"], set: { state: "paid", paidAt: "2026-10-14T12:00:01Z", paymentIntentId: "pi_1" }, cover: { put: cover } }), "written");
  assert.deepEqual((sent.at(-1) as TransactWriteCommand).input.TransactItems, [
    {
      Update: {
        TableName: T,
        Key: { PK: "RUNS#u", SK: `RUN#${RUN_1}` },
        UpdateExpression: "SET #s0 = :s0, #s1 = :s1, #s2 = :s2",
        ConditionExpression: "#state IN (:f0, :f1)",
        ExpressionAttributeNames: { "#state": "state", "#s0": "state", "#s1": "paidAt", "#s2": "paymentIntentId" },
        ExpressionAttributeValues: { ":s0": "paid", ":s1": "2026-10-14T12:00:01Z", ":s2": "pi_1", ":f0": "charging", ":f1": "confirming" },
      },
    },
    { Put: { TableName: T, Item: { PK: "RUNS#u", SK: `COVER#2026-10-14T12:00:00Z#${RUN_1}`, ...cover }, ConditionExpression: "attribute_not_exists(PK)" } },
  ]);
  const usage = { periodEnd: "2026-11-01T00:00:00Z", runs: 3, lastRunAt: "2026-10-14T12:00:02Z" };
  await runs.move("u", run, { from: ["paid"], set: { state: "begun", begunAt: "2026-10-14T12:00:02Z" }, settles: run, usage: { seen: { periodEnd: "2026-11-01T00:00:00Z", runs: 2 }, next: usage } });
  assert.deepEqual((sent.at(-1) as TransactWriteCommand).input.TransactItems?.slice(1), [
    { Delete: { TableName: T, Key: { PK: "OPENRUNS", SK: `2026-10-14T12:00:00Z#u#${RUN_1}` } } },
    {
      Put: {
        TableName: T,
        Item: { PK: "USER#u", SK: "USAGE", ...usage },
        ConditionExpression: "#end = :end AND #runs = :runs",
        ExpressionAttributeNames: { "#end": "periodEnd", "#runs": "runs" },
        ExpressionAttributeValues: { ":end": "2026-11-01T00:00:00Z", ":runs": 2 },
      },
    },
  ]);
  await runs.move("u", run, { from: ["refunding"], set: { state: "refunded" }, cover: { delete: cover }, settles: run });
  assert.deepEqual((sent.at(-1) as TransactWriteCommand).input.TransactItems?.[1], { Delete: { TableName: T, Key: { PK: "RUNS#u", SK: `COVER#2026-10-14T12:00:00Z#${RUN_1}` } } });
  answer = () => {
    throw new TransactionCanceledException({ message: "cancelled", $metadata: {}, CancellationReasons: [{ Code: "ConditionalCheckFailed" }] });
  };
  assert.equal(await runs.move("u", run, { from: ["paid"], set: { state: "begun" } }), "conflict");

  answer = () => ({ Items: [{ PK: "OPENRUNS", SK: `2026-10-14T12:00:00Z#u#${RUN_1}`, userId: "u", runId: RUN_1, startedAt: "2026-10-14T12:00:00Z", expiresAt: 3 }] });
  assert.deepEqual(await runs.open("2026-10-15T12:00:00Z", 100), [{ userId: "u", runId: RUN_1, startedAt: "2026-10-14T12:00:00Z", expiresAt: 3 }]);
  assert.deepEqual(sent.at(-1)?.input, { TableName: T, KeyConditionExpression: "PK = :pk AND SK < :before", ExpressionAttributeValues: { ":pk": "OPENRUNS", ":before": "2026-10-15T12:00:00Z" }, Limit: 100 });
  answer = () => ({});
  await runs.forget({ userId: "u", runId: RUN_1, startedAt: "2026-10-14T12:00:00Z" });
  assert.deepEqual(sent.at(-1)?.input, { TableName: T, Key: { PK: "OPENRUNS", SK: `2026-10-14T12:00:00Z#u#${RUN_1}` } });
  // No expression names a word DynamoDB reserves bare (`state`, `runs` and `end` are: aliased).
  for (const command of sent) {
    const input = command.input as Record<string, unknown> & { TransactItems?: Array<Record<string, Record<string, unknown> | undefined>> };
    for (const part of input.TransactItems ? input.TransactItems.flatMap((item) => Object.values(item)) : [input]) {
      const text = ["UpdateExpression", "ConditionExpression", "KeyConditionExpression", "FilterExpression"].map((name) => String(part?.[name] ?? "")).join(" ");
      assert.deepEqual(reservedIn(text), [], text);
    }
  }
});
