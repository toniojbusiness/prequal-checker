import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import type { DeleteCommand, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createHandler } from "../src/handlers/adminPromotionsCreate.ts";
import { endHandler } from "../src/handlers/adminPromotionsEnd.ts";
import { listHandler } from "../src/handlers/adminPromotionsList.ts";
import { meHandler } from "../src/handlers/me.ts";
import { redeemHandler } from "../src/handlers/promotionsRedeem.ts";
import { claimHandler } from "../src/handlers/referralsClaim.ts";
import { beginHandler } from "../src/handlers/runsBegin.ts";
import { refundHandler } from "../src/handlers/runsRefund.ts";
import { runsHandler } from "../src/handlers/runsStart.ts";
import { sweepHandler } from "../src/handlers/runsSweep.ts";
import { webhookHandler } from "../src/handlers/stripeWebhook.ts";
import type { PromotionItem } from "../src/lib/accounts.ts";
import { logger } from "../src/lib/log.ts";
import { profileKeyOf } from "../src/lib/profiles.ts";
import { activePromotion, monthsAfter, promotionRequestOf, promotionState, type ProviderPromotion, runPrice } from "../src/lib/promotions.ts";
import { CODE_LETTERS, newReferralCode, referralCodeOf, referralLink } from "../src/lib/referrals.ts";
import { type Sender, tableRewards } from "../src/lib/rewards.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { type FakeCard, fakeProvider, memoryRewards, memoryRuns, memorySubscriptions } from "./billingFakes.ts";
import { event, signedIn } from "./events.ts";
import { reservedIn } from "./reservedWords.ts";

// Promo codes and referrals (docs/aws-architecture.md, "Promo codes and referrals"): the owner's
// codes in Stripe, taken at Pro's and Business's checkouts and redeemed for OneProfile Run's runs;
// each account's referral code, a friend's entered before a plan, and its $50 credit once the new
// account's first payment is kept, taken from Run's charges and put on a Pro or Business invoice.

const OWNER = "0a000000-0000-4000-8000-00000000000a";
const SAM = "0b000000-0000-4000-8000-00000000000b";
const JO = "0c000000-0000-4000-8000-00000000000c";
const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const KEY = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
/** Two computers' machine keys, as the app sends them; the backend keys each with its own secret. */
const SAMS_MAC = "q5Yc0b5a4f7e3c1d4e2f9a8b7c6d5e4f3a2bQ5yC0b5";
const JOS_PC = "z9Xw1c6b5f8e4d2e4f3a8b9c8d7e6f5a4b3cZ9xW1c6";
const computer = async (machineKey: string) => `computer-${machineKey.slice(0, 6)}`;
const SECRET = "backend-secret-of-the-tests-0123456789";
const RUN = (n: number) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const PROFILE = "profileSam000000000000";
const FINGERPRINT = PROFILE.padEnd(43, "f");
const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });
/** The first referral code a test makes: Sam's, where Sam's GET /me is the first. */
const FIRST = "RAK7Q2M9";
const PAGES = { success: "https://downloads.example.com/billing/success.html", cancel: "https://downloads.example.com/billing/cancel.html" };

/** A table, Stripe and every route of these, with accounts made as each test needs them. */
function setUp() {
  const memory = memoryAccounts();
  const { rewards, before: rewarding } = memoryRewards(memory);
  const { runs } = memoryRuns(memory);
  const { subscriptions } = memorySubscriptions(memory);
  const stripe = fakeProvider();
  let now = new Date("2026-10-14T12:00:00Z");
  const clock = () => now;
  let codes = 0;
  const options = { now: clock, provider: stripe.provider, runs, rewards, subscriptions, accounts: () => memory.accounts, pages: PAGES, secret: async () => SECRET, computerKey: computer, newCode: () => `R${CODE_LETTERS[codes++]}K7Q2M9`, log: quiet };
  const handlers = {
    me: meHandler(() => memory.accounts, options),
    claim: claimHandler(() => memory.accounts, options),
    redeem: redeemHandler(() => memory.accounts, options),
    start: runsHandler(() => memory.accounts, options),
    begin: beginHandler(() => memory.accounts, options),
    refund: refundHandler(() => memory.accounts, options),
    create: createHandler(() => memory.accounts, options),
    list: listHandler(() => memory.accounts, options),
    end: endHandler(() => memory.accounts, options),
    webhook: webhookHandler(() => memory.accounts, options),
  };
  const sweep = sweepHandler(options);

  /**
   * An account ready to use the app on this computer (`machineKey`): the terms accepted, its device
   * active with the session, its person claimed; on Run with a card (`card`) saved through Stripe
   * as customer `cus_<userId>`; on Pro, Stripe's subscription; else its trial.
   */
  const account = async (userId: string, more: { plan?: "run" | "pro" | null; card?: FakeCard; machineKey?: string } = {}) => {
    await memory.accounts.acceptTerms(userId, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
    memory.put(`USER#${userId}`, `DEVICE#${INSTALLATION}`, { status: "ACTIVE", cognitoDeviceKey: KEY });
    memory.put(`USER#${userId}`, "LEASE", { installationId: INSTALLATION, sessionId: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a", acquiredAt: "2026-10-14T00:00:00Z", renewedAt: "2026-10-14T00:00:00Z", leaseUntil: "2099-01-01T00:00:00Z", expiresAt: 0 });
    memory.put(`USER#${userId}`, `PROFILE#${profileKeyOf(FINGERPRINT, SECRET)}`, { claimedAt: "2026-10-14T00:00:00Z", person: "sam" });
    const customerId = `cus_${userId.slice(-2)}`;
    const plan = more.plan === undefined ? "run" : more.plan;
    if (plan) {
      await subscriptions.linkCustomer(userId, customerId);
      stripe.customers.set(customerId, { userId, email: null });
      stripe.card(customerId, more.card ?? "pays");
    }
    if (plan === "run") memory.put(`USER#${userId}`, "SUBSCRIPTION", { status: "ACTIVE", plan, provider: "stripe", cancelAtPeriodEnd: false, lastEventAt: "2026-10-14T00:00:00Z" });
    else if (plan === "pro") memory.put(`USER#${userId}`, "SUBSCRIPTION", { status: "ACTIVE", plan, provider: "stripe", providerSubscriptionId: `sub_${userId.slice(-2)}`, currentPeriodEnd: "2026-11-14T12:00:00Z", cancelAtPeriodEnd: false });
    else memory.put(`USER#${userId}`, "TRIAL", { plan: "pro", startedAt: "2026-10-14T00:00:00Z", signups: 30, signupsUsed: 0, computer: await computer(more.machineKey ?? SAMS_MAC) });
    return customerId;
  };

  /** Who asks: the user, the owner's group or not, and from which computer. */
  const as = (userId: string, request: { owner?: boolean; machineKey?: string | null } = {}) => {
    const claims = { sub: userId, token_use: "access", username: userId, device_key: KEY, ...(request.owner ? { "cognito:groups": "[owners]" } : {}) };
    const headers = { "x-installation-id": INSTALLATION, ...(request.machineKey === null ? {} : { "x-machine-key": request.machineKey ?? SAMS_MAC }) };
    const call = (handler: (e: never) => Promise<{ statusCode: number; body?: string }>, routeKey: string, payload?: unknown, path?: Record<string, string>) =>
      handler({ ...signedIn(routeKey, claims, { headers, ...(payload === undefined ? {} : { body: JSON.stringify(payload) }) }), ...(path ? { pathParameters: path } : {}) } as never);
    return {
      me: async () => body(await call(handlers.me, "GET /me")),
      claim: (code: unknown) => call(handlers.claim, "POST /referrals/claim", { code }),
      redeem: (code: unknown) => call(handlers.redeem, "POST /promotions/redeem", { code }),
      start: (runId: string) => call(handlers.start, "POST /runs", { runId, kind: "yolo", profile: PROFILE, fingerprint: FINGERPRINT }),
      begin: (runId: string) => call(handlers.begin, "POST /runs/{runId}/begin", undefined, { runId }),
      refund: (runId: string) => call(handlers.refund, "POST /runs/{runId}/refund", { reason: "start_failed" }, { runId }),
      create: (payload: unknown) => call(handlers.create, "POST /admin/promotions", payload),
      list: () => call(handlers.list, "GET /admin/promotions"),
      end: (promotionId: string) => call(handlers.end, "POST /admin/promotions/{promotionId}/end", undefined, { promotionId }),
    };
  };
  const owner = as(OWNER, { owner: true });

  /** A Stripe event delivered to the webhook, its signature good. */
  const deliver = async (delivered: Parameters<typeof stripe.deliver>[0]) => {
    const delivery = stripe.deliver({ created: now.toISOString(), ...delivered });
    return handlers.webhook({ ...event("POST /webhooks/stripe"), body: delivery.body, isBase64Encoded: delivery.isBase64Encoded, headers: delivery.headers });
  };
  /** The owner makes a promo code, and it is answered. */
  const promotion = async (payload: Record<string, unknown>) => {
    const answer = await owner.create({ duration: "once", ...payload });
    assert.equal(answer.statusCode, 200, answer.body);
    return body(answer).promotion as { id: string; code: string };
  };
  /** A run started and its first site begun: its charge, as POST /runs answered it. */
  const ran = async (who: ReturnType<typeof as>, runId: string) => {
    const started = await who.start(runId);
    assert.equal(started.statusCode, 200, started.body);
    assert.equal((await who.begin(runId)).statusCode, 200);
    return body(started).run;
  };
  return { memory, rewards, rewarding, stripe, account, as, owner, deliver, promotion, ran, sweep, at: (iso: string) => (now = new Date(iso)) };
}

test("a promo code as the owner asks for one is checked: a code, one discount, once or some months, an expiry ahead and a most", () => {
  const now = new Date("2026-10-14T12:00:00Z");
  assert.deepEqual(promotionRequestOf({ code: " first-month20 ", percentOff: 20, duration: "once" }, now), { code: "FIRST-MONTH20", percentOff: 20, amountOffCents: null, duration: "once", months: null, expiresAt: null, maxRedemptions: null });
  assert.deepEqual(promotionRequestOf({ code: "SPRING", amountOffCents: 1000, duration: "repeating", months: 3, expiresAt: "2026-12-01T00:00:00.000Z", maxRedemptions: 50 }, now), {
    code: "SPRING",
    percentOff: null,
    amountOffCents: 1000,
    duration: "repeating",
    months: 3,
    expiresAt: "2026-12-01T00:00:00Z",
    maxRedemptions: 50,
  });
  for (const wrong of [
    { code: "AB", percentOff: 10, duration: "once" },
    { code: "NO SPACES", percentOff: 10, duration: "once" },
    { code: "-DASH", percentOff: 10, duration: "once" },
    { code: "BOTH", percentOff: 10, amountOffCents: 100, duration: "once" },
    { code: "NEITHER", duration: "once" },
    { code: "TOOMUCH", percentOff: 101, duration: "once" },
    { code: "HALF", percentOff: 12.5, duration: "once" },
    { code: "FREE", amountOffCents: 0, duration: "once" },
    { code: "FOREVER", percentOff: 10, duration: "forever" },
    { code: "NOMONTHS", percentOff: 10, duration: "repeating" },
    { code: "LONG", percentOff: 10, duration: "repeating", months: 37 },
    { code: "ONCEMONTHS", percentOff: 10, duration: "once", months: 2 },
    { code: "PAST", percentOff: 10, duration: "once", expiresAt: "2026-10-14T11:59:00Z" },
    { code: "NOTATIME", percentOff: 10, duration: "once", expiresAt: "tomorrow" },
    { code: "NOMOST", percentOff: 10, duration: "once", maxRedemptions: 0 },
  ]) {
    assert.ok("problem" in promotionRequestOf(wrong, now), JSON.stringify(wrong));
  }
});

test("a Run charge takes the code off first, then the credits, and is never less than $0.50", () => {
  const now = new Date("2026-10-14T12:00:00Z");
  const code = (more: Partial<PromotionItem>): PromotionItem => ({ promotionCodeId: "promo_1", code: "SPRING", duration: "once", redeemedAt: "2026-10-14T00:00:00Z", ...more });
  const none = { credits: null, promotions: [] };
  assert.deepEqual(runPrice(5000, none, now), { amountCents: 5000, listCents: 5000, promotion: null, creditCents: 0 });
  assert.deepEqual(runPrice(5000, { credits: null, promotions: [code({ percentOff: 20 })] }, now), { amountCents: 4000, listCents: 5000, promotion: { promotionCodeId: "promo_1", code: "SPRING", offCents: 1000, once: true }, creditCents: 0 });
  assert.deepEqual(runPrice(5000, { credits: { balanceCents: 5000 }, promotions: [] }, now), { amountCents: 50, listCents: 5000, promotion: null, creditCents: 4950 }, "a $50 credit pays all but Stripe's least");
  assert.deepEqual(runPrice(5000, { credits: { balanceCents: 2000 }, promotions: [code({ amountOffCents: 1000 })] }, now).amountCents, 2000);
  assert.deepEqual(runPrice(5000, { credits: null, promotions: [code({ percentOff: 100 })] }, now).amountCents, 50, "100% off is $0.50");
  assert.deepEqual(runPrice(5000, { credits: { balanceCents: 1000 }, promotions: [code({ percentOff: 100 })] }, now), { amountCents: 50, listCents: 5000, promotion: { promotionCodeId: "promo_1", code: "SPRING", offCents: 4950, once: true }, creditCents: 0 }, "no credit taken where nothing is left to pay");
  assert.deepEqual(runPrice(5000, { credits: null, promotions: [code({ percentOff: 20, usedBy: "run" })] }, now).promotion, null, "a once code used");
  const repeating = code({ percentOff: 10, duration: "repeating", months: 2, until: monthsAfter("2026-10-14T00:00:00Z", 2) });
  assert.equal(runPrice(5000, { credits: null, promotions: [repeating] }, now).amountCents, 4500);
  assert.equal(runPrice(5000, { credits: null, promotions: [repeating] }, new Date("2026-12-14T00:00:00Z")).amountCents, 5000, "a repeating code over");
  assert.equal(monthsAfter("2026-01-31T10:00:00Z", 1), "2026-02-28T10:00:00Z");
  // Of the codes that give, the one redeemed last.
  assert.equal(activePromotion([code({ percentOff: 5, redeemedAt: "2026-10-01T00:00:00Z" }), code({ promotionCodeId: "promo_2", percentOff: 50, redeemedAt: "2026-10-10T00:00:00Z" })], now)?.promotionCodeId, "promo_2");
  const stripe: ProviderPromotion = { id: "promo_1", code: "SPRING", couponId: "c", percentOff: 20, amountOffCents: null, duration: "once", months: null, expiresAt: null, maxRedemptions: 3, timesRedeemed: 1, active: true, createdAt: "2026-10-14T00:00:00Z" };
  assert.deepEqual([promotionState(stripe, 1, now), promotionState(stripe, 2, now), promotionState({ ...stripe, active: false }, 0, now), promotionState({ ...stripe, expiresAt: "2026-10-14T11:00:00Z" }, 0, now)], ["ACTIVE", "USED_UP", "ENDED", "EXPIRED"]);
});

test("the owner makes, lists and ends promo codes in Stripe; no other account may", async () => {
  const t = setUp();
  await t.account(OWNER, { plan: null });
  await t.account(SAM);
  const made = await t.owner.create({ code: "firstmonth20", percentOff: 20, duration: "once", maxRedemptions: 100 });
  assert.equal(made.statusCode, 200, made.body);
  const { promotion } = body(made);
  assert.deepEqual(promotion, { id: promotion.id, code: "FIRSTMONTH20", percentOff: 20, amountOffCents: null, duration: "once", months: null, expiresAt: null, maxRedemptions: 100, redemptions: 0, runRedemptions: 0, state: "ACTIVE", createdAt: promotion.createdAt });
  assert.equal(t.stripe.promotionCodes.get(promotion.id)?.code, "FIRSTMONTH20");
  // An active code is unique in Stripe, whoever's.
  assert.equal((await t.owner.create({ code: "FirstMonth20", percentOff: 10, duration: "once" })).statusCode, 409);
  t.stripe.othersCodes.add("TAKEN");
  assert.deepEqual(body(await t.owner.create({ code: "taken", percentOff: 10, duration: "once" })).error, "promotion_code_taken");
  assert.equal((await t.owner.create({ code: "BAD", percentOff: 120, duration: "once" })).statusCode, 400);
  await t.promotion({ code: "SPRING", amountOffCents: 1000, duration: "repeating", months: 3, expiresAt: "2027-01-01T00:00:00Z" });
  const listed = body(await t.owner.list()).promotions;
  assert.deepEqual(listed.map((p: { code: string; state: string }) => [p.code, p.state]), [["SPRING", "ACTIVE"], ["FIRSTMONTH20", "ACTIVE"]], "newest first");
  const ended = await t.owner.end(promotion.id);
  assert.deepEqual([ended.statusCode, body(ended).promotion.state], [200, "ENDED"]);
  assert.deepEqual(body(await t.owner.end(promotion.id)).promotion.state, "ENDED", "said again, the same");
  assert.equal((await t.owner.end("promo_nothing")).statusCode, 404);
  assert.equal((await t.owner.end("not-an-id")).statusCode, 404);
  // A customer's account can't.
  const sam = t.as(SAM);
  for (const answer of [await sam.create({ code: "MINE", percentOff: 99, duration: "once" }), await sam.list(), await sam.end(promotion.id)]) assert.deepEqual([answer.statusCode, body(answer).error], [403, "owner_required"]);
});

test("a Run account redeems a code for its runs: once, its next run; given back when that run's money is; then it's used", async () => {
  const t = setUp();
  await t.account(OWNER, { plan: null });
  await t.account(SAM);
  const sam = t.as(SAM);
  const spring = await t.promotion({ code: "SPRING20", percentOff: 20 });
  assert.deepEqual([(await sam.redeem("nope")).statusCode, body(await sam.redeem("NOPE")).error], [404, "promotion_not_found"]);
  const redeemed = await sam.redeem("spring20");
  assert.deepEqual([redeemed.statusCode, body(redeemed)], [200, { promotion: { code: "SPRING20", percentOff: 20, amountOffCents: null, duration: "once", months: null, until: null } }]);
  assert.deepEqual((await sam.me()).account.promotion, body(redeemed).promotion);
  assert.deepEqual(body(await sam.redeem("SPRING20")).error, "promotion_active", "one at a time");
  // Its next run: 20% off, the payment Stripe was asked for the price less it.
  const first = await sam.start(RUN(1));
  assert.deepEqual(body(first).run, { id: RUN(1), charged: true, reason: "new_run", amountCents: 4000, listCents: 5000, promotion: { code: "SPRING20", offCents: 1000 }, creditCents: 0 });
  assert.equal(t.stripe.payments.get(String(t.memory.item(`RUNS#${SAM}`, `RUN#${RUN(1)}`)?.paymentIntentId))?.amountCents, 4000);
  assert.equal((await sam.me()).account.promotion, null, "used by the run");
  // It failed to start: refunded, and the code given back for the next.
  assert.deepEqual(body(await sam.refund(RUN(1))).run.refunded, true);
  assert.deepEqual((await sam.me()).account.promotion?.code, "SPRING20");
  assert.equal((await t.ran(sam, RUN(2))).amountCents, 4000);
  // A day on, a new run, not a retry of the last.
  t.at("2026-10-15T12:00:00Z");
  assert.equal((await t.ran(sam, RUN(3))).amountCents, 5000, "used up by the run that started");
  assert.deepEqual((await sam.me()).account.usage, { runs: 2, centsPerRun: 5000, chargedCents: 9000 });
  assert.deepEqual(body(await sam.redeem("SPRING20")).error, "promotion_redeemed", "once an account");
  assert.equal(body(await t.owner.list()).promotions[0].runRedemptions, 1);
  assert.equal(spring.code, "SPRING20");
});

test("a declined run gives the code back; a repeating code takes off every run for its months; Pro's codes are Stripe Checkout's", async () => {
  const t = setUp();
  await t.account(OWNER, { plan: null });
  await t.account(SAM, { card: "declines" });
  await t.account(JO, { plan: "pro" });
  await t.promotion({ code: "ONCE10", amountOffCents: 1000 });
  await t.promotion({ code: "QUARTER", percentOff: 25, duration: "repeating", months: 3 });
  const sam = t.as(SAM);
  assert.equal((await sam.redeem("ONCE10")).statusCode, 200);
  assert.deepEqual(body(await sam.start(RUN(1))).error, "payment_declined");
  assert.equal((await sam.me()).account.promotion?.code, "ONCE10", "nothing charged, nothing used");
  t.stripe.card("cus_0b".replace("0b", SAM.slice(-2)), "pays");
  assert.equal((await t.ran(sam, RUN(2))).amountCents, 4000);
  // Then a repeating code: every run until its 3 months are over.
  assert.equal((await sam.redeem("QUARTER")).statusCode, 200);
  assert.equal((await sam.me()).account.promotion.until, "2027-01-14T12:00:00Z");
  t.at("2026-10-16T12:00:00Z");
  assert.equal((await t.ran(sam, RUN(3))).amountCents, 3750);
  t.at("2026-12-20T12:00:00Z");
  assert.equal((await t.ran(sam, RUN(4))).amountCents, 3750);
  t.at("2027-01-15T12:00:00Z");
  assert.equal((await t.ran(sam, RUN(5))).amountCents, 5000);
  // Pro's account enters codes on Stripe's checkout page.
  assert.deepEqual(body(await t.as(JO).redeem("QUARTER")).error, "promotion_not_for_plan");
});

test("a code's most counts Stripe's checkouts and the runs together; the last one ends it in Stripe", async () => {
  const t = setUp();
  await t.account(OWNER, { plan: null });
  await t.account(SAM);
  await t.account(JO);
  const { id } = await t.promotion({ code: "TWO", percentOff: 10, maxRedemptions: 2 });
  t.stripe.promotionCodes.get(id)!.timesRedeemed = 1;
  assert.equal((await t.as(SAM).redeem("TWO")).statusCode, 200);
  assert.equal(t.stripe.promotionCodes.get(id)?.active, false, "used up: no checkout takes it");
  assert.deepEqual(body(await t.as(JO).redeem("TWO")).error, "promotion_used_up");
  const { id: other } = await t.promotion({ code: "ONE", percentOff: 10, maxRedemptions: 1 });
  t.stripe.promotionCodes.get(other)!.timesRedeemed = 1;
  assert.deepEqual(body(await t.as(JO).redeem("ONE")).error, "promotion_used_up");
  await t.promotion({ code: "LATE", percentOff: 10, expiresAt: "2026-10-15T00:00:00Z" });
  t.at("2026-10-16T00:00:00Z");
  assert.deepEqual(body(await t.as(JO).redeem("LATE")).error, "promotion_ended");
});

test("each account has a referral code and link; a new account enters a friend's before it chooses a plan, once, never its own or one used on its computer", async () => {
  process.env.DOWNLOADS_URL = "https://d1example.cloudfront.net/";
  const t = setUp();
  await t.account(SAM);
  await t.account(JO, { plan: null, machineKey: JOS_PC });
  const sam = (await t.as(SAM).me()).account.referral;
  assert.deepEqual(sam, { code: FIRST, link: `https://d1example.cloudfront.net/billing/refer.html?code=${FIRST}`, referrals: 0, earnedCents: 0, creditCents: 0, referredBy: null, canEnterCode: false });
  assert.equal((await t.as(SAM).me()).account.referral.code, FIRST, "made once");
  assert.deepEqual([...(t.memory.item(`USER#${SAM}`, "ACCOUNT")?.computers as Set<string>)], [await computer(SAMS_MAC)], "the computer it asks from");
  const jo = t.as(JO, { machineKey: JOS_PC });
  // The code as people type it.
  assert.equal(referralCodeOf(" rak7-q2m9 "), FIRST);
  assert.equal(referralCodeOf("RAK7Q2M0"), null, "no 0, 1, I, L or O");
  assert.deepEqual(body(await jo.claim("ZZZZZZZZ")).error, "referral_code_unknown");
  const own = (await jo.me()).account.referral.code;
  assert.deepEqual(body(await jo.claim(own)).error, "referral_own_code");
  // Jo's account used on Sam's computer once: refused.
  await t.as(JO, { machineKey: SAMS_MAC }).me();
  assert.deepEqual(body(await jo.claim(FIRST)).error, "referral_same_computer");
  t.memory.put(`USER#${JO}`, "ACCOUNT", { computers: new Set([await computer(JOS_PC)]) });
  assert.deepEqual(body(await t.as(JO, { machineKey: null }).claim(FIRST)).error, "computer_unidentified");
  const claimed = await jo.claim(FIRST.toLowerCase());
  assert.deepEqual([claimed.statusCode, body(claimed)], [200, { referral: { code: FIRST, state: "PENDING" } }]);
  assert.deepEqual((await jo.me()).account.referral.referredBy, { code: FIRST, state: "PENDING" });
  assert.equal((await jo.me()).account.referral.canEnterCode, false);
  assert.deepEqual(body(await jo.claim(FIRST)).error, "referral_exists");
  // An account on a plan already can't; nor the owner's.
  assert.deepEqual(body(await t.as(SAM).claim(own)).error, "referral_too_late");
  // Sam can't enter Jo's code back: one referral between two accounts.
  await t.memory.accounts.record(SAM);
  t.memory.remove(`USER#${SAM}`, "SUBSCRIPTION");
  assert.deepEqual(body(await t.as(SAM, { machineKey: JOS_PC.replace("z", "y") }).claim(own)).error, "referral_mutual");
  await t.account(OWNER, { plan: null });
  assert.deepEqual(body(await t.as(OWNER, { owner: true }).claim(FIRST)).error, "billing_exempt");
  assert.equal((await t.as(OWNER, { owner: true }).me()).account.referral, null);
  // Codes are made of letters no one misreads.
  for (let i = 0; i < 50; i++) assert.ok([...newReferralCode()].every((letter) => CODE_LETTERS.includes(letter)));
  assert.equal(referralLink("K7Q2M9XD", {}), null, "no downloads URL, no link");
});

test("a referred Run account's first run begun credits the friend $50 once, which the friend's next runs take off", async () => {
  const t = setUp();
  await t.account(SAM);
  await t.account(JO, { plan: null, machineKey: JOS_PC });
  const code = (await t.as(SAM).me()).account.referral.code;
  const jo = t.as(JO, { machineKey: JOS_PC });
  assert.equal((await jo.claim(code)).statusCode, 200);
  // Jo moves to Run with a card of their own, and runs.
  t.memory.put(`USER#${JO}`, "SUBSCRIPTION", { status: "ACTIVE", plan: "run", provider: "stripe", cancelAtPeriodEnd: false, lastEventAt: "2026-10-14T00:00:00Z" });
  await t.memory.accounts.record(JO);
  t.memory.put(`USER#${JO}`, "ACCOUNT", { providerCustomerId: "cus_jo", GSI1PK: "CUSTOMER#stripe#cus_jo", GSI1SK: `USER#${JO}` });
  t.stripe.customers.set("cus_jo", { userId: JO, email: null });
  t.stripe.card("cus_jo");
  // Charged and refunded: no payment kept, no credit.
  await jo.start(RUN(1));
  await jo.refund(RUN(1));
  assert.equal((await t.as(SAM).me()).account.referral.creditCents, 0);
  await t.ran(jo, RUN(2));
  assert.deepEqual(t.memory.item(`USER#${JO}`, "REFERRED"), { referrerId: SAM, code, referredAt: "2026-10-14T12:00:00Z", state: "CREDITED", paidAt: "2026-10-14T12:00:00Z", settledAt: "2026-10-14T12:00:00Z" });
  assert.deepEqual((await t.as(SAM).me()).account.referral, { code, link: (await t.as(SAM).me()).account.referral.link, referrals: 1, earnedCents: 5000, creditCents: 5000, referredBy: null, canEnterCode: false });
  t.at("2026-10-16T12:00:00Z");
  await t.ran(jo, RUN(3));
  assert.equal((await t.as(SAM).me()).account.referral.earnedCents, 5000, "one credit a referred account");
  assert.deepEqual(t.memory.keys().filter((key) => key.startsWith("OWEDREFERRALS|")), []);
  // Sam's next runs: $49.50 of it the first, the rest of $0.50 the next; then Run's price again.
  const sam = t.as(SAM);
  assert.deepEqual(await t.ran(sam, RUN(4)), { id: RUN(4), charged: true, reason: "new_run", amountCents: 50, listCents: 5000, promotion: null, creditCents: 4950 });
  t.at("2026-10-18T12:00:00Z");
  assert.equal((await t.ran(sam, RUN(5))).amountCents, 4950);
  t.at("2026-10-19T12:00:00Z");
  assert.equal((await t.ran(sam, RUN(6))).amountCents, 5000);
  assert.equal((await sam.me()).account.referral.creditCents, 0);
  // A declined run's credits come back.
  t.memory.put(`USER#${SAM}`, "CREDITS", { balanceCents: 1000 });
  t.stripe.card(`cus_${SAM.slice(-2)}`, "declines");
  t.at("2026-10-20T12:00:00Z");
  assert.deepEqual(body(await sam.start(RUN(7))).error, "payment_declined");
  assert.equal((await sam.me()).account.referral.creditCents, 1000);
});

test("a referral between accounts that share a card, or turned out to share a computer, is refused when the payment comes", async () => {
  const t = setUp();
  await t.account(SAM);
  const code = (await t.as(SAM).me()).account.referral.code;
  for (const [who, why] of [[JO, "same_payment_method"], [OWNER.replace("0a", "0d"), "same_computer"]] as const) {
    await t.account(who, { plan: null, machineKey: JOS_PC });
    const them = t.as(who, { machineKey: JOS_PC });
    assert.equal((await them.claim(code)).statusCode, 200);
    t.memory.put(`USER#${who}`, "SUBSCRIPTION", { status: "ACTIVE", plan: "run", provider: "stripe", cancelAtPeriodEnd: false, lastEventAt: "2026-10-14T00:00:00Z" });
    const customer = `cus_${who.slice(-2)}`;
    await t.memory.accounts.record(who);
    t.memory.put(`USER#${who}`, "ACCOUNT", { providerCustomerId: customer });
    t.stripe.customers.set(customer, { userId: who, email: null });
    t.stripe.card(customer);
    if (why === "same_payment_method") t.stripe.fingerprints.set(customer, ["fp_shared", "fp_own"]);
    if (why === "same_payment_method") t.stripe.fingerprints.set(`cus_${SAM.slice(-2)}`, ["fp_shared"]);
    // Used on Sam's computer after the code was entered.
    else await t.as(who, { machineKey: SAMS_MAC }).me();
    await t.ran(them, RUN(who === JO ? 1 : 2));
    assert.deepEqual([t.memory.item(`USER#${who}`, "REFERRED")?.state, t.memory.item(`USER#${who}`, "REFERRED")?.reason], ["REFUSED", why]);
  }
  assert.equal((await t.as(SAM).me()).account.referral.earnedCents, 0);
});

test("a referral the begin couldn't credit is owed, and the hourly sweep credits it", async () => {
  const t = setUp();
  await t.account(SAM);
  await t.account(JO, { plan: null, machineKey: JOS_PC });
  const code = (await t.as(SAM).me()).account.referral.code;
  const jo = t.as(JO, { machineKey: JOS_PC });
  await jo.claim(code);
  t.memory.put(`USER#${JO}`, "SUBSCRIPTION", { status: "ACTIVE", plan: "run", provider: "stripe", cancelAtPeriodEnd: false, lastEventAt: "2026-10-14T00:00:00Z" });
  t.memory.put(`USER#${JO}`, "ACCOUNT", { providerCustomerId: "cus_jo" });
  t.stripe.customers.set("cus_jo", { userId: JO, email: null });
  t.stripe.card("cus_jo");
  t.stripe.failing.add("cardFingerprints");
  await t.ran(jo, RUN(1));
  assert.deepEqual(t.memory.keys().filter((key) => key.startsWith("OWEDREFERRALS|")), [`OWEDREFERRALS|2026-10-14T12:00:00Z#${JO}`], "the run began anyway");
  assert.equal((await t.as(SAM).me()).account.referral.creditCents, 0);
  await assert.rejects(t.sweep(), /1 referral couldn't be settled/);
  t.stripe.failing.delete("cardFingerprints");
  const swept = await t.sweep();
  assert.equal(swept.settled.referral_credited, 1);
  assert.equal((await t.as(SAM).me()).account.referral.creditCents, 5000);
  assert.deepEqual(t.memory.keys().filter((key) => key.startsWith("OWEDREFERRALS|")), []);
  // One left over from a referral settled already is forgotten.
  t.memory.put("OWEDREFERRALS", `2026-10-14T13:00:00Z#${JO}`, { userId: JO, paidAt: "2026-10-14T13:00:00Z", expiresAt: 0 });
  assert.equal((await t.sweep()).settled.referral_none, 1);
  assert.deepEqual(t.memory.keys().filter((key) => key.startsWith("OWEDREFERRALS|")), []);
});

test("an invoice paid by a referred Pro account credits the friend; a renewal's draft takes the account's credits on its customer's balance, once", async () => {
  const t = setUp();
  await t.account(SAM, { plan: "pro" });
  await t.account(JO, { plan: null, machineKey: JOS_PC });
  const code = (await t.as(SAM).me()).account.referral.code;
  assert.equal((await t.as(JO, { machineKey: JOS_PC }).claim(code)).statusCode, 200);
  t.memory.put(`USER#${JO}`, "ACCOUNT", { providerCustomerId: "cus_jo", GSI1PK: "CUSTOMER#stripe#cus_jo", GSI1SK: `USER#${JO}` });
  t.stripe.customers.set("cus_jo", { userId: JO, email: null });
  t.stripe.card("cus_jo");
  // A first invoice of nothing (a 100% code) is no payment.
  t.stripe.invoices.set("in_free", { id: "in_free", customerId: "cus_jo", subscriptionId: "sub_jo", status: "paid", totalCents: 0, amountPaidCents: 0 });
  assert.equal((await t.deliver({ type: "invoice.paid", invoiceId: "in_free", customerId: "cus_jo" })).statusCode, 200);
  assert.equal(t.memory.item(`USER#${JO}`, "REFERRED")?.state, "PENDING");
  t.stripe.invoices.set("in_1", { id: "in_1", customerId: "cus_jo", subscriptionId: "sub_jo", status: "paid", totalCents: 19900, amountPaidCents: 19900 });
  for (let i = 0; i < 2; i++) assert.equal((await t.deliver({ type: "invoice.paid", invoiceId: "in_1", customerId: "cus_jo" })).statusCode, 200);
  assert.equal(t.memory.item(`USER#${JO}`, "REFERRED")?.state, "CREDITED");
  assert.deepEqual(t.memory.item(`USER#${SAM}`, "CREDITS"), { balanceCents: 5000, earnedCents: 5000, referrals: 1 });
  // Sam's renewal drafted: $50 of its $199 on Sam's customer balance, which Stripe takes off it as it finalizes.
  t.stripe.invoices.set("in_renew", { id: "in_renew", customerId: "cus_0b", subscriptionId: "sub_0b", status: "draft", totalCents: 19900, amountPaidCents: 0 });
  for (let i = 0; i < 2; i++) assert.equal((await t.deliver({ type: "invoice.created", invoiceId: "in_renew", customerId: "cus_0b" })).statusCode, 200);
  assert.deepEqual(t.stripe.balances.get("cus_0b"), [{ id: t.stripe.balances.get("cus_0b")?.[0]?.id, invoiceId: "in_renew", cents: 5000 }], "once, however many times it comes");
  assert.deepEqual(t.memory.item(`USER#${SAM}`, "CREDITS"), { balanceCents: 0, earnedCents: 5000, referrals: 1 });
  // Nothing left: the next draft is left as it is; one finalized already, or of no subscription, too.
  t.memory.put(`USER#${SAM}`, "CREDITS", { balanceCents: 30000 });
  t.stripe.invoices.set("in_open", { id: "in_open", customerId: "cus_0b", subscriptionId: "sub_0b", status: "open", totalCents: 19900, amountPaidCents: 0 });
  await t.deliver({ type: "invoice.created", invoiceId: "in_open", customerId: "cus_0b" });
  assert.equal(t.stripe.balances.get("cus_0b")?.length, 1);
  // A credit bigger than the invoice: as much as its total, the rest kept for the next.
  t.stripe.invoices.set("in_next", { id: "in_next", customerId: "cus_0b", subscriptionId: "sub_0b", status: "draft", totalCents: 19900, amountPaidCents: 0 });
  await t.deliver({ type: "invoice.created", invoiceId: "in_next", customerId: "cus_0b" });
  assert.deepEqual([t.stripe.balances.get("cus_0b")?.[1]?.cents, t.memory.item(`USER#${SAM}`, "CREDITS")?.balanceCents], [19900, 10100]);
  // Stripe not answering: 500, so Stripe sends it again, and the credits taken are then put on the balance.
  t.stripe.invoices.set("in_retry", { id: "in_retry", customerId: "cus_0b", subscriptionId: "sub_0b", status: "draft", totalCents: 19900, amountPaidCents: 0 });
  t.stripe.failing.add("creditCustomer");
  assert.equal((await t.deliver({ type: "invoice.created", invoiceId: "in_retry", customerId: "cus_0b" })).statusCode, 500);
  t.stripe.failing.delete("creditCustomer");
  assert.equal((await t.deliver({ type: "invoice.created", invoiceId: "in_retry", customerId: "cus_0b" })).statusCode, 200);
  assert.deepEqual([t.stripe.balances.get("cus_0b")?.[2]?.cents, t.memory.item(`USER#${SAM}`, "CREDITS")?.balanceCents], [10100, 0]);
});

type Command = DeleteCommand | GetCommand | PutCommand | QueryCommand | TransactWriteCommand | UpdateCommand;

test("in DynamoDB: a referral's items, its credit in the friend's CREDITS, and a code's redemptions counted against its most; no bare reserved word", async () => {
  const sent: Command[] = [];
  let answer: (command: Command) => unknown = () => ({});
  const client: Sender = {
    async send(command) {
      sent.push(command);
      return answer(command);
    },
  };
  const T = "prequal-checker-test";
  const rewards = tableRewards(T, client);
  assert.equal(await rewards.claimReferral("u", { referrerId: "f", code: "CODE1AAA", referredAt: "t", state: "PENDING" }), "written");
  assert.deepEqual(sent.at(-1)?.input, { TableName: T, Item: { PK: "USER#u", SK: "REFERRED", referrerId: "f", code: "CODE1AAA", referredAt: "t", state: "PENDING" }, ConditionExpression: "attribute_not_exists(PK)" });
  await rewards.markReferralPaid("u", "2026-10-14T12:00:00Z");
  assert.deepEqual((sent.at(-1) as TransactWriteCommand).input.TransactItems?.[1], { Put: { TableName: T, Item: { PK: "OWEDREFERRALS", SK: "2026-10-14T12:00:00Z#u", userId: "u", paidAt: "2026-10-14T12:00:00Z", expiresAt: 1_791_979_200 + 90 * 86_400 } } });
  await rewards.settleReferral("u", { state: "CREDITED", at: "t2", paidAt: "2026-10-14T12:00:00Z", referrerId: "f", cents: 5000 });
  assert.deepEqual((sent.at(-1) as TransactWriteCommand).input.TransactItems?.slice(1), [
    { Delete: { TableName: T, Key: { PK: "OWEDREFERRALS", SK: "2026-10-14T12:00:00Z#u" } } },
    { Update: { TableName: T, Key: { PK: "USER#f", SK: "CREDITS" }, UpdateExpression: "ADD balanceCents :cents, earnedCents :cents, referrals :one", ExpressionAttributeValues: { ":cents": 5000, ":one": 1 } } },
  ]);
  await rewards.settleReferral("u", { state: "REFUSED", reason: "same_computer", at: "t2", paidAt: "p", referrerId: "f", cents: 5000 });
  assert.equal((sent.at(-1) as TransactWriteCommand).input.TransactItems?.length, 2, "a refusal credits nothing");
  await rewards.useCredit("u", { invoiceId: "in_1", customerId: "cus_1", cents: 5000, at: "t" });
  assert.deepEqual((sent.at(-1) as TransactWriteCommand).input.TransactItems?.[1], { Update: { TableName: T, Key: { PK: "USER#u", SK: "CREDITS" }, UpdateExpression: "SET balanceCents = balanceCents - :cents", ConditionExpression: "balanceCents >= :cents", ExpressionAttributeValues: { ":cents": 5000 } } });
  const promotion: PromotionItem = { promotionCodeId: "promo_1", code: "SPRING", percentOff: 20, duration: "once", redeemedAt: "t" };
  assert.equal(await rewards.redeemPromotion("u", promotion, 3), "redeemed");
  assert.deepEqual((sent.at(-1) as TransactWriteCommand).input.TransactItems, [
    { Put: { TableName: T, Item: { PK: "USER#u", SK: "PROMOTION#promo_1", code: "SPRING", percentOff: 20, duration: "once", redeemedAt: "t" }, ConditionExpression: "attribute_not_exists(PK)" } },
    { Update: { TableName: T, Key: { PK: "PROMO#promo_1", SK: "COUNT" }, UpdateExpression: "SET code = :code ADD runRedemptions :one", ConditionExpression: "attribute_not_exists(runRedemptions) OR runRedemptions < :room", ExpressionAttributeValues: { ":code": "SPRING", ":one": 1, ":room": 3 } } },
  ]);
  answer = () => {
    throw new TransactionCanceledException({ message: "cancelled", $metadata: {}, CancellationReasons: [{ Code: "None" }, { Code: "ConditionalCheckFailed" }] });
  };
  assert.equal(await rewards.redeemPromotion("u", promotion, 3), "used_up");
  answer = () => {
    throw new TransactionCanceledException({ message: "cancelled", $metadata: {}, CancellationReasons: [{ Code: "ConditionalCheckFailed" }, { Code: "None" }] });
  };
  assert.equal(await rewards.redeemPromotion("u", promotion, null), "redeemed_before");
  answer = () => ({ Items: [{ PK: "USER#u", SK: "PROMOTION#promo_1", code: "SPRING", duration: "once", redeemedAt: "t" }, { PK: "USER#u", SK: "PROMOTION#promo_2" }], Item: { PK: "USER#u", SK: "CREDITS", balanceCents: 10 } });
  assert.deepEqual(await rewards.wallet("u"), { credits: { balanceCents: 10 }, promotions: [{ promotionCodeId: "promo_1", code: "SPRING", duration: "once", redeemedAt: "t" }] }, "a key-only item, a code given back after it was replaced, is nothing");
  for (const command of sent) {
    const input = command.input as Record<string, unknown> & { TransactItems?: Array<Record<string, Record<string, unknown> | undefined>> };
    for (const part of input.TransactItems ? input.TransactItems.flatMap((item) => Object.values(item)) : [input]) {
      const text = ["UpdateExpression", "ConditionExpression", "KeyConditionExpression", "FilterExpression"].map((name) => String(part?.[name] ?? "")).join(" ");
      assert.deepEqual(reservedIn(text), [], text);
    }
  }
});
