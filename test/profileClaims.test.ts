// The plan's people (src/main/api/profileService.ts): a profile's fingerprint, derived on the
// computer from its normalized identity and the account's salt, and claimed with the backend; the
// identity itself never sent.
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, test } from "node:test";
import { ApiClient } from "../src/main/api/apiClient";
import { claimIdentity, normalizedIdentity, partialIdentity, profileFingerprint, ProfileService } from "../src/main/api/profileService";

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

const service = (signedIn = true) => new ProfileService(new ApiClient({ baseUrl: base, token: async () => "token", retryDelayMs: 1 }), () => signedIn);

test("a profile is claimed with its fingerprint, from the account's salt: the backend is sent that and nothing else of it", async () => {
  answers = [json(200, { userId: "u", profiles: { used: 0, max: 2, salt: "the-account-salt" } }), json(200, { profile: { new: true }, profiles: { used: 1, max: 2 } })];
  assert.deepEqual(await service().claimProfile(SAM), { included: true, used: 1, max: 2 });
  assert.deepEqual(seen.map((request) => `${request.method} ${request.url}`), ["GET /me", "POST /profiles/claim"]);
  const sent = JSON.parse(seen[1]?.body ?? "");
  assert.deepEqual(Object.keys(sent), ["fingerprint", "replaces"]);
  assert.equal(sent.fingerprint, await profileFingerprint(normalizedIdentity(SAM) ?? "", "the-account-salt"));
  // The same profile's fingerprints from before it had its SSN or date of birth, for the backend to move a claim by.
  assert.equal(sent.replaces.length, 3);
  assert.ok(!seen.some((request) => /123456789|Sample|1990/.test(request.body)));
});

test("past the plan's people, the profile isn't included; signed out, or without a name (or an address, short of its whole identity), nothing is asked", async () => {
  answers = [json(200, { userId: "u", profiles: { used: 1, max: 1, salt: "s" } }), json(409, { error: "profile_limit_reached", max: 1 })];
  assert.deepEqual(await service().claimProfile(SAM), { included: false, used: 1, max: 1 });
  seen = [];
  assert.equal(await service(false).claimProfile(SAM), null);
  assert.equal(await service().claimProfile({ ...SAM, firstName: "" }), null);
  assert.equal(await service().claimProfile({ ...SAM, ssn: "", addressLine1: "" }), null);
  assert.equal(seen.length, 0);
  // A device the backend refuses: the run goes on, its caller is told by the rejection.
  answers = [json(200, { userId: "u", profiles: { used: 0, max: 2, salt: "s" } }), json(403, { error: "device_unregistered" })];
  await assert.rejects(service().claimProfile(SAM), /device_unregistered/);
});

test("a profile without its SSN or date of birth is claimed by its name and address with what it has, marked partial", async () => {
  const salt = "the-account-salt";
  const claims: Array<Record<string, unknown>> = [];
  for (const missing of [{ ssn: "", dateOfBirth: "" }, { ssn: "" }, {}]) {
    answers = [json(200, { userId: "u", profiles: { used: 1, max: 2, salt } }), json(200, { profile: { new: false }, profiles: { used: 1, max: 2 } })];
    seen = [];
    assert.deepEqual(await service().claimProfile({ ...SAM, ...missing }), { included: true, used: 1, max: 2 });
    claims.push(JSON.parse(seen[1]?.body ?? ""));
  }
  const [none, withBirth, whole] = claims as Array<{ fingerprint: string; partial?: true; replaces?: string[] }>;
  const partial = async (keep: { dateOfBirth: boolean; ssn: boolean }) => profileFingerprint(partialIdentity(SAM, keep) ?? "", salt);
  // Name and address only: nothing it replaces.
  assert.deepEqual(none, { fingerprint: await partial({ dateOfBirth: false, ssn: false }), partial: true });
  // The date of birth added: the claim by name and address alone is moved to it.
  assert.deepEqual(withBirth, { fingerprint: await partial({ dateOfBirth: true, ssn: false }), partial: true, replaces: [none!.fingerprint] });
  // The SSN added too: the whole identity, moving whichever partial claim there is.
  assert.equal(whole!.partial, undefined);
  assert.ok(whole!.replaces!.includes(none!.fingerprint) && whole!.replaces!.includes(withBirth!.fingerprint));
  assert.ok(!seen.some((request) => /123456789|Sample|1990|Example/i.test(request.body)), "no personal data sent");
});

test("a partial identity is the name and address, case, accents and punctuation aside; the date of birth or SSN in it only as kept", () => {
  const keep = { dateOfBirth: false, ssn: false };
  assert.equal(partialIdentity(SAM, keep), "oneprofile-person-partial-v1|sam|sample|1examplestreet|00000||");
  assert.equal(partialIdentity({ ...SAM, firstName: " SAM ", addressLine1: "1 example street." }, keep), partialIdentity(SAM, keep));
  assert.equal(partialIdentity(SAM, { dateOfBirth: true, ssn: true }), "oneprofile-person-partial-v1|sam|sample|1examplestreet|00000|1990-01-01|123456789");
  assert.notEqual(partialIdentity({ ...SAM, zip: "00001" }, keep), partialIdentity(SAM, keep));
  assert.equal(partialIdentity({ ...SAM, addressLine1: "" }, keep), null);
  assert.deepEqual(claimIdentity({ ...SAM, ssn: "", dateOfBirth: "" }), { identity: partialIdentity(SAM, keep), partial: true, replaces: [] });
  assert.equal(claimIdentity({ ...SAM, ssn: "" })?.partial, true);
  assert.equal(claimIdentity(SAM)?.identity, normalizedIdentity(SAM));
});
