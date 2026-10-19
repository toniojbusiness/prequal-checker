// The plan's people (src/main/api/profileService.ts): a profile's fingerprint, derived on the
// computer from its normalized identity and the account's salt, and claimed with the backend; the
// identity itself never sent.
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, test } from "node:test";
import { ApiClient } from "../src/main/api/apiClient";
import { anchorIdentity, claimIdentity, nameAnchors, normalizedIdentity, partialIdentity, profileFingerprint, ProfileService } from "../src/main/api/profileService";

const SAM = { firstName: "Sam", lastName: "Sample", dateOfBirth: "1990-01-01", ssn: "123456789", addressLine1: "1 Example Street", zip: "00000" };

test("the identity is the first and last name's letters, the date of birth and the SSN: case, spacing, accents and punctuation don't matter", () => {
  const sam = normalizedIdentity(SAM);
  assert.equal(sam, "oneprofile-person-v1|sam|sample|1990-01-01|123456789");
  assert.equal(normalizedIdentity({ ...SAM, firstName: " SAM ", lastName: "Sam-ple", ssn: "123-45-6789" }), sam);
  assert.equal(normalizedIdentity({ ...SAM, firstName: "Zoë", lastName: "O'Brien" }), "oneprofile-person-v1|zoe|obrien|1990-01-01|123456789");
  assert.notEqual(normalizedIdentity({ ...SAM, dateOfBirth: "1990-01-02" }), sam);
  for (const missing of [{ firstName: "" }, { lastName: "--" }, { dateOfBirth: "01/01/1990" }, { ssn: "12345" }]) assert.equal(normalizedIdentity({ ...SAM, ...missing }), null);
});

test("a fingerprint is fixed for an identity and salt, unrelated with another salt, and says nothing of the identity", async () => {
  const identity = normalizedIdentity(SAM) ?? "";
  const one = await profileFingerprint(identity, "salt-of-account-one");
  assert.equal(await profileFingerprint(identity, "salt-of-account-one"), one);
  assert.match(one, /^[A-Za-z0-9_-]{43}$/);
  // The same person on another account: another salt, another fingerprint.
  assert.notEqual(await profileFingerprint(identity, "salt-of-account-two"), one);
  assert.notEqual(await profileFingerprint(normalizedIdentity({ ...SAM, ssn: "123456780" }) ?? "", "salt-of-account-one"), one);
  assert.ok(!one.includes("123456789") && !one.toLowerCase().includes("sample"));
});

type Handler = (req: IncomingMessage, res: ServerResponse) => void;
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
    req.on("end", () => answer(req, res));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const service = (signedIn = true, account: () => string | null = () => null) => new ProfileService(new ApiClient({ baseUrl: base, token: async () => "token", retryDelayMs: 1 }), () => signedIn, account);
/** The profile's code (RunService.profileCode), and this computer's other profiles' codes, as main.ts claims a run's profile. */
const P1 = "profileOne000000000000";
const P2 = "profileTwo000000000000";
const FOR = { profile: P1, keep: [P1, P2] };

test("a profile is claimed with its fingerprint, from the account's salt, for its code: the backend is sent that and nothing else of it", async () => {
  answers = [json(200, { userId: "u", profiles: { used: 0, max: 2, salt: "the-account-salt" } }), json(200, { profile: { new: true, change: "new" }, profiles: { used: 1, max: 2, swapsLeft: 2, swapsPer30Days: 2 } })];
  const fingerprint = await profileFingerprint(normalizedIdentity(SAM) ?? "", "the-account-salt");
  assert.deepEqual(await service().claimProfile(SAM, FOR), { included: true, used: 1, max: 2, change: "new", swapsLeft: 2, swapsPer30Days: 2, nextSwapAt: null, replaceable: false, fingerprint });
  assert.deepEqual(seen.map((request) => `${request.method} ${request.url}`), ["GET /me", "POST /profiles/claim"]);
  const sent = JSON.parse(seen[1]?.body ?? "");
  assert.deepEqual(Object.keys(sent), ["fingerprint", "profile", "replaces", "anchor", "anchors", "keep"]);
  assert.equal(sent.fingerprint, fingerprint);
  assert.equal(sent.profile, P1);
  // The other profiles' codes, whose people a swap keeps: never the profile's own.
  assert.deepEqual(sent.keep, [P2]);
  // The same profile's fingerprints from before it had its SSN or date of birth, for the backend to move a claim by.
  assert.equal(sent.replaces.length, 3);
  // Its date of birth and SSN's, which stays the same while its name is corrected; its name's with each, the same while the other is.
  assert.equal(sent.anchor, await profileFingerprint(anchorIdentity(SAM) ?? "", "the-account-salt"));
  assert.deepEqual(sent.anchors, await Promise.all(nameAnchors(SAM).map((anchor) => profileFingerprint(anchor, "the-account-salt"))));
  assert.ok(!seen.some((request) => /123456789|Sample|1990/.test(request.body)));
  // A run's claim: no draft. A save's: a draft, until its person runs.
  assert.equal(sent.draft, undefined);
  answers = [json(200, { userId: "u", profiles: { used: 1, max: 2, salt: "the-account-salt" } }), json(200, { profile: { new: false, change: "same" }, profiles: { used: 1, max: 2 } })];
  seen = [];
  await service().claimProfile(SAM, { ...FOR, draft: true });
  assert.equal(JSON.parse(seen.at(-1)?.body ?? "{}").draft, true);
});

test("a removed profile's drafts are given back by its code; signed out, nothing is asked", async () => {
  answers = [json(200, { released: 1, profiles: { used: 2 } })];
  seen = [];
  assert.deepEqual(await service().release(P1), { released: 1, profiles: { used: 2 } });
  assert.deepEqual([seen[0]?.method, seen[0]?.url, JSON.parse(seen[0]?.body ?? "")], ["POST", "/profiles/release", { profile: P1 }]);
  seen = [];
  assert.equal(await service(false).release(P1), null);
  assert.equal(seen.length, 0);
});

test("the name's anchors are the name with the date of birth, and with the SSN: one of the three corrected keeps one; none without the whole identity", () => {
  assert.deepEqual(nameAnchors(SAM), ["oneprofile-person-name-birth-v1|sam|sample|1990-01-01", "oneprofile-person-name-ssn-v1|sam|sample|123456789"]);
  const [birth, ssn] = nameAnchors(SAM);
  assert.equal(nameAnchors({ ...SAM, ssn: "987654321" })[0], birth, "the SSN corrected: the name and date of birth stay");
  assert.equal(nameAnchors({ ...SAM, dateOfBirth: "1991-02-02" })[1], ssn, "the date of birth corrected: the name and SSN stay");
  assert.equal(nameAnchors({ ...SAM, firstName: "SAM", lastName: "Sample-" })[0], birth, "the name as normalizedIdentity takes it");
  assert.deepEqual(nameAnchors({ ...SAM, ssn: "" }), []);
  assert.deepEqual(claimIdentity(SAM)?.anchors, nameAnchors(SAM));
});

test("past the plan's people, the profile isn't included: whether a swap could take it on, the swaps left and when the next frees up", async () => {
  answers = [json(200, { userId: "u", profiles: { used: 2, max: 2, salt: "s" } }), json(409, { error: "profile_limit_reached", max: 2, swapsLeft: 1, swapsPer30Days: 2, nextSwapAt: null, replaceable: true })];
  const refused = await service().claimProfile(SAM, FOR);
  assert.deepEqual({ ...refused, fingerprint: undefined }, { included: false, used: 2, max: 2, change: null, swapsLeft: 1, swapsPer30Days: 2, nextSwapAt: null, replaceable: true, fingerprint: undefined });
  // A swap asked for, with none left: refused, saying when the next is free.
  answers = [json(200, { userId: "u", profiles: { used: 2, max: 2, salt: "s" } }), json(409, { error: "profile_swap_limit_reached", max: 2, swapsPer30Days: 2, nextSwapAt: "2026-11-13T12:00:00Z" })];
  seen = [];
  const none = await service().claimProfile(SAM, { ...FOR, swap: true });
  assert.deepEqual([none?.included, none?.swapsLeft, none?.nextSwapAt, none?.replaceable], [false, 0, "2026-11-13T12:00:00Z", false]);
  assert.equal(JSON.parse(seen[1]?.body ?? "").swap, true);
  seen = [];
  assert.equal(await service(false).claimProfile(SAM, FOR), null);
  assert.equal(await service().claimProfile({ ...SAM, firstName: "" }, FOR), null);
  assert.equal(await service().claimProfile({ ...SAM, ssn: "", addressLine1: "" }, FOR), null);
  assert.equal(seen.length, 0);
  // A device the backend refuses: its caller is told by the rejection.
  answers = [json(200, { userId: "u", profiles: { used: 0, max: 2, salt: "s" } }), json(403, { error: "device_unregistered" })];
  await assert.rejects(service().claimProfile(SAM, FOR), /device_unregistered/);
});

test("the account's salt is asked once, and each fingerprint derived once, for the runs and trial sign-ups after", async () => {
  const salt = "the-account-salt";
  answers = [json(200, { userId: "u", profiles: { used: 0, max: 2, salt } }), json(200, { profile: { new: false, change: "same" }, profiles: { used: 1, max: 2 } })];
  const claims = service(true, () => "user-1");
  const first = await claims.claimProfile(SAM, FOR);
  seen = [];
  answers = [json(200, { profile: { new: false, change: "same" }, profiles: { used: 1, max: 2 } })];
  assert.equal((await claims.claimProfile(SAM, FOR))?.fingerprint, first?.fingerprint);
  assert.deepEqual(seen.map((request) => request.url), ["/profiles/claim"], "no GET /me again");
  assert.equal(await claims.fingerprint(SAM), first?.fingerprint);
  assert.equal(await claims.fingerprint({ ...SAM, firstName: "" }), null);
  assert.equal(await service(false).fingerprint(SAM), null);
});

test("an anchor is the date of birth and SSN alone: the same while the name is corrected, none without both", () => {
  assert.equal(anchorIdentity(SAM), "oneprofile-person-anchor-v1|1990-01-01|123456789");
  assert.equal(anchorIdentity({ ...SAM, firstName: "Sammy", lastName: "Sampel", addressLine1: "2 Other Road" }), anchorIdentity(SAM));
  assert.equal(anchorIdentity({ ...SAM, ssn: "123-45-6789" }), anchorIdentity(SAM));
  assert.equal(anchorIdentity({ ...SAM, ssn: "" }), null);
  assert.equal(anchorIdentity({ ...SAM, dateOfBirth: "" }), null);
  assert.equal(claimIdentity({ ...SAM, ssn: "" })?.anchor, null, "a partial identity has none");
});

test("a profile without its SSN or date of birth is claimed by its name and address with what it has, marked partial with its parts", async () => {
  const salt = "the-account-salt";
  const claims: Array<Record<string, unknown>> = [];
  for (const missing of [{ ssn: "", dateOfBirth: "" }, { ssn: "" }, {}]) {
    answers = [json(200, { userId: "u", profiles: { used: 1, max: 2, salt } }), json(200, { profile: { new: false }, profiles: { used: 1, max: 2 } })];
    seen = [];
    assert.equal((await service().claimProfile({ ...SAM, ...missing }, { profile: P1, keep: [] }))?.included, true);
    claims.push(JSON.parse(seen[1]?.body ?? ""));
  }
  const [none, withBirth, whole] = claims as Array<{ fingerprint: string; partial?: true; parts?: string[]; replaces?: string[]; anchor?: string }>;
  const partial = async (keep: { dateOfBirth: boolean; ssn: boolean }) => profileFingerprint(partialIdentity(SAM, keep) ?? "", salt);
  // Name and address only: nothing it replaces.
  assert.deepEqual(none, { fingerprint: await partial({ dateOfBirth: false, ssn: false }), profile: P1, partial: true });
  // The date of birth added: the claim by name and address alone is moved to it.
  assert.deepEqual(withBirth, { fingerprint: await partial({ dateOfBirth: true, ssn: false }), profile: P1, partial: true, parts: ["dateOfBirth"], replaces: [none!.fingerprint] });
  // The SSN added too: the whole identity, moving whichever partial claim there is, and its anchor.
  assert.deepEqual([whole!.partial, whole!.parts], [undefined, undefined]);
  assert.ok(whole!.replaces!.includes(none!.fingerprint) && whole!.replaces!.includes(withBirth!.fingerprint));
  assert.ok(whole!.anchor);
  assert.ok(!seen.some((request) => /123456789|Sample|1990|Example/i.test(request.body)), "no personal data sent");
});

test("a partial identity is the name and address, case, accents and punctuation aside; the date of birth or SSN in it only as kept", () => {
  const keep = { dateOfBirth: false, ssn: false };
  assert.equal(partialIdentity(SAM, keep), "oneprofile-person-partial-v1|sam|sample|1examplestreet|00000||");
  assert.equal(partialIdentity({ ...SAM, firstName: " SAM ", addressLine1: "1 example street." }, keep), partialIdentity(SAM, keep));
  assert.equal(partialIdentity(SAM, { dateOfBirth: true, ssn: true }), "oneprofile-person-partial-v1|sam|sample|1examplestreet|00000|1990-01-01|123456789");
  assert.notEqual(partialIdentity({ ...SAM, zip: "00001" }, keep), partialIdentity(SAM, keep));
  assert.equal(partialIdentity({ ...SAM, addressLine1: "" }, keep), null);
  assert.deepEqual(claimIdentity({ ...SAM, ssn: "", dateOfBirth: "" }), { identity: partialIdentity(SAM, keep), partial: true, parts: [], replaces: [], anchor: null, anchors: [] });
  assert.deepEqual(claimIdentity({ ...SAM, ssn: "" })?.parts, ["dateOfBirth"]);
  assert.equal(claimIdentity({ ...SAM, ssn: "" })?.partial, true);
  assert.equal(claimIdentity(SAM)?.identity, normalizedIdentity(SAM));
});
