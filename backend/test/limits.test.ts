import assert from "node:assert/strict";
import { test } from "node:test";
import { createHandler as businessCreate } from "../src/handlers/adminBusinessCreate.ts";
import { listHandler as businessList } from "../src/handlers/adminBusinessList.ts";
import { createHandler as testerCreate } from "../src/handlers/adminTestersCreate.ts";
import { listHandler as testerList } from "../src/handlers/adminTestersList.ts";
import { meHandler } from "../src/handlers/me.ts";
import { claimHandler, releaseHandler } from "../src/handlers/profilesClaim.ts";
import { runsHandler } from "../src/handlers/runsStart.ts";
import { trialSignupsHandler } from "../src/handlers/trialSignups.ts";
import { LIMITS_REASON } from "../src/lib/accounts.ts";
import { limitSettingOf, limitSettingsOf, limitsView, settingsIn } from "../src/lib/limits.ts";
import { limitsHandler } from "../src/lib/limitsRoute.ts";
import { logger } from "../src/lib/log.ts";
import { profileKeyOf } from "../src/lib/profiles.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import type { Directory } from "../src/lib/testers.ts";
import { memoryAccounts } from "./accounts.ts";
import { fakeProvider } from "./billingFakes.ts";
import { signedIn } from "./events.ts";

// The owner's limits on an account's people and computers (docs/profile-limits.md): set at the
// invite and later, for any account; each save of a profile's details claims its person, a draft
// until it runs, which the profile's removal gives back; and a person past the limit neither saves
// nor runs.

const OWNER = "0a000000-0000-4000-8000-00000000000a";
const TESS = "7e57e700-0000-4000-8000-000000000001";
const PAT = "0c000000-0000-4000-8000-00000000000c";
const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const KEY = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
const SECRET = "backend-secret-of-the-tests-0123456789";
const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });
/** People's fingerprints, as the app derives them, and the app's codes of its profiles. */
const person = (n: number) => String.fromCharCode(64 + n).repeat(43);
const profile = (n: number) => `profile${n}`.padEnd(22, "0");
/** The anchors of a whole identity: its date of birth and SSN, its name with its date of birth, and with its SSN. */
const anchor = (what: string) => what.padEnd(43, "a");

/** The user pool: the owner, a customer on Pro (Pat), and whoever the owner invites. */
function pool(): Directory & { users: Map<string, string> } {
  const users = new Map<string, string>([
    ["owner@example.com", OWNER],
    ["pat@example.com", PAT],
  ]);
  return {
    users,
    async invite(email) {
      const found = users.get(email);
      if (found) return { userId: found, created: false, temporaryPassword: null, signedIn: true };
      users.set(email, TESS);
      return { userId: TESS, created: true, temporaryPassword: "Temp-1-Aa9!xxxxxxxx", signedIn: false };
    },
    async describe(userId) {
      for (const [email, id] of users) if (id === userId) return { email, signedIn: true };
      return null;
    },
  };
}

async function setUp() {
  const memory = memoryAccounts();
  const directory = pool();
  for (const userId of [OWNER, PAT, TESS]) {
    await memory.accounts.acceptTerms(userId, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
    memory.put(`USER#${userId}`, `DEVICE#${INSTALLATION}`, { installationId: INSTALLATION, status: "ACTIVE", cognitoDeviceKey: KEY });
    memory.put(`USER#${userId}`, "LEASE", { installationId: INSTALLATION, sessionId: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a", acquiredAt: "2026-10-14T00:00:00Z", renewedAt: "2026-10-14T00:00:00Z", leaseUntil: "2100-01-01T00:00:00Z", expiresAt: 0 });
  }
  // Tess has no account in the pool until invited.
  memory.remove(`USER#${TESS}`, "ACCOUNT");
  await memory.accounts.acceptTerms(TESS, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
  memory.put(`USER#${PAT}`, "SUBSCRIPTION", { status: "ACTIVE", plan: "pro" });
  const clock = { now: new Date("2026-10-14T12:00:00Z") };
  const now = () => clock.now;
  const stripe = fakeProvider();
  const options = { now, directory, log: quiet };
  const handlers = {
    testerCreate: testerCreate(() => memory.accounts, options),
    testerList: testerList(() => memory.accounts, options),
    businessCreate: businessCreate(() => memory.accounts, { ...options, provider: stripe.provider }),
    businessList: businessList(() => memory.accounts, { ...options, provider: stripe.provider }),
    limits: limitsHandler(() => memory.accounts, options),
    claim: claimHandler(() => memory.accounts, { now, secret: async () => SECRET, log: quiet }),
    release: releaseHandler(() => memory.accounts, { now, log: quiet }),
    runs: runsHandler(() => memory.accounts, { now, secret: async () => SECRET, log: quiet }),
    trial: trialSignupsHandler(() => memory.accounts, { now, secret: async () => SECRET, log: quiet }),
    me: meHandler(() => memory.accounts, { now, computerKey: async () => "computer", log: quiet }),
  };
  const as = (userId: string, owner = false) => {
    const claims = { sub: userId, token_use: "access", username: userId, device_key: KEY, ...(owner ? { "cognito:groups": "[owners]" } : {}) };
    const headers = { "x-installation-id": INSTALLATION };
    const post = (route: string, handler: (event: never) => Promise<{ statusCode: number; body?: string }>, payload: unknown, more: Record<string, unknown> = {}) =>
      handler({ ...signedIn(route, claims, { headers, body: JSON.stringify(payload) }), ...more } as never);
    return {
      inviteTester: (payload: unknown) => post("POST /admin/testers", handlers.testerCreate, payload),
      testers: () => handlers.testerList(signedIn("GET /admin/testers", claims, { headers })),
      inviteBusiness: (payload: unknown) => post("POST /admin/business", handlers.businessCreate, payload),
      business: () => handlers.businessList(signedIn("GET /admin/business", claims, { headers })),
      limits: (target: string, payload: unknown) => post("POST /admin/accounts/{userId}/limits", handlers.limits, payload, { pathParameters: { userId: target } }),
      /** The profile `n` saved (a draft) or run as the person `p`. */
      save: (n: number, p: number, more: Record<string, unknown> = {}) => post("POST /profiles/claim", handlers.claim, { fingerprint: person(p), profile: profile(n), draft: true, ...more }),
      claimToRun: (n: number, p: number, more: Record<string, unknown> = {}) => post("POST /profiles/claim", handlers.claim, { fingerprint: person(p), profile: profile(n), ...more }),
      release: (n: number | string) => post("POST /profiles/release", handlers.release, { profile: typeof n === "number" ? profile(n) : n }),
      run: (n: number, p: number) => post("POST /runs", handlers.runs, { runId: "6d3c2b1a-0f9e-4d8c-b7a6-958473625140", kind: "yolo", profile: profile(n), fingerprint: person(p) }),
      signup: (n: number, p: number) => post("POST /trial/signups", handlers.trial, { profile: profile(n), site: "site".padEnd(22, "s"), fingerprint: person(p) }),
      me: async () => body(await handlers.me(signedIn("GET /me", claims, { headers }))),
    };
  };
  return { ...memory, stripe, owner: as(OWNER, true), tess: as(TESS), pat: as(PAT), claimOf: (userId: string, p: number) => memory.item(`USER#${userId}`, `PROFILE#${profileKeyOf(person(p), SECRET)}`), clock };
}

test("a limit is a whole number from 1 to 999, null for any number, or \"plan\"; both are given at once", () => {
  for (const good of [1, 3, 999, null, "plan"]) assert.equal(limitSettingOf(good), good);
  for (const bad of [0, -1, 1000, 2.5, "3", "none", undefined, true, {}]) assert.equal(limitSettingOf(bad), undefined, String(bad));
  assert.deepEqual(limitSettingsOf({ maxProfiles: 3, maxDevices: "plan" }), { maxProfiles: 3, maxDevices: "plan" });
  for (const bad of [null, [], { maxProfiles: 3 }, { maxDevices: 2 }, { maxProfiles: 0, maxDevices: 2 }, "3"]) assert.equal(limitSettingsOf(bad), null, JSON.stringify(bad));
  assert.deepEqual(settingsIn({ maxProfiles: 3, maxDevices: null, swapsPer30Days: 9 }), { maxProfiles: 3, maxDevices: null });
  assert.deepEqual(settingsIn(null), { maxProfiles: "plan", maxDevices: "plan" });
});

test("the owner invites a tester at 3 people: the 4th is refused at its save, raised to 5 two more save, and the edit of one into a sixth person is refused", async () => {
  const t = await setUp();
  const invited = await t.owner.inviteTester({ email: "tess@example.com", limits: { maxProfiles: 3, maxDevices: "plan" } });
  assert.equal(invited.statusCode, 200, invited.body);
  assert.deepEqual(body(invited).tester.limits, { maxProfiles: 3, maxDevices: 2, set: { maxProfiles: 3, maxDevices: "plan" }, defaults: { maxProfiles: 2, maxDevices: 2 }, profiles: 0, computers: 1 });
  assert.deepEqual(t.item(`USER#${TESS}`, "ENTITLEMENTS"), { maxProfiles: 3, grantedBy: OWNER, grantedAt: "2026-10-14T12:00:00Z", reason: LIMITS_REASON });
  assert.deepEqual(t.audits.at(-1), { at: "2026-10-14T12:00:00Z", actor: OWNER, action: "tester.invite", target: TESS, endsAt: "none", invited: true, maxProfiles: 3, maxDevices: "plan" });
  assert.deepEqual((await t.tess.me()).profiles.max, 3);

  for (const n of [1, 2, 3]) assert.equal((await t.tess.save(n, n)).statusCode, 200);
  const fourth = await t.tess.save(4, 4, { keep: [profile(1), profile(2), profile(3)] });
  assert.deepEqual([fourth.statusCode, body(fourth).error, body(fourth).max], [409, "profile_limit_reached", 3]);
  // Profile 1 edited into another person: refused too, its person kept.
  const edited = await t.tess.save(1, 6, { keep: [profile(2), profile(3)] });
  assert.deepEqual([edited.statusCode, body(edited).error], [409, "profile_limit_reached"]);
  assert.ok(t.claimOf(TESS, 1) && !t.claimOf(TESS, 6));
  // Nor does it run: the server refuses a person the account didn't claim.
  assert.equal(body(await t.tess.run(1, 6)).error, "profile_not_claimed");

  const raised = await t.owner.limits(TESS, { maxProfiles: 5, maxDevices: "plan" });
  assert.equal(raised.statusCode, 200, raised.body);
  assert.deepEqual(body(raised).account, { userId: TESS, email: "tess@example.com", limits: { maxProfiles: 5, maxDevices: 2, set: { maxProfiles: 5, maxDevices: "plan" }, defaults: { maxProfiles: 2, maxDevices: 2 }, profiles: 3, computers: 1 } });
  assert.deepEqual(t.audits.at(-1), { at: "2026-10-14T12:00:00Z", actor: OWNER, action: "limits.set", target: TESS, maxProfiles: 5, maxDevices: "plan" });
  assert.deepEqual((await t.tess.me()).profiles.max, 5);
  for (const n of [4, 5]) assert.equal((await t.tess.save(n, n)).statusCode, 200);
  assert.equal(body(await t.tess.save(1, 6)).error, "profile_limit_reached", "a sixth person, at 5");
  assert.deepEqual((await t.tess.me()).profiles.used, 5);
});

test("a limit lowered below what the account has keeps its people running, and takes no new one until it is under", async () => {
  const t = await setUp();
  await t.owner.inviteTester({ email: "tess@example.com", limits: { maxProfiles: 5, maxDevices: null } });
  for (const n of [1, 2, 3, 4]) await t.tess.claimToRun(n, n);
  const lowered = body(await t.owner.limits(TESS, { maxProfiles: 2, maxDevices: 1 }));
  assert.deepEqual(lowered.account.limits, { maxProfiles: 2, maxDevices: 1, set: { maxProfiles: 2, maxDevices: 1 }, defaults: { maxProfiles: 2, maxDevices: 2 }, profiles: 4, computers: 1 });
  // Its 4 people still claim, and run.
  for (const n of [1, 2, 3, 4]) assert.deepEqual(body(await t.tess.claimToRun(n, n)).profile, { new: false, change: "same" });
  assert.equal(body(await t.tess.run(3, 3)).run.reason, "not_charged");
  // A new one is refused, under any profile.
  assert.equal(body(await t.tess.save(5, 5)).error, "profile_limit_reached");
});

test("\"plan\" removes an override, leaving the swaps the admin script set; null is any number; a customer on a plan is limited the same way", async () => {
  const t = await setUp();
  t.put(`USER#${PAT}`, "ENTITLEMENTS", { swapsPer30Days: 7, grantedBy: "arn:operator", reason: "support" });
  assert.equal((await t.pat.me()).profiles.max, null, "Pro: any number");
  await t.owner.limits(PAT, { maxProfiles: 1, maxDevices: 3 });
  assert.deepEqual([(await t.pat.me()).profiles.max, (await t.pat.me()).entitlements.maxDevices], [1, 3]);
  assert.equal((await t.pat.save(1, 1)).statusCode, 200);
  assert.equal(body(await t.pat.save(2, 2)).error, "profile_limit_reached");
  const cleared = body(await t.owner.limits(PAT, { maxProfiles: "plan", maxDevices: "plan" }));
  assert.deepEqual(cleared.account.limits, { maxProfiles: null, maxDevices: 2, set: { maxProfiles: "plan", maxDevices: "plan" }, defaults: { maxProfiles: null, maxDevices: 2 }, profiles: 1, computers: 1 });
  assert.deepEqual(t.item(`USER#${PAT}`, "ENTITLEMENTS"), { swapsPer30Days: 7, grantedBy: OWNER, grantedAt: "2026-10-14T12:00:00Z", reason: LIMITS_REASON });
  assert.equal((await t.pat.save(2, 2)).statusCode, 200);
  // A tester given any number of people.
  await t.owner.inviteTester({ email: "tess@example.com" });
  await t.owner.limits(TESS, { maxProfiles: null, maxDevices: "plan" });
  assert.deepEqual([(await t.tess.me()).profiles.max, (await t.tess.me()).entitlements.maxDevices], [null, 2]);
});

test("only the owner sets limits, for an account in the user pool that isn't its own, with both limits given", async () => {
  const t = await setUp();
  assert.deepEqual([(await t.pat.limits(PAT, { maxProfiles: 9, maxDevices: 9 })).statusCode, body(await t.pat.limits(PAT, { maxProfiles: 9, maxDevices: 9 })).error], [403, "owner_required"]);
  for (const bad of [{ maxProfiles: 3 }, { maxProfiles: 0, maxDevices: 1 }, { maxProfiles: "3", maxDevices: 1 }, null]) assert.equal((await t.owner.limits(PAT, bad)).statusCode, 400, JSON.stringify(bad));
  assert.equal(body(await t.owner.limits(OWNER, { maxProfiles: 3, maxDevices: 1 })).error, "limits_owner");
  assert.equal(body(await t.owner.limits("0d000000-0000-4000-8000-00000000000d", { maxProfiles: 3, maxDevices: 1 })).error, "account_not_found");
  assert.equal((await t.owner.limits("not-a-user", { maxProfiles: 3, maxDevices: 1 })).statusCode, 404);
  // A bad limit in an invite is refused before anything is made.
  assert.equal((await t.owner.inviteTester({ email: "tess@example.com", limits: { maxProfiles: 0, maxDevices: 1 } })).statusCode, 400);
  assert.equal((await t.owner.inviteBusiness({ email: "tess@example.com", priceCents: 9900, limits: "3" })).statusCode, 400);
  assert.equal(t.item(`USER#${TESS}`, "TESTER"), undefined);
  assert.equal(t.item(`USER#${PAT}`, "ENTITLEMENTS"), undefined);
  assert.equal(t.audits.length, 0);
});

test("a Business invite sets its limits with the invitation, and the lists show each account's", async () => {
  const t = await setUp();
  const invited = await t.owner.inviteBusiness({ email: "tess@example.com", priceCents: 24900, limits: { maxProfiles: 10, maxDevices: 4 } });
  assert.equal(invited.statusCode, 200, invited.body);
  assert.deepEqual(body(invited).business.limits, { maxProfiles: 10, maxDevices: 4, set: { maxProfiles: 10, maxDevices: 4 }, defaults: { maxProfiles: null, maxDevices: null }, profiles: 0, computers: 1 });
  assert.deepEqual([t.audits.at(-1)?.action, t.audits.at(-1)?.maxProfiles, t.audits.at(-1)?.maxDevices], ["business.invite", 10, 4]);
  assert.deepEqual(body(await t.owner.business()).business[0].limits.set, { maxProfiles: 10, maxDevices: 4 });
  assert.deepEqual(body(await t.owner.business()).defaults, { maxProfiles: null, maxDevices: null }, "a new Business account's, none set");
  // Business's own, none set: no limit at all.
  await t.owner.limits(TESS, { maxProfiles: "plan", maxDevices: "plan" });
  assert.deepEqual(body(await t.owner.business()).business[0].limits, { maxProfiles: null, maxDevices: null, set: { maxProfiles: "plan", maxDevices: "plan" }, defaults: { maxProfiles: null, maxDevices: null }, profiles: 0, computers: 1 });
  // An invite with no limits leaves them as they are.
  await t.owner.limits(PAT, { maxProfiles: 4, maxDevices: "plan" });
  t.put(`USER#${PAT}`, "SUBSCRIPTION", { status: "EXPIRED" });
  await t.owner.inviteTester({ email: "pat@example.com" });
  assert.deepEqual(body(await t.owner.testers()).defaults, { maxProfiles: 2, maxDevices: 2 }, "a new tester's, none set");
  assert.deepEqual(body(await t.owner.testers()).testers[0].limits, { maxProfiles: 4, maxDevices: 2, set: { maxProfiles: 4, maxDevices: "plan" }, defaults: { maxProfiles: 2, maxDevices: 2 }, profiles: 0, computers: 1 });
});

test("a save's claim is a draft until its person runs: the profile's removal gives drafts back, never a person that ran", async () => {
  const t = await setUp();
  await t.owner.inviteTester({ email: "tess@example.com", limits: { maxProfiles: 3, maxDevices: "plan" } });
  for (const n of [1, 2, 3]) await t.tess.save(n, n);
  assert.deepEqual([t.claimOf(TESS, 1)?.draft, (await t.tess.me()).profiles.used], [true, 3]);
  // Profile 1 runs: a claim for its run, then POST /runs; profile 2's person runs a trial-less sign-up check.
  assert.deepEqual(body(await t.tess.claimToRun(1, 1)).profile, { new: false, change: "same" });
  assert.equal(t.claimOf(TESS, 1)?.draft, undefined, "a run's claim makes it a run's");
  assert.equal(body(await t.tess.run(2, 2)).run.reason, "not_charged");
  assert.equal(t.claimOf(TESS, 2)?.draft, undefined, "POST /runs too");
  // Removing profiles 1 and 3: 3's draft is given back, 1's person stays.
  assert.deepEqual(body(await t.tess.release(1)), { released: 0, profiles: { used: 3 } });
  assert.deepEqual(body(await t.tess.release(3)), { released: 1, profiles: { used: 2 } });
  assert.equal(t.claimOf(TESS, 3), undefined);
  assert.equal((await t.tess.save(4, 4)).statusCode, 200, "its place taken by another");
  // A save never makes a run's claim a draft again.
  await t.tess.save(1, 1);
  assert.equal(t.claimOf(TESS, 1)?.draft, undefined);
  // Every draft of the profile goes: the person it was before an edit too.
  t.put(`USER#${TESS}`, "ENTITLEMENTS", { maxProfiles: 9 });
  await t.tess.save(5, 5);
  await t.tess.save(5, 6);
  assert.deepEqual(body(await t.tess.release(5)).released, 2);
  assert.equal(body(await t.tess.release(5)).released, 0, "again: nothing left");
  assert.equal((await t.tess.release("short")).statusCode, 400);
});

test("a trial's sign-up makes its person's draft a run's", async () => {
  const t = await setUp();
  t.put(`USER#${PAT}`, "SUBSCRIPTION", { status: "EXPIRED" });
  t.remove(`USER#${PAT}`, "SUBSCRIPTION");
  t.put(`USER#${PAT}`, "TRIAL", { plan: "pro", startedAt: "2026-10-14T00:00:00Z", signups: 30, signupsUsed: 0 });
  await t.pat.save(1, 1);
  assert.equal(t.claimOf(PAT, 1)?.draft, true);
  assert.equal(body(await t.pat.signup(1, 1)).signup.taken, true);
  assert.equal(t.claimOf(PAT, 1)?.draft, undefined);
  assert.equal(body(await t.pat.release(1)).released, 0);
});

test("at the limit a typo in the date of birth or SSN is a correction, the same person; two of the three changed is another", async () => {
  const t = await setUp();
  await t.owner.inviteTester({ email: "tess@example.com", limits: { maxProfiles: 1, maxDevices: "plan" } });
  const whole = (dobSsn: string, nameDob: string, nameSsn: string) => ({ anchor: anchor(dobSsn), anchors: [anchor(nameDob), anchor(nameSsn)] });
  assert.equal((await t.tess.save(1, 1, whole("d1s1", "n1d1", "n1s1"))).statusCode, 200);
  // The SSN fixed: the name and date of birth are the same.
  assert.deepEqual(body(await t.tess.save(1, 2, whole("d1s2", "n1d1", "n1s2"))).profile, { new: false, change: "corrected" });
  // The date of birth fixed.
  assert.deepEqual(body(await t.tess.save(1, 3, whole("d2s2", "n1d2", "n1s2"))).profile, { new: false, change: "corrected" });
  assert.equal(t.claimOf(TESS, 3)?.draft, true, "still a draft");
  // Another name and SSN: someone else, refused at the limit.
  assert.equal(body(await t.tess.save(1, 4, whole("d2s9", "n9d2", "n9s9"))).error, "profile_limit_reached");
  // Only the profile's own person is corrected.
  t.put(`USER#${TESS}`, "ENTITLEMENTS", { maxProfiles: 5 });
  assert.deepEqual(body(await t.tess.save(2, 5, whole("d2s7", "n1d2", "n7s7"))).profile.change, "new");
  for (const bad of [{ anchors: [anchor("x"), anchor("y"), anchor("z")] }, { anchors: "x" }, { partial: true, anchors: [anchor("x")] }, { draft: "yes" }]) {
    assert.equal((await t.tess.save(3, 6, bad)).statusCode, 400, JSON.stringify(bad));
  }
});

test("limitsView: a tester's own under the overrides, the owner's none, and an account with no plan its overrides alone", () => {
  const record = (entitlements: Record<string, unknown> | null) => ({ ...memoryAccounts().accounts, entitlements, account: { activeProfiles: 2 }, devices: [], profiles: [] }) as never;
  assert.deepEqual(limitsView(record({ maxProfiles: 3 }), { role: "tester", plan: "pro" }, null), { maxProfiles: 3, maxDevices: 2, set: { maxProfiles: 3, maxDevices: "plan" }, defaults: { maxProfiles: 2, maxDevices: 2 }, profiles: 2, computers: 0 });
  assert.deepEqual(limitsView(record({ maxProfiles: 3 }), { role: "owner", plan: null }, null).maxProfiles, null);
  assert.deepEqual(limitsView(record({ maxDevices: 4 }), { role: null, plan: null }, null), { maxProfiles: null, maxDevices: 4, set: { maxProfiles: "plan", maxDevices: 4 }, defaults: { maxProfiles: null, maxDevices: null }, profiles: 2, computers: 0 });
  assert.deepEqual(limitsView(record(null), { role: null, plan: "run" }, { maxDevices: 3 }).maxDevices, 3, "the plan's PLAN# item");
});
