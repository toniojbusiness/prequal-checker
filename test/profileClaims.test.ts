// The plan's people (src/main/api/profileService.ts): a profile's fingerprint, derived on the
// computer from its normalized identity and the account's salt, and claimed with the backend; the
// identity itself never sent.
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, test } from "node:test";
import { ApiClient } from "../src/main/api/apiClient";
import { normalizedIdentity, profileFingerprint, ProfileService } from "../src/main/api/profileService";

const SAM = { firstName: "Sam", lastName: "Sample", dateOfBirth: "1990-01-01", ssn: "123456789" };

test("the identity is the first and last name's letters, the date of birth and the SSN: case, spacing, accents and punctuation don't matter", () => {
  const sam = normalizedIdentity(SAM);
  assert.equal(sam, "oneprofile-person-v1|sam|sample|1990-01-01|123456789");
  assert.equal(normalizedIdentity({ ...SAM, firstName: " SAM ", lastName: "Sam-ple", ssn: "123-45-6789" }), sam);
  assert.equal(normalizedIdentity({ firstName: "Zoë", lastName: "O'Brien", dateOfBirth: "1990-01-01", ssn: "123456789" }), "oneprofile-person-v1|zoe|obrien|1990-01-01|123456789");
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
  assert.deepEqual(Object.keys(sent), ["fingerprint"]);
  assert.equal(sent.fingerprint, await profileFingerprint(normalizedIdentity(SAM) ?? "", "the-account-salt"));
  assert.ok(!seen.some((request) => /123456789|Sample|1990/.test(request.body)));
});

test("past the plan's people, the profile isn't included; signed out, or without its identity, nothing is asked", async () => {
  answers = [json(200, { userId: "u", profiles: { used: 1, max: 1, salt: "s" } }), json(409, { error: "profile_limit_reached", max: 1 })];
  assert.deepEqual(await service().claimProfile(SAM), { included: false, used: 1, max: 1 });
  seen = [];
  assert.equal(await service(false).claimProfile(SAM), null);
  assert.equal(await service().claimProfile({ ...SAM, ssn: "" }), null);
  assert.equal(seen.length, 0);
  // A device the backend refuses: the run goes on, its caller is told by the rejection.
  answers = [json(200, { userId: "u", profiles: { used: 0, max: 2, salt: "s" } }), json(403, { error: "device_unregistered" })];
  await assert.rejects(service().claimProfile(SAM), /device_unregistered/);
});
