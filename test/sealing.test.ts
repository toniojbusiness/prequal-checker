// The results kept sealed with the profiles' vault (sealed.ts, sealing.ts): an older version's
// plaintext ledgers, YOLO summaries, health check and code record sealed by the start's sweep with
// every record kept and no plaintext left, a sweep that fails leaving the plaintext as it was for
// the next start, a file of another key or a damaged one set aside, and an older version writing
// plaintext again beside a sealed record merged in. Every test works in its own temp userData, with
// a stand-in for safeStorage.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import type { SiteRecord, YoloRun } from "../src/shared/types";
import { CodeQuotas, quotaFile } from "../src/main/codeQuota";
import { HealthStore, healthFile, type HealthFile } from "../src/main/healthCheck";
import { lastRecordsIn, ledgerFile, ledgerKind, savedLedger, SiteLedger } from "../src/main/ledger";
import type { Platform } from "../src/main/platforms";
import { openProfiles, profileDir, VAULT_UNAVAILABLE, type Vault } from "../src/main/profiles";
import { readResult, saltedKey } from "../src/main/sealed";
import { SEALING_BACKUP, sealUserData, YOLO_RUN } from "../src/main/sealing";
import { testProfile } from "./profile";

/** The OneProfile account whose profiles these are (its Cognito user id). */
const ACCOUNT = "account-sam";

/** A computer's own encryption: reversible, not plaintext, and what one encrypts another can't read. */
function vaultOf(computer: string): Vault {
  const prefix = `enc-${computer}:`;
  return {
    encrypt: (text) => Buffer.from(`${prefix}${Buffer.from(text).toString("base64")}`),
    decrypt: (data) => {
      const s = data.toString();
      if (!s.startsWith(prefix)) throw new Error("not encrypted on this computer");
      return Buffer.from(s.slice(prefix.length), "base64").toString();
    },
  };
}
const vault = vaultOf("this");

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function newRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), "pq-sealing-test-"));
  roots.push(root);
  return root;
}

const SENT: SiteRecord = { state: "submitted", done: true, reason: "Sign-up sent.", at: "2026-10-01T00:00:00.000Z", account: "created", password: "long" };
const PARKED: SiteRecord = { state: "parked", done: false, reason: "It needs the code the site emailed you.", at: "2026-10-02T00:00:00.000Z", need: "code" };
const RUN: YoloRun = { kind: "signup", test: false, startedAt: "2026-10-01T00:00:00.000Z", endedAt: "2026-10-01T01:00:00.000Z", stopping: false, sites: [{ id: "x-signup", name: "X", state: "done", reason: "Sign-up sent." }] };
const HEALTH: HealthFile = {
  check: { startedAt: "2026-10-03T00:00:00.000Z", endedAt: "2026-10-03T01:00:00.000Z", stopping: false, full: true, concurrency: 3, sites: [{ id: "x-signup", name: "X", kind: "signup", state: "checked", outcome: "passed", reason: "It filled up to its create button." }] },
  lastFull: "2026-10-03T01:00:00.000Z",
  fingerprints: { "x-signup": [["text: first name"]] },
} as HealthFile;
const acme: Platform = { id: "acme", name: "Acme", shared: true };

/** The words only results hold: none may be in any file of userData once sealed (none could be in base64 either). */
const RESULT_TEXT = ["Sign-up sent.", "x-signup", "y-signup", "emailed you", "first name", "create button"];

/**
 * An older version's userData, opened as this one opens it (profiles.ts), then given what that
 * version kept in plaintext: the profile in use's ledgers and YOLO summary, the health check, the
 * code record, and a ledger it set aside as unreadable. Returns the profile's folder.
 */
function olderUserData(root: string): string {
  openProfiles(root, vault, ACCOUNT);
  const dir = profileDir();
  writeFileSync(path.join(dir, "profile.bin"), vault.encrypt(JSON.stringify(testProfile)));
  const key = saltedKey("aa", testProfile.email);
  writeFileSync(path.join(dir, "site-ledger.json"), JSON.stringify({ salt: "aa", profiles: { [key]: { "x-signup": SENT, "y-signup": PARKED } } }, null, 2));
  writeFileSync(path.join(dir, "site-ledger-test.json"), JSON.stringify({ salt: "bb", profiles: { [saltedKey("bb", testProfile.email)]: { "x-signup": PARKED } } }, null, 2));
  writeFileSync(path.join(dir, "site-ledger.json.unreadable-1700000000000"), '{ "salt": "cc", "profiles": { "k": { "y-signup": { "reason": "Sign-up se');
  mkdirSync(path.join(dir, "yolo-runs"), { recursive: true });
  writeFileSync(path.join(dir, "yolo-runs", "2026-10-01T00-00-00-000Z-signup.json"), JSON.stringify(RUN, null, 2));
  writeFileSync(path.join(root, "health-check.json"), JSON.stringify(HEALTH, null, 2));
  writeFileSync(path.join(root, "code-quotas.json"), JSON.stringify({ salt: "dd", platforms: { acme: { addresses: { [saltedKey("dd", testProfile.email)]: [{ at: Date.now() - 60_000, site: "x-signup", result: "received" }] } } } }, null, 2));
  return dir;
}

/** Every file under `dir`, by path. */
function files(dir: string): string[] {
  const out: string[] = [];
  const walk = (at: string) => {
    for (const name of readdirSync(at)) {
      const full = path.join(at, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.push(path.relative(dir, full));
    }
  };
  walk(dir);
  return out.sort();
}

/** Fails where any file of `root` is a plaintext result, or shows a result's words. */
function assertNoPlaintext(root: string): void {
  for (const file of files(root)) {
    assert.doesNotMatch(file, /(site-ledger|site-ledger-test|health-check|code-quotas)\.json|yolo-runs\/.*\.json$/, `${file} is a plaintext result`);
    const text = readFileSync(path.join(root, file), "latin1");
    for (const words of RESULT_TEXT) assert.ok(!text.includes(words), `${file} shows "${words}"`);
  }
}

test("the start's sweep seals an older version's results, every record kept, with no plaintext left and no backup", () => {
  const root = newRoot();
  const dir = olderUserData(root);
  assert.deepEqual(sealUserData(root, vault, false), []);
  assert.deepEqual(files(dir), ["profile.bin", "site-ledger-test.bin", "site-ledger.bin", "site-ledger.bin.unreadable-1700000000000", "yolo-runs/2026-10-01T00-00-00-000Z-signup.bin"]);
  for (const name of ["health-check.bin", "code-quotas.bin"]) assert.ok(existsSync(path.join(root, name)), name);
  assert.ok(!existsSync(path.join(root, SEALING_BACKUP)), "the backup goes once all is sealed");
  assertNoPlaintext(root);
  // Read back as they were, through the stores the app reads them with.
  assert.deepEqual(new SiteLedger(false, profileDir).records(testProfile.email), { "x-signup": SENT, "y-signup": PARKED });
  assert.deepEqual(new SiteLedger(true, profileDir).records(testProfile.email), { "x-signup": PARKED });
  assert.deepEqual(readResult(path.join(dir, "yolo-runs", "2026-10-01T00-00-00-000Z-signup.bin"), vault, YOLO_RUN), RUN);
  assert.deepEqual(new HealthStore(() => healthFile(root), vault).load(), HEALTH);
  const quotas = JSON.parse(vault.decrypt(readFileSync(quotaFile(root)))) as { platforms: Record<string, { addresses: Record<string, Array<{ site: string }>> }> };
  assert.deepEqual(quotas.platforms.acme!.addresses[saltedKey("dd", testProfile.email)]!.map((r) => r.site), ["x-signup"]);
  assert.equal(new CodeQuotas(() => quotaFile(root), vault).state(acme, testProfile.email).open, true);
  // What an older version set aside is kept, as it was, sealed.
  assert.match(vault.decrypt(readFileSync(path.join(dir, "site-ledger.bin.unreadable-1700000000000"))), /^\{ "salt": "cc"/);
  // A second start has nothing to do.
  const before = files(root).map((f) => [f, readFileSync(path.join(root, f), "latin1")]);
  assert.deepEqual(sealUserData(root, vault, false), []);
  assert.deepEqual(files(root).map((f) => [f, readFileSync(path.join(root, f), "latin1")]), before);
});

test("a sweep cut short leaves the plaintext as it was and its backup, and the next start's seals the rest", () => {
  const root = newRoot();
  const dir = olderUserData(root);
  const plain = readFileSync(path.join(dir, "site-ledger.json"), "utf8");
  // The disk fills after the first file sealed.
  let sealed = 0;
  const filling: Vault = { ...vault, encrypt: (text) => {
    if (++sealed > 1) throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
    return vault.encrypt(text);
  } };
  const notices = sealUserData(root, filling, false);
  assert.match(notices.at(-1)!, /couldn't be encrypted yet, so they stay as they were\. The app tries again at its next start\./);
  assert.equal(readFileSync(path.join(dir, "site-ledger.json"), "utf8"), plain, "the plaintext untouched");
  // The backup holds every file as it was before any was sealed.
  const backup = path.join(root, SEALING_BACKUP);
  assert.equal(readFileSync(path.join(backup, path.relative(root, dir), "site-ledger.json"), "utf8"), plain);
  assert.ok(existsSync(path.join(backup, "health-check.json")));
  // Until then, what is there is read, the plaintext left as it is: no outcome is lost to a failed seal.
  assert.deepEqual(readResult(ledgerFile(dir, false), filling, ledgerKind(testProfile.email))!.profiles[saltedKey("aa", testProfile.email)], { "x-signup": SENT, "y-signup": PARKED });
  assert.equal(readFileSync(path.join(dir, "site-ledger.json"), "utf8"), plain);
  assert.deepEqual(sealUserData(root, vault, false), []);
  const ledger = new SiteLedger(false, profileDir);
  assert.ok(!existsSync(backup));
  assertNoPlaintext(root);
  assert.deepEqual(ledger.records(testProfile.email), { "x-signup": SENT, "y-signup": PARKED });
});

test("a sealed record another computer's key made, or a damaged one, is set aside, never read as another's and never left plaintext", () => {
  const root = newRoot();
  openProfiles(root, vault, ACCOUNT);
  // A ledger sealed elsewhere (a userData copied from another computer).
  writeFileSync(ledgerFile(profileDir(), false), vaultOf("other").encrypt(JSON.stringify({ salt: "aa", profiles: { k: { "x-signup": SENT } } })));
  const said: string[] = [];
  const ledger = new SiteLedger(false, profileDir, (message) => said.push(message));
  assert.deepEqual(ledger.records(testProfile.email), {});
  assert.match(said[0]!, /couldn't be read, so a new record was started\. The old one is kept as site-ledger\.bin\.unreadable-\d+/);
  ledger.record(testProfile.email, "y-signup", PARKED);
  assert.ok(readdirSync(profileDir()).some((f) => /^site-ledger\.bin\.unreadable-\d+$/.test(f)));
  assert.deepEqual(new SiteLedger(false, profileDir).records(testProfile.email), { "y-signup": PARKED });
  // A damaged health check: set aside the same way, and a new one started.
  writeFileSync(healthFile(root), "enc-this:not base64 JSON");
  const health = new HealthStore(() => healthFile(root), vault, (message) => said.push(message));
  assert.deepEqual(health.load(), { check: null, lastFull: null, fingerprints: {} });
  assert.match(said.at(-1)!, /saved health check couldn't be read, so a new record was started \(the old one is kept as health-check\.bin\.unreadable-\d+\)/);
  // A damaged plaintext copy found by the sweep: kept sealed as it was, not as plaintext.
  writeFileSync(path.join(profileDir(), "site-ledger-test.json"), "{ half a fi");
  const notices = sealUserData(root, vault, false);
  assert.match(notices[0]!, /An older copy of site-ledger-test\.bin couldn't be read\. It is kept, encrypted, as site-ledger-test\.bin\.unreadable-\d+\./);
  const aside = readdirSync(profileDir()).find((f) => f.startsWith("site-ledger-test.bin.unreadable-"))!;
  assert.equal(vault.decrypt(readFileSync(path.join(profileDir(), aside))), "{ half a fi");
  assertNoPlaintext(root);
});

test("an older version writing plaintext again beside a sealed ledger, with a salt of its own, is merged in for the profile's email, site by site", () => {
  const root = newRoot();
  const dir = olderUserData(root);
  sealUserData(root, vault, false);
  // The older version found no ledger, started one, and recorded a later run of x and a new z.
  const later: SiteRecord = { state: "failed", done: false, reason: "The site didn't load.", at: "2026-10-05T00:00:00.000Z" };
  writeFileSync(path.join(dir, "site-ledger.json"), JSON.stringify({ salt: "ee", profiles: { [saltedKey("ee", testProfile.email)]: { "x-signup": later, "z-signup": SENT } } }));
  const ledger = new SiteLedger(false, profileDir);
  const records = ledger.records(testProfile.email);
  // The later run's outcome, with the account and the password it was made with still known.
  assert.deepEqual(records["x-signup"], { ...later, account: "created", password: "long" });
  assert.deepEqual(records["y-signup"], PARKED);
  assert.deepEqual(records["z-signup"], SENT);
  assert.ok(!existsSync(path.join(dir, "site-ledger.json")), "sealed in as it was read");
  // Another profile's records, read without its email, are what that profile last recorded.
  assert.deepEqual(Object.keys(lastRecordsIn(dir, false)).sort(), ["x-signup", "y-signup", "z-signup"]);
  assert.deepEqual(Object.keys(savedLedger(dir, false)!.profiles), [saltedKey(savedLedger(dir, false)!.salt, testProfile.email)]);
});

test("a customer's build keeps no page shapes; the owner's internal build keeps them", () => {
  const root = newRoot();
  openProfiles(root, vault, ACCOUNT);
  const shapes = path.join(root, "page-shapes", "x-signup", "2026-10-01T00-00-00-000Z");
  mkdirSync(shapes, { recursive: true });
  writeFileSync(path.join(shapes, "page-1.json"), JSON.stringify({ page: 1, fields: [{ label: "First name" }] }));
  sealUserData(root, vault, false);
  assert.ok(existsSync(shapes));
  sealUserData(root, vault, true);
  assert.ok(!existsSync(path.join(root, "page-shapes")));
});

test("encryption the OS refuses stops the sweep, said as such, with nothing set aside or removed", () => {
  const root = newRoot();
  const dir = olderUserData(root);
  const before = files(root);
  const refusing: Vault = {
    encrypt: () => { throw Object.assign(new Error("OS encryption is unavailable, refusing to store or read profiles"), { code: VAULT_UNAVAILABLE }); },
    decrypt: () => { throw Object.assign(new Error("OS encryption is unavailable, refusing to store or read profiles"), { code: VAULT_UNAVAILABLE }); },
  };
  assert.throws(() => sealUserData(root, refusing, false), /OS encryption is unavailable/);
  assert.deepEqual(files(root).filter((f) => !f.startsWith(SEALING_BACKUP)), before);
  assert.ok(existsSync(path.join(dir, "site-ledger.json")));
});
