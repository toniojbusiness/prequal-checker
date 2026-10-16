// Promo codes and referrals in the app (src/main/api/rewardsService.ts, promotionService.ts):
// against a local HTTP server standing in for the backend's GET /me, POST /referrals/claim, POST
// /promotions/redeem and the /admin/promotions routes; and what the Account card and the Admin
// view's Promotions panel say of them (src/shared/plan.ts, src/renderer/promotions.ts). What a code
// gives, and who may, is the backend's to say.
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, test } from "node:test";
import { ApiClient } from "../src/main/api/apiClient";
import { PromotionService, requestOf, UNKNOWN_PROMOTIONS } from "../src/main/api/promotionService";
import { promoCodeOf, referralCodeOf, RewardsService, UNKNOWN_REWARDS } from "../src/main/api/rewardsService";
import { SubscriptionService } from "../src/main/api/subscriptionService";
import { amountOffOf } from "../src/renderer/promotions";
import { discountWords, promotionWords, runsSoFar } from "../src/shared/plan";
import type { NewPromotion } from "../src/shared/types";

type Handler = (req: IncomingMessage, res: ServerResponse, body: string) => void;
let routes: Record<string, Handler> = {};
let seen: Array<{ method: string; url: string; body: string }> = [];
let server: Server;
let base = "";
const json = (status: number, value: unknown): Handler => (_req, res) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(value));
};

beforeEach(async () => {
  routes = {};
  seen = [];
  server = createServer((req, res) => {
    const request = { method: req.method ?? "", url: req.url ?? "", body: "" };
    seen.push(request);
    req.on("data", (chunk: Buffer) => (request.body += chunk.toString()));
    req.on("end", () => (routes[`${request.method} ${request.url}`] ?? json(500, { error: "no_answer" }))(req, res, request.body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const api = () => new ApiClient({ baseUrl: base, token: async () => "token", retryDelayMs: 1 });
const REFERRAL = { code: "K7Q2M9XD", link: "https://d1example.cloudfront.net/billing/refer.html?code=K7Q2M9XD", referrals: 1, earnedCents: 5000, creditCents: 5000, referredBy: null, canEnterCode: true };
const me = (account: Record<string, unknown>) => json(200, { userId: "u", terms: { current: "2026-10", accepted: "2026-10" }, account: { state: "TRIAL", plan: "pro", access: { allowed: true, reason: "trial" }, trial: null, subscription: null, usage: null, role: null, tester: null, business: null, referral: REFERRAL, promotion: null, ...account } });
const rewardsOf = () => {
  const client = api();
  const subscription = new SubscriptionService(client, { signedIn: () => true });
  return { rewards: new RewardsService(client, subscription, () => true), subscription };
};

test("the referral link and credits are GET /me's, whoever asked; signed out or unsaid, nothing is known", async () => {
  routes["GET /me"] = me({});
  const { rewards, subscription } = rewardsOf();
  const told: unknown[] = [];
  rewards.onChange((view) => told.push(view));
  assert.deepEqual(await rewards.current(), {
    state: "ready",
    referral: { code: "K7Q2M9XD", link: REFERRAL.link, referrals: 1, earnedCents: 5000, creditCents: 5000 },
    referredBy: null,
    canEnterCode: true,
    promotion: null,
    canRedeem: false,
    notice: null,
  });
  assert.equal(rewards.link(), REFERRAL.link);
  // The access gate's own GET /me tells it too.
  routes["GET /me"] = me({ plan: "run", state: "ACTIVE", usage: { runs: 0, centsPerRun: 5000, chargedCents: 0 }, promotion: { code: "SPRING20", percentOff: 20, amountOffCents: null, duration: "once", months: null, until: null } });
  await subscription.current();
  assert.deepEqual([(told.at(-1) as { promotion: unknown }).promotion, (told.at(-1) as { canRedeem: boolean }).canRedeem], [{ code: "SPRING20", words: "20% off your next run" }, false]);
  const signedOut = new RewardsService(api(), new SubscriptionService(api(), { signedIn: () => false }), () => false);
  assert.deepEqual(await signedOut.current(), UNKNOWN_REWARDS);
  routes["GET /me"] = me({ referral: null });
  const owner = rewardsOf();
  assert.equal((await owner.rewards.current()).state, "unknown", "the owner's: no referrals");
});

test("a friend's code and a promo code are sent as the backend takes them, and each refusal is said in words", async () => {
  routes["GET /me"] = me({ plan: "run", state: "ACTIVE", usage: { runs: 0, centsPerRun: 5000 } });
  const { rewards } = rewardsOf();
  await rewards.current();
  assert.equal(referralCodeOf(" k7q2-m9xd "), "K7Q2M9XD");
  for (const bad of ["K7Q2M9X0", "K7Q2M9X", "K7Q2M9XDD", "I7Q2M9XD"]) assert.equal(referralCodeOf(bad), null, bad);
  assert.equal((await rewards.enterReferralCode("nope")).notice, "A referral code is 8 letters and numbers, like K7Q2M9XD.");
  routes["POST /referrals/claim"] = json(200, { referral: { code: "K7Q2M9XD", state: "PENDING" } });
  assert.equal((await rewards.enterReferralCode("k7q2m9xd")).notice, "Referral code K7Q2M9XD entered. Your friend gets a $50 credit once you make your first payment.");
  assert.equal(seen.find((r) => r.url === "/referrals/claim")?.body, '{"code":"K7Q2M9XD"}');
  for (const [error, words] of [
    ["referral_code_unknown", /isn't anyone's referral code/],
    ["referral_own_code", /your own referral code/],
    ["referral_same_computer", /used on this computer/],
    ["referral_too_late", /before choosing a plan/],
    ["referral_exists", /entered a referral code already/],
  ] as const) {
    routes["POST /referrals/claim"] = json(409, { error });
    assert.match((await rewards.enterReferralCode("K7Q2M9XD")).notice ?? "", words, error);
  }
  assert.equal(promoCodeOf(" spring-20 "), "SPRING-20");
  assert.equal(promoCodeOf("no spaces"), null);
  routes["POST /promotions/redeem"] = json(200, { promotion: { code: "QUARTER", percentOff: null, amountOffCents: 1000, duration: "repeating", months: 3, until: "2027-01-14T12:00:00Z" } });
  assert.equal((await rewards.redeemPromotion("quarter")).notice, "QUARTER applied: $10 off each run until Jan 14.");
  for (const [error, words] of [
    ["promotion_not_found", /isn't valid/],
    ["promotion_ended", /has ended/],
    ["promotion_used_up", /as many times as it may be/],
    ["promotion_redeemed", /used that promo code already/],
    ["promotion_active", /already applied/],
    ["promotion_not_for_plan", /Stripe's checkout page/],
  ] as const) {
    routes["POST /promotions/redeem"] = json(409, { error });
    assert.match((await rewards.redeemPromotion("SPRING20")).notice ?? "", words, error);
  }
});

test("the owner's promo codes: listed, made as the backend checks them, ended; refusals in words", async () => {
  const code = { id: "promo_1", code: "FIRSTMONTH20", percentOff: 20, amountOffCents: null, duration: "once", months: null, expiresAt: null, maxRedemptions: null, redemptions: 3, runRedemptions: 1, state: "ACTIVE", createdAt: "2026-10-16T12:00:00Z" };
  routes["GET /admin/promotions"] = json(200, { promotions: [code, { id: "bad" }] });
  const service = new PromotionService(api(), () => true);
  const listed = await service.current();
  assert.deepEqual(listed.promotions, [{ id: "promo_1", code: "FIRSTMONTH20", percentOff: 20, amountOffCents: null, duration: "once", months: null, expiresAt: null, maxRedemptions: null, redemptions: 3, state: "ACTIVE", createdAt: "2026-10-16T12:00:00Z" }]);
  routes["POST /admin/promotions"] = json(200, { promotion: { ...code, id: "promo_2", code: "SPRING10", percentOff: null, amountOffCents: 1000, duration: "repeating", months: 3, createdAt: "2026-10-17T12:00:00Z" } });
  const made = await service.create({ code: "spring10", percentOff: null, amountOffCents: 1000, duration: "repeating", months: 3, lastDay: null, maxRedemptions: 100 });
  assert.equal(seen.find((r) => r.method === "POST" && r.url === "/admin/promotions")?.body, '{"code":"SPRING10","amountOffCents":1000,"duration":"repeating","months":3,"maxRedemptions":100}');
  assert.deepEqual(made.promotions.map((row) => row.code), ["SPRING10", "FIRSTMONTH20"]);
  assert.match(made.notice ?? "", /^SPRING10 made\./);
  routes["POST /admin/promotions"] = json(409, { error: "promotion_code_taken" });
  await assert.rejects(service.create({ code: "SPRING10", percentOff: 10, amountOffCents: null, duration: "once", months: null, lastDay: null, maxRedemptions: null }), /has that code already/);
  routes["POST /admin/promotions/promo_1/end"] = json(200, { promotion: { ...code, state: "ENDED" } });
  assert.equal((await service.end("promo_1")).promotions.find((row) => row.id === "promo_1")?.state, "ENDED");
  // What the backend would refuse is said before anything is sent.
  for (const [asked, words] of [
    [{ code: "no spaces" }, /3 to 20 letters/],
    [{ code: "OK1", percentOff: 0 }, /percent off from 1 to 100/],
    [{ code: "OK1", percentOff: null, amountOffCents: 0 }, /at least \$0\.01/],
    [{ code: "OK1", percentOff: 5, duration: "repeating", months: 40 }, /1 to 36/],
    [{ code: "OK1", percentOff: 5, maxRedemptions: 0 }, /how many times/],
    [{ code: "OK1", percentOff: 5, lastDay: "2020-01-01" }, /from today on/],
  ] as const) {
    const blank: NewPromotion = { code: "", percentOff: null, amountOffCents: null, duration: "once", months: null, lastDay: null, maxRedemptions: null };
    assert.throws(() => requestOf({ ...blank, ...asked }), words);
  }
  // Its last day ends as that day does here.
  const ends = requestOf({ code: "LATER", percentOff: 5, amountOffCents: null, duration: "once", months: null, lastDay: "2099-12-31", maxRedemptions: null }).expiresAt;
  assert.equal(ends, new Date(2100, 0, 1).toISOString().replace(/\.\d{3}Z$/, "Z"));
  routes["GET /admin/promotions"] = json(403, { error: "owner_required" });
  const refused = await new PromotionService(api(), () => true).current();
  assert.deepEqual([refused.state, refused.problem], ["offline", "Only the owner's account can manage promo codes."]);
  assert.deepEqual(await new PromotionService(api(), () => false).current(), UNKNOWN_PROMOTIONS);
});

test("what a code gives and the month's runs are said in words, the runs as charged after codes and credits", () => {
  assert.equal(discountWords({ percentOff: 20, amountOffCents: null }), "20% off");
  assert.equal(discountWords({ percentOff: null, amountOffCents: 1250 }), "$12.50 off");
  assert.equal(promotionWords({ percentOff: 20, amountOffCents: null, duration: "once", until: null }), "20% off your next run");
  assert.equal(promotionWords({ percentOff: null, amountOffCents: 1000, duration: "repeating", until: "2027-01-14T12:00:00Z" }), "$10 off each run until Jan 14");
  assert.equal(runsSoFar({ runs: 2, centsPerRun: 5000 }), "2 runs this month · $100 charged");
  assert.equal(runsSoFar({ runs: 3, centsPerRun: 5000, chargedCents: 9050 }), "3 runs this month · $90.50 charged");
  assert.equal(amountOffOf("$12.50"), 1250);
  assert.equal(amountOffOf("0.5"), 50);
  assert.equal(amountOffOf("1,000"), 100000);
  for (const bad of ["", "0", "abc", "1.234", "-5"]) assert.equal(amountOffOf(bad), null, bad);
});
