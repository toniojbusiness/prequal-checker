import assert from "node:assert/strict";
import { test } from "node:test";
import { meHandler } from "../src/handlers/me.ts";
import { trialSignupsHandler } from "../src/handlers/trialSignups.ts";
import { logger } from "../src/lib/log.ts";
import { TRIAL_FINISH_MINUTES, TRIAL_SIGNUPS } from "../src/lib/plans.ts";
import { profileKeyOf } from "../src/lib/profiles.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { signedIn } from "./events.ts";

// POST /trial/signups: the free trial's 30 sign-ups, taken by the backend alone (docs/aws-architecture.md, "The free trial").

const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const KEY = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
const MACHINE_KEY = "q5Yc0b5a4f7e3c1d4e2f9a8b7c6d5e4f3a2bQ5yC0b5";
/** Codes as the app makes them (runs.ts): a profile's, and a site's for it. */
const code = (text: string) => text.padEnd(22, "x").slice(0, 22);
const SAM = code("sam");
const JO = code("jo");
const site = (n: number) => code(`site${n}-`);
const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const SECRET = "backend-secret-of-the-tests-0123456789";
/** The fingerprint of the person a profile is, unless edited, and the person's id: as the app claims it before each sign-up. */
const fingerprintOf = (profile: string) => profile.padEnd(43, "f");
const SAM_PERSON = "person-sam";
/** Another person's fingerprint: Sam's profile edited into Robin, swapped in. */
const ROBIN = "R".repeat(43);
const signupOf = (n: number, person = SAM_PERSON) => `TRIALSIGNUP#${site(n)}#${person}`;
const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });

/** A new account on the trial GET /me starts, its installation an active device holding the session, and POST /trial/signups and GET /me for it. */
async function trialAccount(more: { owner?: boolean; subscription?: string } = {}) {
  const memory = memoryAccounts();
  const userId = "user-123";
  await memory.accounts.acceptTerms(userId, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
  memory.put(`USER#${userId}`, `DEVICE#${INSTALLATION}`, { status: "ACTIVE", cognitoDeviceKey: KEY });
  memory.put(`USER#${userId}`, "LEASE", { installationId: INSTALLATION, sessionId: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a", acquiredAt: "2026-10-14T11:58:00Z", renewedAt: "2026-10-14T11:58:00Z", leaseUntil: "2099-01-01T00:00:00Z", expiresAt: 0 });
  if (more.subscription) memory.put(`USER#${userId}`, "SUBSCRIPTION", { status: "ACTIVE", plan: more.subscription, currentPeriodEnd: "2026-11-14T00:00:00Z" });
  let now = new Date("2026-10-14T12:00:00Z");
  const claims = { sub: userId, token_use: "access", device_key: KEY, ...(more.owner ? { "cognito:groups": "[owners]" } : {}) };
  const headers = { "x-installation-id": INSTALLATION, "x-machine-key": MACHINE_KEY };
  const me = async () => body(await meHandler(() => memory.accounts, { now: () => now, computerKey: async () => "computer", log: quiet })(signedIn("GET /me", claims, { headers })));
  const handler = trialSignupsHandler(() => memory.accounts, { now: () => now, secret: async () => SECRET, log: quiet });
  /** The person `fingerprint` claimed as `person` (POST /profiles/claim), as the app claims a profile before its sign-ups. */
  const claim = (fingerprint: string, person: string) => memory.put(`USER#${userId}`, `PROFILE#${profileKeyOf(fingerprint, SECRET)}`, { claimedAt: "2026-10-14T00:00:00Z", person });
  claim(fingerprintOf(SAM), SAM_PERSON);
  claim(fingerprintOf(JO), "person-jo");
  /** POST /trial/signups for `asked`, its profile's person's fingerprint sent unless it names one. */
  const take = async (asked: unknown) => {
    const said = asked as { profile?: unknown; fingerprint?: unknown };
    const fingerprint = said.fingerprint ?? (typeof said.profile === "string" && said.profile.length === 22 ? fingerprintOf(said.profile) : undefined);
    return handler(signedIn("POST /trial/signups", claims, { headers, body: JSON.stringify({ ...said, ...(fingerprint ? { fingerprint } : {}) }) }));
  };
  await me();
  return { ...memory, me, take, claim, at: (iso: string) => (now = new Date(iso)) };
}

test("each sign-up of a new site takes one of the trial's 30; the same site and profile again takes none", async () => {
  const t = await trialAccount();
  const first = await t.take({ profile: SAM, site: site(1) });
  assert.deepEqual([first.statusCode, body(first)], [200, { signup: { taken: true, reason: "new_site" }, trial: { signups: 30, signupsUsed: 1, signupsLeft: 29 } }]);
  // A retry of the same site (or the app asking twice) is the same sign-up.
  assert.deepEqual(body(await t.take({ profile: SAM, site: site(1) })), { signup: { taken: false, reason: "taken_before" }, trial: { signups: 30, signupsUsed: 1, signupsLeft: 29 } });
  assert.deepEqual(body(await t.take({ profile: SAM, site: site(2) })).trial, { signups: 30, signupsUsed: 2, signupsLeft: 28 });
  assert.deepEqual((await t.me()).account.trial, { plan: "pro", startedAt: "2026-10-14T12:00:00Z", signups: 30, signupsUsed: 2, signupsLeft: 28 });
  assert.deepEqual(t.item("RUNS#user-123", signupOf(1)), { profile: SAM, person: SAM_PERSON, takenAt: "2026-10-14T12:00:00Z" });
});

test("the trial is for any number of profiles: another profile's sign-up takes one of its own, a TRIAL kept for one profile before too", async () => {
  const t = await trialAccount();
  await t.take({ profile: SAM, site: site(1) });
  const other = await t.take({ profile: JO, site: site(2) });
  assert.deepEqual([other.statusCode, body(other)], [200, { signup: { taken: true, reason: "new_site" }, trial: { signups: 30, signupsUsed: 2, signupsLeft: 28 } }]);
  assert.deepEqual(t.item("RUNS#user-123", signupOf(2, "person-jo")), { profile: JO, person: "person-jo", takenAt: "2026-10-14T12:00:00Z" });
  assert.equal((await t.me()).entitlements.maxProfiles, null);
});

test("the 30th sign-up is the last: a 31st site is refused, a site taken before still runs, and an hour on the account needs a plan", async () => {
  const t = await trialAccount();
  for (let n = 1; n <= TRIAL_SIGNUPS; n++) assert.equal(body(await t.take({ profile: SAM, site: site(n) })).signup.taken, true, String(n));
  assert.equal(t.item("USER#user-123", "TRIAL")?.usedUpAt, "2026-10-14T12:00:00Z");
  const more = await t.take({ profile: SAM, site: site(31) });
  assert.deepEqual([more.statusCode, body(more)], [403, { error: "trial_signups_used", trial: { signups: 30, signupsUsed: 30, signupsLeft: 0 } }]);
  assert.deepEqual(body(await t.take({ profile: SAM, site: site(7) })).signup, { taken: false, reason: "taken_before" });
  // Within the hour after the last, the sign-ups running then may finish: the account is still let in.
  t.at(new Date(Date.parse("2026-10-14T12:00:00Z") + TRIAL_FINISH_MINUTES * 60_000 - 1000).toISOString());
  assert.deepEqual([(await t.me()).account.state, (await t.me()).account.access.allowed], ["TRIAL", true]);
  t.at(new Date(Date.parse("2026-10-14T12:00:00Z") + TRIAL_FINISH_MINUTES * 60_000).toISOString());
  assert.deepEqual((await t.me()).account.access, { allowed: false, reason: "trial_ended" });
  assert.deepEqual(body(await t.take({ profile: SAM, site: site(7) })), { error: "account_expired", reason: "trial_ended" });
});

test("sign-ups taken at the same moment are counted one by one: never past 30", async () => {
  const t = await trialAccount();
  for (let n = 1; n <= 28; n++) await t.take({ profile: SAM, site: site(n) });
  // Another request's sign-up lands between this one's read and its write: this one reads again.
  let raced = false;
  t.before.write = (name) => {
    if (name !== "takeTrialSignup" || raced) return;
    raced = true;
    t.put("USER#user-123", "TRIAL", { signupsUsed: 29 });
    t.put("RUNS#user-123", signupOf(29), { profile: SAM, person: SAM_PERSON, takenAt: "2026-10-14T12:00:00Z" });
  };
  assert.deepEqual(body(await t.take({ profile: SAM, site: site(30) })).trial, { signups: 30, signupsUsed: 30, signupsLeft: 0 });
  assert.equal(t.item("USER#user-123", "TRIAL")?.usedUpAt, "2026-10-14T12:00:00Z", "the one that took the last says so");
  assert.equal((await t.take({ profile: SAM, site: site(31) })).statusCode, 403);
});

test("an account not on the trial takes nothing: a plan's, the owner's", async () => {
  for (const more of [{ subscription: "pro" }, { subscription: "run" }, { owner: true }]) {
    const t = await trialAccount(more);
    assert.deepEqual(body(await t.take({ profile: SAM, site: site(1) })), { signup: { taken: false, reason: "not_trial" }, trial: null }, JSON.stringify(more));
    assert.ok(!t.keys().some((key) => key.includes("TRIALSIGNUP")), JSON.stringify(more));
  }
});

test("a sign-up is for the person the account claimed: another, whose claim was refused, is refused on any plan, and takes nothing", async () => {
  for (const more of [{}, { subscription: "pro" }]) {
    const t = await trialAccount(more);
    const refused = await t.take({ profile: SAM, site: site(1), fingerprint: ROBIN });
    assert.deepEqual([refused.statusCode, body(refused).error], [409, "profile_not_claimed"], JSON.stringify(more));
    assert.ok(!t.keys().some((key) => key.includes("TRIALSIGNUP")));
  }
});

test("a profile edited into another person (swapped in) takes a sign-up of its own at each site: the 30 are counted by the account, never reset by editing", async () => {
  const t = await trialAccount();
  await t.take({ profile: SAM, site: site(1) });
  await t.take({ profile: SAM, site: site(2) });
  // Sam's profile edited into Robin, who replaced Sam (POST /profiles/claim, a swap).
  t.claim(ROBIN, "person-robin");
  const again = await t.take({ profile: SAM, site: site(1), fingerprint: ROBIN });
  assert.deepEqual(body(again), { signup: { taken: true, reason: "new_site" }, trial: { signups: 30, signupsUsed: 3, signupsLeft: 27 } });
  assert.deepEqual(body(await t.take({ profile: SAM, site: site(1), fingerprint: ROBIN })).signup, { taken: false, reason: "taken_before" });
  for (let n = 3; n <= TRIAL_SIGNUPS - 1; n++) await t.take({ profile: SAM, site: site(n), fingerprint: ROBIN });
  assert.equal(t.item("USER#user-123", "TRIAL")?.signupsUsed, TRIAL_SIGNUPS);
  // Sam's sites don't run again for Robin, nor Robin's for another: none left is none left.
  assert.equal((await t.take({ profile: SAM, site: site(2), fingerprint: ROBIN })).statusCode, 403);
  assert.deepEqual(body(await t.take({ profile: SAM, site: site(2) })).signup, { taken: false, reason: "taken_before" }, "Sam's own site is Sam's");
});

test("the body is checked: a profile's code, a site's and the person's fingerprint", async () => {
  const t = await trialAccount();
  for (const asked of [{}, { profile: SAM }, { site: site(1) }, { profile: "short", site: site(1) }, { profile: SAM, site: 42 }, { profile: SAM, site: `${site(1)}x` }, { profile: SAM, site: site(1), fingerprint: "short" }]) {
    const response = await t.take(asked);
    assert.deepEqual([response.statusCode, body(response).error], [400, "bad_request"], JSON.stringify(asked));
  }
  assert.equal(t.item("USER#user-123", "TRIAL")?.signupsUsed, 0);
});
