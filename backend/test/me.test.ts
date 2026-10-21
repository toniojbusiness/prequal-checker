import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { meHandler, type MeOptions } from "../src/handlers/me.ts";
import type { Accounts } from "../src/lib/accounts.ts";
import { computerKeyOf } from "../src/lib/computers.ts";
import { logger } from "../src/lib/log.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { signedIn } from "./events.ts";

const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const claims = { sub: "user-123", token_use: "access" };
const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
/** Machine keys as the app makes them: an HMAC of a machine id, base64url. */
const machineKey = (id: string) => createHmac("sha256", "app").update(id).digest("base64url");
const THIS_COMPUTER = machineKey("this computer");
const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });
const at = (iso: string) => () => new Date(iso);
/** Referral codes made in turn: REF1, REF2, ... */
let codes = 0;
const options = (more: MeOptions = {}): MeOptions => ({ now: at("2026-10-14T12:00:00.250Z"), computerKey: async (key) => computerKeyOf(key, "backend-secret-of-the-tests-0123456789"), newCode: () => `REF${++codes}`, log: quiet, ...more });
const me = (accounts: Accounts, more: MeOptions = {}) => meHandler(() => accounts, options(more));
const ask = (accounts: Accounts, request: { sub?: string; key?: string | null; more?: MeOptions } = {}) =>
  me(accounts, request.more)(signedIn("GET /me", { ...claims, sub: request.sub ?? "user-123" }, { headers: { "x-installation-id": INSTALLATION, ...(request.key === null ? {} : { "x-machine-key": request.key ?? THIS_COMPUTER }) } }));
const accept = (accounts: Accounts, userId = "user-123", version = CURRENT_TERMS) => accounts.acceptTerms(userId, { version, at: "2026-10-14T11:59:00Z", installationId: null, network: null });

test("GET /me says who the caller of an access token is, and that a new account has accepted no terms and may do nothing yet", async () => {
  const { accounts, keys } = memoryAccounts();
  const response = await meHandler(() => accounts, options())(signedIn("GET /me", { sub: "user-123", token_use: "access", client_id: "client" }));
  assert.equal(response.statusCode, 200);
  assert.deepEqual(body(response), {
    userId: "user-123",
    terms: { current: CURRENT_TERMS, accepted: null },
    account: { state: "EXPIRED", plan: null, access: { allowed: false, reason: "terms_required" }, trial: null, subscription: null, usage: null, role: null, tester: null, business: null, referral: null, promotion: null },
    entitlements: null,
  });
  assert.deepEqual(keys(), [], "nothing is written before the terms are accepted");
});

test("GET /me says which terms the account accepted", async () => {
  const { accounts } = memoryAccounts();
  await accept(accounts, "user-123", "2025-01");
  assert.deepEqual(body(await ask(accounts)).terms, { current: CURRENT_TERMS, accepted: "2025-01" });
  assert.equal(body(await ask(accounts)).account.trial, null, "no trial for an account that hasn't accepted the current terms");
  await accept(accounts);
  assert.deepEqual(body(await ask(accounts)).terms, { current: CURRENT_TERMS, accepted: CURRENT_TERMS });
});

test("the first GET /me after the terms are accepted starts a Pro trial of 30 sign-ups, once", async () => {
  const { accounts, item, put } = memoryAccounts();
  await accept(accounts);
  const first = body(await ask(accounts));
  const code = first.account.referral.code;
  assert.deepEqual(first.account, {
    state: "TRIAL",
    plan: "pro",
    access: { allowed: true, reason: "trial" },
    trial: { plan: "pro", startedAt: "2026-10-14T12:00:00Z", signups: 30, signupsUsed: 0, signupsLeft: 30 },
    subscription: null,
    usage: null,
    role: null,
    tester: null,
    business: null,
    // Its referral code, made now, and no friend's entered yet: it may enter one until it chooses a plan.
    referral: { code, link: null, referrals: 0, earnedCents: 0, creditCents: 0, referredBy: null, canEnterCode: true },
    promotion: null,
  });
  assert.match(code, /^REF\d+$/);
  assert.deepEqual(item(`REFERRALCODE#${code}`, "CODE"), { userId: "user-123", createdAt: "2026-10-14T12:00:00Z" });
  // Pro's computers, for any number of profiles.
  assert.deepEqual(first.entitlements, { maxDevices: 2, maxProfiles: null, swapsPer30Days: 2 });
  const computer = computerKeyOf(THIS_COMPUTER, "backend-secret-of-the-tests-0123456789");
  assert.deepEqual(item("USER#user-123", "TRIAL"), { plan: "pro", startedAt: "2026-10-14T12:00:00Z", signups: 30, signupsUsed: 0, computer, installationId: INSTALLATION });
  assert.deepEqual(item(`TRIALCOMPUTER#${computer}`, "CLAIM"), { userId: "user-123", claimedAt: "2026-10-14T12:00:00Z" });
  // A week later, the same trial, its sign-ups still there: no second one starts, and time doesn't end it.
  const later = body(await ask(accounts, { more: { now: at("2026-10-21T13:00:00Z") } }));
  assert.deepEqual([later.account.state, later.account.trial.startedAt, later.account.trial.signupsLeft], ["TRIAL", "2026-10-14T12:00:00Z", 30]);
  // From another computer, still the same trial.
  assert.equal(body(await ask(accounts, { key: machineKey("another computer") })).account.trial.startedAt, "2026-10-14T12:00:00Z");
  // Once its sign-ups are used, and the hour after the last is over, the account is expired: the trial doesn't start again.
  put("USER#user-123", "TRIAL", { signupsUsed: 30, usedUpAt: "2026-10-14T12:30:00Z" });
  const over = body(await ask(accounts, { key: machineKey("a third computer"), more: { now: at("2026-10-14T13:30:00Z") } }));
  assert.deepEqual([over.account.state, over.account.access], ["EXPIRED", { allowed: false, reason: "trial_ended" }]);
  assert.deepEqual([over.account.trial.signupsUsed, over.account.trial.signupsLeft], [30, 0]);
});

test("a second account from the same computer gets no trial; from a computer that had none, it does", async () => {
  const { accounts, item } = memoryAccounts();
  await accept(accounts, "first");
  await accept(accounts, "second");
  assert.equal(body(await ask(accounts, { sub: "first" })).account.state, "TRIAL");
  const second = body(await ask(accounts, { sub: "second" }));
  const { referral: _referral, ...account } = second.account;
  assert.deepEqual(account, { state: "EXPIRED", plan: null, access: { allowed: false, reason: "trial_used_on_this_computer" }, trial: null, subscription: null, usage: null, role: null, tester: null, business: null, promotion: null });
  assert.equal(second.entitlements, null);
  assert.equal(item("USER#second", "TRIAL"), undefined);
  // The refusal isn't kept: signed in on a computer that never had a trial, the account gets its own.
  assert.equal(body(await ask(accounts, { sub: "second", key: machineKey("a new computer") })).account.state, "TRIAL");
});

test("deleting the app's data doesn't give a computer a second trial: the machine key, not the installation, is what counts", async () => {
  const { accounts } = memoryAccounts();
  await accept(accounts, "first");
  await accept(accounts, "second");
  await ask(accounts, { sub: "first" });
  const fresh = await me(accounts)(signedIn("GET /me", { ...claims, sub: "second" }, { headers: { "x-installation-id": "11111111-2222-4333-8444-555555555555", "x-machine-key": THIS_COMPUTER } }));
  assert.equal(body(fresh).account.access.reason, "trial_used_on_this_computer");
});

test("GET /me's profiles: the people claimed, the plan's, the salt, and the person swaps left in 30 days, with when the next frees up", async () => {
  const { accounts, put } = memoryAccounts();
  await accept(accounts);
  put("USER#user-123", "SUBSCRIPTION", { status: "ACTIVE", plan: "pro", currentPeriodEnd: "2026-11-14T00:00:00Z" });
  put("USER#user-123", "ACCOUNT", { activeProfiles: 2, recentPersonSwaps: ["2026-09-01T00:00:00Z", "2026-10-01T00:00:00Z"] });
  const { salt, ...profiles } = body(await ask(accounts)).profiles;
  assert.match(salt, /^[A-Za-z0-9_-]{22}$/);
  assert.deepEqual(profiles, { used: 2, max: null, swapsPer30Days: 2, swapsLeft: 1, nextSwapAt: null }, "September's is older than 30 days");
  put("USER#user-123", "ACCOUNT", { recentPersonSwaps: ["2026-10-01T00:00:00Z", "2026-10-10T00:00:00Z"] });
  assert.deepEqual(body(await ask(accounts)).profiles.nextSwapAt, "2026-10-31T00:00:00Z");
});

test("without a machine key, or with one that isn't one, no trial starts, and nothing is written but the account's referral code", async () => {
  for (const key of [null, "", "not-a-key", `${THIS_COMPUTER}x`, "../../etc/passwd/../../etc/passwd/../../etc/pa"]) {
    const { accounts, keys, item } = memoryAccounts();
    await accept(accounts);
    const before = keys().length;
    const answer = body(await ask(accounts, { key }));
    assert.deepEqual([answer.account.state, answer.account.access.reason], ["EXPIRED", "computer_unidentified"], String(key));
    assert.deepEqual(keys().slice(before), [`REFERRALCODE#${answer.account.referral.code}|CODE`], String(key));
    assert.equal(item("USER#user-123", "ACCOUNT")?.computers, undefined, "no computer recorded");
  }
});

test("the owner's account (its token's owners group) is OWNER, with no limits, no plan and no trial started, whatever it has", async () => {
  const { accounts, item, put } = memoryAccounts();
  await accept(accounts);
  put("USER#user-123", "SUBSCRIPTION", { status: "EXPIRED", plan: "run" });
  for (const groups of ["[owners]", "[testers owners]", ["owners"]]) {
    const owner = body(await me(accounts)(signedIn("GET /me", { ...claims, "cognito:groups": groups }, { headers: { "x-installation-id": INSTALLATION, "x-machine-key": THIS_COMPUTER } })));
    assert.deepEqual([owner.account.state, owner.account.plan, owner.account.access, owner.account.role, owner.account.tester], ["OWNER", null, { allowed: true, reason: "owner" }, "owner", null], String(groups));
    assert.deepEqual(owner.entitlements, { maxDevices: null, maxProfiles: null, swapsPer30Days: null });
    assert.deepEqual([owner.device.swapsLeft, owner.profiles.max, owner.profiles.swapsLeft], [null, null, null]);
  }
  assert.equal(item("USER#user-123", "TRIAL"), undefined);
  // Nothing the app sends makes it the owner's: not a header, nor a group of another name, nor the claim on an ID token.
  for (const asked of [
    signedIn("GET /me", claims, { headers: { "x-installation-id": INSTALLATION, "x-owner": "true", "cognito:groups": "[owners]" } }),
    signedIn("GET /me", { ...claims, "cognito:groups": "[owner admins]" }, { headers: { "x-installation-id": INSTALLATION } }),
    signedIn("GET /me", { ...claims, "cognito:groups": "owners-in-name-only" }, { headers: { "x-installation-id": INSTALLATION } }),
  ]) {
    assert.equal(body(await me(accounts)(asked)).account.state, "EXPIRED");
  }
  assert.equal((await me(accounts)(signedIn("GET /me", { ...claims, token_use: "id", "cognito:groups": "[owners]" }))).statusCode, 401);
});

test("a tester's account is TESTER on Pro while its grant runs, starts no trial, and once the grant ends is expired: tester_ended", async () => {
  const { accounts, item, put } = memoryAccounts();
  await accept(accounts);
  put("USER#user-123", "TESTER", { grantedBy: "owner-id", grantedAt: "2026-10-14T10:00:00Z", endsAt: "2026-10-20T00:00:00Z" });
  const running = body(await ask(accounts));
  assert.deepEqual([running.account.state, running.account.plan, running.account.access, running.account.role], ["TESTER", "pro", { allowed: true, reason: "tester" }, "tester"]);
  assert.deepEqual(running.account.tester, { state: "ACTIVE", grantedAt: "2026-10-14T10:00:00Z", endsAt: "2026-10-20T00:00:00Z", cancelledAt: null });
  assert.deepEqual(running.entitlements, { maxDevices: 2, maxProfiles: 2, swapsPer30Days: 2 });
  // A tester's own, not Pro's: Pro's item changed leaves them; the account's own overrides count.
  put("PLAN#pro", "ENTITLEMENTS", { maxDevices: 5, maxProfiles: null, swapsPer30Days: 9 });
  assert.deepEqual(body(await ask(accounts)).entitlements, { maxDevices: 2, maxProfiles: 2, swapsPer30Days: 2 });
  put("USER#user-123", "ENTITLEMENTS", { maxProfiles: 4, reason: "a family" });
  assert.deepEqual(body(await ask(accounts)).entitlements, { maxDevices: 2, maxProfiles: 4, swapsPer30Days: 2 });
  put("USER#user-123", "ENTITLEMENTS", { maxProfiles: undefined, reason: undefined });
  const ended = body(await ask(accounts, { more: { now: at("2026-10-20T00:00:00Z") } }));
  assert.deepEqual([ended.account.state, ended.account.access, ended.account.role, ended.account.tester.state], ["EXPIRED", { allowed: false, reason: "tester_ended" }, null, "ENDED"]);
  put("USER#user-123", "TESTER", { cancelledAt: "2026-10-15T00:00:00Z", endsAt: undefined });
  const cancelled = body(await ask(accounts, { more: { now: at("2026-10-15T00:00:01Z") } }));
  assert.deepEqual([cancelled.account.state, cancelled.account.access.reason, cancelled.account.tester.state], ["EXPIRED", "tester_ended", "CANCELLED"]);
  assert.equal(item("USER#user-123", "TRIAL"), undefined, "a tester's ended grant is no trial's start");
});

test("the backend keeps its own key of the computer, never the machine key the app sent", async () => {
  const { accounts, keys, item } = memoryAccounts();
  await accept(accounts);
  await ask(accounts, { more: { computerKey: async (key) => computerKeyOf(key, "a-different-backend-secret-0123456789") } });
  assert.ok(!keys().some((key) => key.includes(THIS_COMPUTER)));
  assert.ok(!JSON.stringify(item("USER#user-123", "TRIAL")).includes(THIS_COMPUTER));
  assert.notEqual(item("USER#user-123", "TRIAL")?.computer, computerKeyOf(THIS_COMPUTER, "backend-secret-of-the-tests-0123456789"), "the key depends on the backend's secret");
});

test("no trial starts for an account that is disabled or already has a subscription", async () => {
  const { accounts, item, put } = memoryAccounts();
  await accept(accounts, "disabled");
  put("USER#disabled", "ACCOUNT", { disabledAt: "2026-10-14T11:00:00Z", disabledReason: "abuse" });
  const disabled = body(await ask(accounts, { sub: "disabled" }));
  assert.deepEqual([disabled.account.state, disabled.account.access], ["DISABLED", { allowed: false, reason: "account_disabled" }]);
  assert.equal(item("USER#disabled", "TRIAL"), undefined);

  await accept(accounts, "subscribed");
  put("USER#subscribed", "SUBSCRIPTION", { status: "ACTIVE", plan: "run", currentPeriodEnd: "2026-11-14T00:00:00Z", cancelAtPeriodEnd: false });
  const subscribed = body(await ask(accounts, { sub: "subscribed" }));
  assert.deepEqual(subscribed.account, {
    state: "ACTIVE",
    plan: "run",
    access: { allowed: true, reason: "subscription_active" },
    trial: null,
    subscription: { status: "ACTIVE", plan: "run", interval: null, currentPeriodEnd: "2026-11-14T00:00:00Z", cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, discount: null, nextChargeCents: null },
    // A subscription the admin script set for a test, not Stripe's: its runs aren't charged.
    usage: null,
    role: null,
    tester: null,
    business: null,
    // A plan chosen: too late to enter a friend's referral code.
    referral: { code: subscribed.account.referral.code, link: null, referrals: 0, earnedCents: 0, creditCents: 0, referredBy: null, canEnterCode: false },
    promotion: null,
  });
  assert.deepEqual(subscribed.entitlements, { maxDevices: 1, maxProfiles: null, swapsPer30Days: 2 });
  assert.equal(item("USER#subscribed", "TRIAL"), undefined);
  // The computer's trial is still there for an account that needs one.
  await accept(accounts, "third");
  assert.equal(body(await ask(accounts, { sub: "third" })).account.state, "TRIAL");
});

test("each subscription state is answered with its access decision", async () => {
  const cases: Array<[Record<string, unknown>, string, boolean, string, string | null]> = [
    [{ status: "ACTIVE" }, "ACTIVE", true, "subscription_active", null],
    [{ status: "PAST_DUE", pastDueSince: "2026-10-12T12:00:00Z" }, "PAST_DUE", true, "past_due_grace", "2026-10-15T12:00:00Z"],
    [{ status: "PAST_DUE", pastDueSince: "2026-10-11T12:00:00Z" }, "PAST_DUE", false, "payment_past_due", "2026-10-14T12:00:00Z"],
    [{ status: "CANCELLED", cancelAtPeriodEnd: true, currentPeriodEnd: "2026-10-20T00:00:00Z" }, "CANCELLED", true, "cancelled_until_period_end", null],
    [{ status: "CANCELLED", cancelAtPeriodEnd: true, currentPeriodEnd: "2026-10-14T00:00:00Z" }, "EXPIRED", false, "subscription_ended", null],
    [{ status: "EXPIRED", currentPeriodEnd: "2026-10-01T00:00:00Z" }, "EXPIRED", false, "subscription_ended", null],
  ];
  for (const [subscription, state, allowed, reason, graceEndsAt] of cases) {
    const { accounts, put } = memoryAccounts();
    await accept(accounts);
    put("USER#user-123", "SUBSCRIPTION", { plan: "pro", currentPeriodEnd: "2026-11-14T00:00:00Z", ...subscription });
    const answer = body(await ask(accounts)).account;
    assert.deepEqual([answer.state, answer.access, answer.subscription.graceEndsAt], [state, { allowed, reason }, graceEndsAt], JSON.stringify(subscription));
    assert.equal(answer.plan, "pro");
  }
});

test("the entitlements are the plan's item over the code's defaults, with the account's overrides over both", async () => {
  const { accounts, put, item } = memoryAccounts();
  await accept(accounts);
  put("USER#user-123", "SUBSCRIPTION", { status: "ACTIVE", plan: "pro", currentPeriodEnd: "2026-11-14T00:00:00Z" });
  // A trialHours left on an item from the 24-hour trial is no entitlement now.
  put("PLAN#pro", "ENTITLEMENTS", { maxDevices: 3, trialHours: 48, swapsPer30Days: "lots" });
  put("USER#user-123", "ENTITLEMENTS", { maxProfiles: 5, grantedBy: "support", reason: "a third person" });
  assert.deepEqual(body(await ask(accounts)).entitlements, { maxDevices: 3, maxProfiles: 5, swapsPer30Days: 2 });
  // On the trial, its plan's, the overrides over them.
  const trial = memoryAccounts();
  await accept(trial.accounts);
  trial.put("USER#user-123", "ENTITLEMENTS", { maxProfiles: 5, maxDevices: 4 });
  assert.deepEqual(body(await ask(trial.accounts)).entitlements, { maxDevices: 4, maxProfiles: 5, swapsPer30Days: 2 });
  assert.equal(item("USER#user-123", "TRIAL"), undefined, "the subscribed account has no trial");
});

test("a plan asked for the first time is seeded into the table from the code's defaults", async () => {
  const { accounts, item } = memoryAccounts();
  await accept(accounts);
  await ask(accounts);
  assert.deepEqual(item("PLAN#pro", "ENTITLEMENTS"), { maxDevices: 2, maxProfiles: null, swapsPer30Days: 2 });
  assert.equal(item("PLAN#run", "ENTITLEMENTS"), undefined, "only the plans asked for");
});

test("a GET /me racing another to start the trial answers with the trial the other started", async () => {
  const { accounts, put } = memoryAccounts();
  await accept(accounts);
  const racing: Accounts = {
    ...accounts,
    async startTrial(userId, trial) {
      // The other request's write lands first.
      put(`USER#${userId}`, "TRIAL", { plan: "pro", startedAt: "2026-10-14T11:59:59Z", signups: 30, signupsUsed: 0 });
      return accounts.startTrial(userId, trial);
    },
  };
  const answer = body(await ask(racing));
  assert.deepEqual([answer.account.state, answer.account.trial.startedAt], ["TRIAL", "2026-10-14T11:59:59Z"]);
});

test("GET /me takes no ID token, which is for the app, not the API, and reads nothing for one", async () => {
  const read: string[] = [];
  const { accounts } = memoryAccounts();
  const handler = meHandler(() => ({ ...accounts, record: async (id) => (read.push(id), accounts.record(id)) }), options());
  const response = await handler(signedIn("GET /me", { sub: "user-123", token_use: "id", aud: "client" }));
  assert.equal(response.statusCode, 401);
  assert.deepEqual(body(response), { error: "access_token_required" });
  assert.deepEqual(read, []);
});

test("GET /me turns down a token without a subject", async () => {
  const { accounts } = memoryAccounts();
  for (const claims of [{ token_use: "access" }, { token_use: "access", sub: "" }] as Record<string, string>[]) {
    const response = await meHandler(() => accounts, options())(signedIn("GET /me", claims));
    assert.equal(response.statusCode, 401);
    assert.deepEqual(body(response), { error: "access_token_required" });
  }
});

test("GET /me says where the terms' documents are, under the environment's downloads URL", async () => {
  const { accounts } = memoryAccounts();
  process.env.DOWNLOADS_URL = "https://d1example.cloudfront.net/";
  try {
    const response = await meHandler(() => accounts, options())(signedIn("GET /me", { sub: "user-123", token_use: "access" }));
    assert.deepEqual(body(response).terms, {
      current: CURRENT_TERMS,
      accepted: null,
      documents: { termsOfService: "https://d1example.cloudfront.net/legal/terms-of-service.html", privacyPolicy: "https://d1example.cloudfront.net/legal/privacy-policy.html" },
    });
  } finally {
    delete process.env.DOWNLOADS_URL;
  }
});
