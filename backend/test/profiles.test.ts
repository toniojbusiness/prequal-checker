import assert from "node:assert/strict";
import { test } from "node:test";
import { claimHandler } from "../src/handlers/profilesClaim.ts";
import { logger } from "../src/lib/log.ts";
import { anchorKeyOf, claimKind, draftsOf, partsOf, personOf, profileKeyOf, releasedBySwap } from "../src/lib/profiles.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import { memoryAccounts } from "./accounts.ts";
import { signedIn } from "./events.ts";

// POST /profiles/claim: the plan's people (docs/aws-architecture.md, measure 7), and a profile edited into another person.

const SECRET = "backend-secret-of-the-tests-0123456789";
const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const KEY = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
/** People's fingerprints, as the app derives them: whole identities, and the partial ones of a profile without its SSN or date of birth. */
const SAM = "S".repeat(43);
const JR = "J".repeat(43);
const ROBIN = "R".repeat(43);
const INES = "I".repeat(43);
const SAM_PARTIAL = "s".repeat(43);
const SAM_WITH_DOB = "d".repeat(43);
/** The fingerprint of a person's date of birth and SSN: the same while only their name is corrected. */
const SAM_ANCHOR = "A".repeat(43);
const ROBIN_ANCHOR = "B".repeat(43);
/** A name corrected: the same date of birth and SSN as Sam. */
const SAM_TYPO = "T".repeat(43);
const SAM_TYPO_2 = "U".repeat(43);
const SAM_TYPO_3 = "V".repeat(43);
/** The app's codes of its profiles, as POST /runs has them. */
const P1 = "profileOne000000000000";
const P2 = "profileTwo000000000000";
const P3 = "profileThree0000000000";
const P4 = "profileFour00000000000";
const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });
const claimKey = (fingerprint: string) => `PROFILE#${profileKeyOf(fingerprint, SECRET)}`;

/** An account on `plan` (or a tester's, the one with a limit on people: 2) whose installation is an active device; its claims at `clock.now`. */
async function account(plan: "run" | "pro" | "trial" | "tester", userId = "user-123") {
  const memory = memoryAccounts();
  await memory.accounts.acceptTerms(userId, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
  if (plan === "tester") memory.put(`USER#${userId}`, "TESTER", { grantedBy: "owner-id", grantedAt: "2026-10-01T00:00:00Z" });
  else if (plan === "trial") memory.put(`USER#${userId}`, "TRIAL", { plan: "pro", startedAt: "2026-10-14T00:00:00Z", signups: 30, signupsUsed: 0 });
  else memory.put(`USER#${userId}`, "SUBSCRIPTION", { status: "ACTIVE", plan });
  memory.put(`USER#${userId}`, `DEVICE#${INSTALLATION}`, { status: "ACTIVE", cognitoDeviceKey: KEY });
  // It holds the account's session, which a claim needs.
  memory.put(`USER#${userId}`, "LEASE", { installationId: INSTALLATION, sessionId: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a", acquiredAt: "2026-10-14T11:58:00Z", renewedAt: "2026-10-14T11:58:00Z", leaseUntil: "2099-10-14T12:03:00Z", expiresAt: 0 });
  const clock = { now: new Date("2026-10-14T12:00:00Z") };
  const claim = claimHandler(() => memory.accounts, { now: () => clock.now, secret: async () => SECRET, log: quiet });
  const claimWith = (payload: Record<string, unknown>) =>
    claim(signedIn("POST /profiles/claim", { sub: userId, token_use: "access", device_key: KEY }, { headers: { "x-installation-id": INSTALLATION }, body: JSON.stringify(payload) }));
  return {
    ...memory,
    clock,
    claimWith,
    /** The profile `profile` claimed as the person `fingerprint`, as the app claims it before a run. */
    claim: (fingerprint: unknown, profile: string = P1, more: Record<string, unknown> = {}) => claimWith({ fingerprint, profile, ...more }),
    claims: () => memory.keys().filter((k) => k.startsWith(`USER#${userId}|PROFILE#`)).length,
    used: () => memory.item(`USER#${userId}`, "ACCOUNT")?.activeProfiles,
    at: (minutes: number) => (clock.now = new Date(clock.now.getTime() + minutes * 60_000)),
  };
}

test("a tester claims 2 people and refuses a third, saying a swap could replace one; the same one again uses nothing", async () => {
  const t = await account("tester");
  const first = await t.claim(SAM, P1);
  assert.deepEqual([first.statusCode, body(first)], [200, { profile: { new: true, change: "new" }, profiles: { used: 1, max: 2, swapsLeft: 2, swapsPer30Days: 2 } }]);
  assert.deepEqual(body(await t.claim(JR, P2)), { profile: { new: true, change: "new" }, profiles: { used: 2, max: 2, swapsLeft: 2, swapsPer30Days: 2 } });
  const third = await t.claim(ROBIN, P3, { keep: [P1, P2] });
  assert.deepEqual([third.statusCode, body(third)], [409, { error: "profile_limit_reached", max: 2, swapsLeft: 2, swapsPer30Days: 2, nextSwapAt: null, replaceable: false }]);
  const again = await t.claim(SAM, P1);
  assert.deepEqual([again.statusCode, body(again)], [200, { profile: { new: false, change: "same" }, profiles: { used: 2, max: 2, swapsLeft: 2, swapsPer30Days: 2 } }]);
  assert.equal(t.used(), 2);
});

test("Run, Pro and the trial claim any number of people", async () => {
  for (const plan of ["run", "pro", "trial"] as const) {
    const t = await account(plan);
    for (const [n, fingerprint] of [SAM, JR, ROBIN, INES].entries()) assert.deepEqual(body(await t.claim(fingerprint, P1)), { profile: { new: true, change: "new" }, profiles: { used: n + 1, max: null, swapsLeft: 2, swapsPer30Days: 2 } }, plan);
  }
});

test("what is kept is the backend's HMAC of the fingerprint and anchor, the profile that claimed it and a person id of its own, never a fingerprint", async () => {
  const t = await account("tester");
  await t.claim(SAM, P1, { anchor: SAM_ANCHOR });
  const item = t.item("USER#user-123", claimKey(SAM));
  assert.deepEqual({ ...item, person: undefined }, { claimedAt: "2026-10-14T12:00:00Z", installationId: INSTALLATION, profile: P1, person: undefined, anchor: anchorKeyOf(SAM_ANCHOR, SECRET) });
  assert.match(String(item?.person), /^[A-Za-z0-9_-]{22}$/);
  assert.ok(!t.keys().some((k) => k.includes(SAM) || k.includes(SAM_ANCHOR)));
  assert.ok(!JSON.stringify(item).includes(SAM_ANCHOR));
  assert.notEqual(profileKeyOf(SAM, "another-secret-0123456789-0123456789"), profileKeyOf(SAM, SECRET));
  assert.notEqual(anchorKeyOf(SAM, SECRET), profileKeyOf(SAM, SECRET), "an anchor's key is never a person's");
});

test("a body that isn't one is refused: the fingerprint, the profile's code, the parts, the anchor, the swap and what to keep", async () => {
  const t = await account("tester");
  for (const bad of [undefined, "short", 42, `${"a".repeat(42)}=`]) assert.equal((await t.claim(bad)).statusCode, 400, String(bad));
  for (const profile of [undefined, "short", 42]) assert.equal((await t.claimWith({ fingerprint: SAM, profile })).statusCode, 400, String(profile));
  for (const bad of [
    { partial: "yes" },
    { replaces: SAM },
    { replaces: ["short"] },
    { replaces: ["a", "b", "c", "d"].map((c) => c.repeat(43)) },
    { parts: ["dateOfBirth"] },
    { partial: true, parts: ["dateOfBirth", "ssn"] },
    { partial: true, parts: ["dateOfBirth", "dateOfBirth"] },
    { partial: true, parts: ["name"] },
    { partial: true, anchor: SAM_ANCHOR },
    { anchor: "short" },
    { swap: "yes" },
    { keep: [SAM] },
    { keep: Array.from({ length: 51 }, () => P2) },
  ]) {
    assert.equal((await t.claim(SAM, P1, bad)).statusCode, 400, JSON.stringify(bad));
  }
  assert.equal(t.claims(), 0);
});

test("a profile edited into another person is a new person: claimed within the plan's, refused past them", async () => {
  const t = await account("tester");
  await t.claim(SAM, P1, { anchor: SAM_ANCHOR });
  // Profile 1 edited into Robin, under the limit: a second person.
  assert.deepEqual(body(await t.claim(ROBIN, P1, { anchor: ROBIN_ANCHOR })), { profile: { new: true, change: "new" }, profiles: { used: 2, max: 2, swapsLeft: 2, swapsPer30Days: 2 } });
  // And into Ines, at it: refused, nothing changed.
  const refused = await t.claim(INES, P1);
  assert.deepEqual([refused.statusCode, body(refused).error, body(refused).replaceable], [409, "profile_limit_reached", true]);
  assert.equal(t.claims(), 2);
  assert.equal(t.used(), 2);
});

test("a swap replaces the profile's own person with the one it was edited into, 2 in 30 days", async () => {
  const t = await account("tester");
  await t.claim(SAM, P1);
  await t.claim(JR, P2);
  const jr = t.item("USER#user-123", claimKey(JR));
  // Profile 2 (Jr) edited into Robin, at the limit: the swap gives Jr up.
  const swapped = await t.claim(ROBIN, P2, { swap: true, keep: [P1] });
  assert.deepEqual([swapped.statusCode, body(swapped)], [200, { profile: { new: true, change: "swapped" }, profiles: { used: 2, max: 2, swapsLeft: 1, swapsPer30Days: 2 } }]);
  assert.equal(t.item("USER#user-123", claimKey(JR)), undefined);
  const robin = t.item("USER#user-123", claimKey(ROBIN));
  assert.equal(robin?.profile, P2);
  assert.notEqual(robin?.person, jr?.person, "a new person, never Jr's");
  assert.ok(t.item("USER#user-123", claimKey(SAM)), "profile 1's person is kept");
  assert.deepEqual(t.item("USER#user-123", "ACCOUNT")?.recentPersonSwaps, ["2026-10-14T12:00:00Z"]);
  assert.equal(t.used(), 2);
  // A swap asked where none is needed (the person claimed already) uses none.
  assert.equal(body(await t.claim(ROBIN, P2, { swap: true, keep: [P1] })).profiles.swapsLeft, 1);
  // The second.
  t.at(60);
  assert.equal(body(await t.claim(INES, P2, { swap: true, keep: [P1] })).profiles.swapsLeft, 0);
  // The third in 30 days is refused, saying when the next is free: the first's 30 days on.
  t.at(60);
  const third = await t.claim(JR, P2, { swap: true, keep: [P1] });
  assert.deepEqual([third.statusCode, body(third)], [409, { error: "profile_swap_limit_reached", max: 2, swapsPer30Days: 2, nextSwapAt: "2026-11-13T12:00:00Z" }]);
  assert.ok(t.item("USER#user-123", claimKey(INES)));
  // 30 days after the first, one is free again.
  t.clock.now = new Date("2026-11-13T12:00:01Z");
  assert.equal(body(await t.claim(JR, P2, { swap: true, keep: [P1] })).profile.change, "swapped");
});

test("a new profile's swap gives up a person no other profile of the app's is: one of a profile deleted, or another computer's", async () => {
  const t = await account("tester");
  await t.claim(SAM, P1);
  await t.claim(JR, P2);
  // Profile 2 deleted; a new profile 3 for Robin keeps profile 1's Sam, so Jr is given up.
  const swapped = await t.claim(ROBIN, P3, { swap: true, keep: [P1] });
  assert.equal(body(swapped).profile.change, "swapped");
  assert.equal(t.item("USER#user-123", claimKey(JR)), undefined);
  assert.ok(t.item("USER#user-123", claimKey(SAM)));
});

test("a swap that would give up a person another profile of the app's is refused, saying so, and uses none", async () => {
  const t = await account("tester");
  await t.claim(SAM, P1);
  await t.claim(JR, P2);
  const refused = await t.claim(ROBIN, P3, { swap: true, keep: [P1, P2] });
  assert.deepEqual([refused.statusCode, body(refused)], [409, { error: "profile_limit_reached", max: 2, swapsLeft: 2, swapsPer30Days: 2, nextSwapAt: null, replaceable: false }]);
  assert.equal(t.claims(), 2);
  assert.equal(t.item("USER#user-123", "ACCOUNT")?.recentPersonSwaps, undefined);
});

test("a swap gives up the profile's own person first, even where another is older", async () => {
  const t = await account("tester");
  await t.claim(JR, P3);
  t.at(1);
  await t.claim(SAM, P1);
  t.at(1);
  // Profile 1 (Sam) edited into Robin: Sam is given up, not profile 3's older Jr, which it doesn't keep.
  await t.claim(ROBIN, P1, { swap: true, keep: [] });
  assert.equal(t.item("USER#user-123", claimKey(SAM)), undefined);
  assert.ok(t.item("USER#user-123", claimKey(JR)));
});

test("a correction (the name changed, the date of birth and SSN the same) is the same person, 2 in 30 days", async () => {
  const t = await account("tester");
  await t.claim(SAM, P1, { anchor: SAM_ANCHOR });
  await t.claim(JR, P2);
  const person = t.item("USER#user-123", claimKey(SAM))?.person;
  // At the plan's limit: a correction isn't a new person.
  assert.deepEqual(body(await t.claim(SAM_TYPO, P1, { anchor: SAM_ANCHOR })), { profile: { new: false, change: "corrected" }, profiles: { used: 2, max: 2, swapsLeft: 2, swapsPer30Days: 2 } });
  assert.equal(t.item("USER#user-123", claimKey(SAM)), undefined);
  assert.equal(t.item("USER#user-123", claimKey(SAM_TYPO))?.person, person, "the same person, whose runs and sign-ups are counted as one");
  t.at(5);
  assert.equal(body(await t.claim(SAM_TYPO_2, P1, { anchor: SAM_ANCHOR })).profile.change, "corrected");
  assert.deepEqual(t.item("USER#user-123", "ACCOUNT")?.recentCorrections, ["2026-10-14T12:00:00Z", "2026-10-14T12:05:00Z"]);
  // A third in 30 days is a new person: past the plan's, refused (a swap could take it).
  t.at(5);
  assert.equal((await t.claim(SAM_TYPO_3, P1, { anchor: SAM_ANCHOR })).statusCode, 409);
  assert.ok(t.item("USER#user-123", claimKey(SAM_TYPO_2)));
  // 30 days on, a correction again.
  t.clock.now = new Date("2026-11-13T12:00:01Z");
  assert.equal(body(await t.claim(SAM_TYPO_3, P1, { anchor: SAM_ANCHOR })).profile.change, "corrected");
});

test("a correction is only of the same profile's person, of a whole identity, with the same anchor", async () => {
  const t = await account("tester");
  await t.claim(SAM, P1, { anchor: SAM_ANCHOR });
  await t.claim(JR, P2);
  // Another profile with Sam's date of birth and SSN: another person, past the plan's.
  assert.equal((await t.claim(SAM_TYPO, P2, { anchor: SAM_ANCHOR })).statusCode, 409);
  // The same profile with another anchor: another person.
  assert.equal((await t.claim(SAM_TYPO, P1, { anchor: ROBIN_ANCHOR })).statusCode, 409);
  // Without one, the app's of a partial profile: another person.
  assert.equal((await t.claim(SAM_TYPO, P1)).statusCode, 409);
  assert.ok(t.item("USER#user-123", claimKey(SAM)));
});

test("an anchor sent for a person claimed before one was kept is kept from then on", async () => {
  const t = await account("tester");
  t.put("USER#user-123", claimKey(SAM), { claimedAt: "2026-10-13T00:00:00Z" });
  t.put("USER#user-123", "ACCOUNT", { activeProfiles: 1 });
  assert.equal(body(await t.claim(SAM, P1, { anchor: SAM_ANCHOR })).profile.change, "same");
  assert.deepEqual(t.item("USER#user-123", claimKey(SAM)), { claimedAt: "2026-10-13T00:00:00Z", profile: P1, anchor: anchorKeyOf(SAM_ANCHOR, SECRET) });
  assert.equal(body(await t.claim(SAM_TYPO, P1, { anchor: SAM_ANCHOR })).profile.change, "corrected");
  // Its person was its key: kept as its person by the move.
  assert.equal(t.item("USER#user-123", claimKey(SAM_TYPO))?.person, profileKeyOf(SAM, SECRET));
});

test("a profile without its SSN or date of birth is claimed by its partial fingerprint, and counts against the plan's", async () => {
  const t = await account("tester");
  assert.deepEqual(body(await t.claim(SAM_PARTIAL, P1, { partial: true })), { profile: { new: true, change: "new" }, profiles: { used: 1, max: 2, swapsLeft: 2, swapsPer30Days: 2 } });
  assert.deepEqual([t.item("USER#user-123", claimKey(SAM_PARTIAL))?.partial, t.item("USER#user-123", claimKey(SAM_PARTIAL))?.parts], [true, []]);
  await t.claim(JR, P2);
  // Pro's 2 people taken: a third, partial or not, is refused.
  assert.equal((await t.claim(ROBIN, P3, { partial: true })).statusCode, 409);
});

test("adding the date of birth, then the SSN, completes the profile's partial claim: still one person, at the plan's limit", async () => {
  const t = await account("tester");
  await t.claim(SAM_PARTIAL, P1, { partial: true });
  await t.claim(JR, P2);
  const person = t.item("USER#user-123", claimKey(SAM_PARTIAL))?.person;
  assert.deepEqual(body(await t.claim(SAM_WITH_DOB, P1, { partial: true, parts: ["dateOfBirth"], replaces: [SAM_PARTIAL] })), { profile: { new: false, change: "completed" }, profiles: { used: 2, max: 2, swapsLeft: 2, swapsPer30Days: 2 } });
  assert.deepEqual(t.item("USER#user-123", claimKey(SAM_WITH_DOB))?.parts, ["dateOfBirth"]);
  assert.equal(body(await t.claim(SAM, P1, { replaces: [SAM_PARTIAL, SAM_WITH_DOB, "Z".repeat(43)], anchor: SAM_ANCHOR })).profile.change, "completed");
  const whole = t.item("USER#user-123", claimKey(SAM));
  assert.deepEqual([whole?.partial, whole?.parts, whole?.person, whole?.anchor], [undefined, undefined, person, anchorKeyOf(SAM_ANCHOR, SECRET)]);
  assert.equal(t.claims(), 2);
  assert.equal(t.used(), 2);
  // Asked again, nothing changes; and nothing of a correction or a swap was used.
  assert.equal(body(await t.claim(SAM, P1, { replaces: [SAM_PARTIAL, SAM_WITH_DOB] })).profile.change, "same");
  assert.equal(t.item("USER#user-123", "ACCOUNT")?.recentCorrections, undefined);
});

test("replaces completes only a partial claim of the same profile, with fewer parts: never another profile's, a whole one, or another account's", async () => {
  const t = await account("tester");
  await t.claim(SAM_PARTIAL, P1, { partial: true });
  await t.claim(JR, P2);
  // Another profile naming profile 1's partial claim: a new person, past the plan's.
  assert.equal((await t.claim(ROBIN, P2, { replaces: [SAM_PARTIAL] })).statusCode, 409);
  // A whole claim named: never moved.
  assert.equal((await t.claim(ROBIN, P2, { replaces: [JR] })).statusCode, 409);
  assert.ok(t.item("USER#user-123", claimKey(SAM_PARTIAL)));
  assert.ok(t.item("USER#user-123", claimKey(JR)));
  // Another account's partial claim of the same fingerprint: its partition is its own.
  const other = await account("pro", "user-456");
  await other.claim(SAM_PARTIAL, P1, { partial: true });
  await other.claim(JR, P2);
  assert.equal((await t.claim(ROBIN, P1, { replaces: ["x".repeat(43)] })).statusCode, 409);
  assert.ok(other.item("USER#user-456", claimKey(SAM_PARTIAL)));
});

test("chained partial claims don't swap people: a partial claim is completed only by more of its date of birth and SSN, so at most twice", async () => {
  const t = await account("tester");
  await t.claim(SAM_PARTIAL, P1, { partial: true });
  await t.claim(JR, P2);
  // Robin's partial fingerprint (nothing more of the date of birth or SSN) naming Sam's: refused, not moved.
  assert.equal((await t.claim("r".repeat(43), P1, { partial: true, replaces: [SAM_PARTIAL] })).statusCode, 409);
  // One with the date of birth moves it; one with the SSN instead (not more) doesn't move that one on.
  assert.equal(body(await t.claim("q".repeat(43), P1, { partial: true, parts: ["dateOfBirth"], replaces: [SAM_PARTIAL] })).profile.change, "completed");
  assert.equal((await t.claim("p".repeat(43), P1, { partial: true, parts: ["ssn"], replaces: ["q".repeat(43)] })).statusCode, 409);
  // The whole identity completes it, and nothing completes a whole claim.
  assert.equal(body(await t.claim("o".repeat(43), P1, { replaces: ["q".repeat(43)] })).profile.change, "completed");
  assert.equal((await t.claim("n".repeat(43), P1, { replaces: ["o".repeat(43)] })).statusCode, 409);
  assert.equal(t.claims(), 2);
});

test("a partial claim of a person also claimed in full is kept: replaces never gives a person back", async () => {
  const t = await account("tester");
  await t.claim(SAM, P1);
  // Another computer's copy of the profile, still without its SSN.
  await t.claim(SAM_PARTIAL, P2, { partial: true });
  assert.deepEqual(body(await t.claim(SAM, P2, { replaces: [SAM_PARTIAL] })), { profile: { new: false, change: "same" }, profiles: { used: 2, max: 2, swapsLeft: 2, swapsPer30Days: 2 } });
  assert.ok(t.item("USER#user-123", claimKey(SAM_PARTIAL)));
});

test("the same person claimed from another profile is that profile's from then on: a swap of the first doesn't give it up", async () => {
  const t = await account("tester");
  await t.claim(SAM, P1);
  await t.claim(JR, P3);
  // Profile 2, a copy of profile 1: Sam, profile 2's now.
  await t.claim(SAM, P2);
  assert.equal(t.item("USER#user-123", claimKey(SAM))?.profile, P2);
  // Profile 1 edited into Robin, keeping profile 2: Jr, profile 3's, which the app no longer has, is given up.
  await t.claim(ROBIN, P1, { swap: true, keep: [P2] });
  assert.ok(t.item("USER#user-123", claimKey(SAM)));
  assert.equal(t.item("USER#user-123", claimKey(JR)), undefined);
});

test("a claim from before profiles were kept is the same person claimed again, and a swap may give it up", async () => {
  const t = await account("tester");
  t.put("USER#user-123", claimKey(SAM), { claimedAt: "2026-10-13T00:00:00Z" });
  t.put("USER#user-123", claimKey(JR), { claimedAt: "2026-10-13T00:00:01Z" });
  t.put("USER#user-123", "ACCOUNT", { activeProfiles: 2 });
  assert.equal(body(await t.claim(SAM, P1)).profile.change, "same");
  assert.equal(body(await t.claim(ROBIN, P2, { swap: true, keep: [P1] })).profile.change, "swapped");
  assert.equal(t.item("USER#user-123", claimKey(JR)), undefined);
});

test("two swaps at once use two: the one that loses the race decides again, and is refused once none is left", async () => {
  const t = await account("tester");
  t.put("USER#user-123", "ACCOUNT", { recentPersonSwaps: ["2026-10-14T11:00:00Z"] });
  await t.claim(SAM, P1);
  await t.claim(JR, P2);
  // Another computer's swap lands between this one's read and its write.
  let raced = false;
  t.before.write = (name) => {
    if (name !== "moveProfile" || raced) return;
    raced = true;
    t.put("USER#user-123", "ACCOUNT", { recentPersonSwaps: ["2026-10-14T11:00:00Z", "2026-10-14T11:59:00Z"], version: Number(t.item("USER#user-123", "ACCOUNT")?.version ?? 0) + 1 });
  };
  const refused = await t.claim(ROBIN, P2, { swap: true, keep: [P1] });
  assert.deepEqual([refused.statusCode, body(refused).error], [409, "profile_swap_limit_reached"]);
  assert.ok(t.item("USER#user-123", claimKey(JR)));
});

test("claimKind and releasedBySwap decide by the claims alone", () => {
  const claims = [
    { key: "a", claimedAt: "2026-10-01T00:00:00Z", profile: P1, person: "pa", anchor: "n", anchors: ["nb", "ns"] },
    { key: "b", claimedAt: "2026-10-02T00:00:00Z", profile: P2, partial: true as const, parts: ["ssn"] },
    { key: "c", claimedAt: "2026-09-01T00:00:00Z" },
    { key: "d", claimedAt: "2026-10-03T00:00:00Z", profile: P3, draft: true as const },
  ];
  const asked = (more: Partial<Parameters<typeof claimKind>[1]>) => ({ key: "x", profile: P1, partial: false, parts: partsOf({}), replaces: new Set<string>(), anchor: null, anchors: new Set<string>(), draft: false, ...more });
  assert.equal(claimKind({ profiles: claims }, asked({ key: "a" }), 2).kind, "same");
  assert.equal(claimKind({ profiles: claims }, asked({ anchor: "n" }), 2).kind, "corrected");
  assert.equal(claimKind({ profiles: claims }, asked({ anchor: "m", anchors: new Set(["nb", "xs"]) }), 2).kind, "corrected", "its SSN corrected: the name and date of birth the same");
  assert.equal(claimKind({ profiles: claims }, asked({ anchor: "m", anchors: new Set(["xb", "ns"]) }), 2).kind, "corrected", "its date of birth corrected");
  assert.equal(claimKind({ profiles: claims }, asked({ anchor: "m", anchors: new Set(["xb", "xs"]) }), 2).kind, "new", "two of the three changed");
  assert.equal(claimKind({ profiles: claims }, asked({ profile: P2, anchors: new Set(["nb"]) }), 2).kind, "new", "another profile's person");
  assert.equal(claimKind({ profiles: claims }, asked({ anchor: "n" }), 0).kind, "new", "no corrections left");
  assert.deepEqual(draftsOf({ profiles: claims }, P3).map((claim) => claim.key), ["d"]);
  assert.deepEqual(draftsOf({ profiles: claims }, P1), [], "a run's claim is no draft");
  assert.equal(claimKind({ profiles: claims }, asked({ profile: P2, replaces: new Set(["b"]) }), 2).kind, "completed");
  assert.equal(claimKind({ profiles: claims }, asked({ profile: P2, partial: true, parts: new Set(["dateOfBirth"]), replaces: new Set(["b"]) }), 2).kind, "new", "not more: another part");
  assert.equal(personOf(claims[2]!), "c");
  assert.equal(releasedBySwap({ profiles: claims }, P1, new Set([P2]))?.key, "a");
  assert.equal(releasedBySwap({ profiles: claims }, P4, new Set([P1, P2, P3]))?.key, "c", "one from before profiles were kept");
  assert.equal(releasedBySwap({ profiles: claims.slice(0, 2) }, P4, new Set([P1, P2])), null);
});
