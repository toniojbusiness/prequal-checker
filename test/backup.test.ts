// The backup's sealed format (backup.ts) and its three-way merge (backupMerge.ts): what is uploaded
// opens only with the passphrase's key and holds nothing readable without it; a sync takes what
// changed on one side, merges outcomes site by site, and keeps both of a profile changed on two
// computers.
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { test } from "node:test";
import { BackupError, type BackupPayload, keyFor, keyFits, newBackupKey, openBackup, readBackupHeader, sealBackup } from "../src/main/backup";
import { copyId, copyName, mergeLedgers, mergeValues, planSync, type Snapshot, type SyncedProfile } from "../src/main/backupMerge";
import { saltedKey } from "../src/main/sealed";
import type { SiteRecord } from "../src/shared/types";
import { testProfile } from "./profile";

const PASSPHRASE = "violet tractor seldom harbor";
/** scrypt's cheapest the header takes, for speed: the format, not the cost, is what is tested. */
const CHEAP = { N: 2 ** 15, r: 8, p: 1 };

const values = { ...testProfile } as unknown as Record<string, unknown>;
const record = (at: string, over: Partial<SiteRecord> = {}): SiteRecord => ({ state: "submitted", done: true, reason: "Sign-up sent.", at, ...over });
const ledgerOf = (sites: Record<string, SiteRecord>, salt = "aa") => ({ salt, profiles: { [saltedKey(salt, testProfile.email)]: sites } });
const profile = (over: Partial<SyncedProfile> = {}): SyncedProfile => ({ id: "aaaaaaaaaaaa", name: "Zelinda", profile: values, ledger: ledgerOf({ "x-signup": record("2026-10-01T00:00:00.000Z") }), ...over });
const snapshot = (...profiles: SyncedProfile[]): Snapshot => ({ profiles, conflicts: [] });
const payload = (...profiles: SyncedProfile[]): BackupPayload => ({ ...snapshot(...profiles), savedAt: "2026-10-17T12:00:00.000Z", appVersion: "1.2.9", by: "Sam's MacBook" });

test("a backup opens with its passphrase's key alone, and the bytes uploaded hold nothing of a profile readable without it", async () => {
  const key = await newBackupKey(PASSPHRASE, CHEAP);
  const sealed = sealBackup(payload(profile()), key);
  const text = sealed.toString("latin1");
  for (const secret of [testProfile.ssn, testProfile.email, testProfile.firstName, testProfile.lastName, testProfile.phone, testProfile.addressLine1, "Zelinda", "x-signup"]) assert.ok(!text.includes(secret), secret);
  // Not even gzip's magic: the compressed bytes are sealed, so nothing can be decompressed without the key.
  assert.throws(() => gunzipSync(sealed.subarray(sealed.indexOf(0x0a) + 1)));
  const header = readBackupHeader(sealed);
  assert.deepEqual(Object.keys(header).sort(), ["backupId", "cipher", "compression", "format", "iv", "kdf", "version"]);
  assert.equal(header.backupId, key.backupId);
  // Typed again on another computer: the same key, from the header's salt.
  const again = await keyFor(sealed, PASSPHRASE);
  assert.ok(again.key.equals(key.key));
  assert.ok(keyFits(sealed, again));
  assert.deepEqual(openBackup(sealed, again), payload(profile()));
  // A wrong passphrase, or a byte changed anywhere, opens nothing.
  const wrong = await keyFor(sealed, "violet tractor seldom harbour");
  assert.throws(() => openBackup(sealed, wrong), (err) => err instanceof BackupError && err.code === "wrong-passphrase");
  for (const at of [sealed.length - 1, sealed.length - 40, sealed.indexOf(0x0a) + 3]) {
    const changed = Buffer.from(sealed);
    changed[at]! ^= 1;
    assert.throws(() => openBackup(changed, key), (err) => err instanceof BackupError && err.code === "wrong-passphrase", String(at));
  }
  // The header is sealed with it: one changed is a backup that doesn't open.
  const head = sealed.subarray(0, sealed.indexOf(0x0a)).toString();
  const edited = Buffer.concat([Buffer.from(head.replace('"compression":"gzip"', '"compression":"gzip" ')), sealed.subarray(sealed.indexOf(0x0a))]);
  assert.throws(() => openBackup(edited, key), (err) => err instanceof BackupError && err.code === "wrong-passphrase");
});

test("another backup (turned on again elsewhere with a new passphrase), a newer app's and one that isn't a backup say so", async () => {
  const key = await newBackupKey(PASSPHRASE, CHEAP);
  const other = await newBackupKey(PASSPHRASE, CHEAP);
  const sealed = sealBackup(payload(profile()), other);
  assert.ok(!keyFits(sealed, key));
  assert.throws(() => openBackup(sealed, key), (err) => err instanceof BackupError && err.code === "other-backup");
  const newer = Buffer.from(sealed.toString("latin1").replace('"version":1', '"version":2'), "latin1");
  assert.throws(() => readBackupHeader(newer), (err) => err instanceof BackupError && err.code === "newer-version");
  assert.throws(() => readBackupHeader(Buffer.from("PK\u0003\u0004 not one")), (err) => err instanceof BackupError && err.code === "not-a-backup");
  const weak = Buffer.from(sealed.toString("latin1").replace(/"N":\d+/, '"N":1024'), "latin1");
  assert.throws(() => readBackupHeader(weak), (err) => err instanceof BackupError && err.code === "damaged");
});

test("values: a part changed on one side is taken; site passwords, Site questions answers and remembered answers merge one by one; details changed on both conflict", () => {
  const base = { ...values, phone: "2065550100", sitePasswords: { a: "1" }, siteQuestions: [], savedAnswers: [] };
  const local = { ...base, phone: "2065550111" };
  assert.deepEqual(mergeValues(base, local, base), local);
  assert.deepEqual(mergeValues(base, base, local), local);
  // A run here answered a question, a run there saved a site's password: both kept.
  const asked = { site: "six-flags-signup", siteName: "Six Flags", question: "Home park", control: "text", options: [], answer: "Cedar Point" };
  const here = { ...base, siteQuestions: [asked] };
  const there = { ...base, phone: "2065550199", sitePasswords: { a: "1", b: "2" }, savedAnswers: [{ question: "favourite colour", answer: "Teal" }] };
  assert.deepEqual(mergeValues(base, here, there), { ...there, siteQuestions: [asked] });
  // The same password changed differently on both, or the details: a conflict.
  assert.equal(mergeValues(base, { ...base, sitePasswords: { a: "3" } }, { ...base, sitePasswords: { a: "4" } }), "conflict");
  assert.equal(mergeValues(base, local, { ...base, city: "Tacoma" }), "conflict");
  // One side deleted an answer, the other changed it: the change is kept.
  const answered = { ...base, savedAnswers: [{ question: "q", answer: "a" }] };
  assert.deepEqual(mergeValues(answered, { ...answered, savedAnswers: [] }, { ...answered, savedAnswers: [{ question: "q", answer: "b" }] }), { ...answered, savedAnswers: [{ question: "q", answer: "b" }] });
});

test("outcomes merge site by site: each side's new sites kept, a site changed on both the later run's with what is kept once known", () => {
  const base = ledgerOf({ "x-signup": record("2026-10-01T00:00:00.000Z") });
  const here = ledgerOf({ "x-signup": record("2026-10-01T00:00:00.000Z"), "y-signup": record("2026-10-02T00:00:00.000Z", { account: "created" }) });
  const there = ledgerOf({ "x-signup": record("2026-10-03T00:00:00.000Z", { state: "failed", done: false, reason: "Timed out" }), "z-signup": record("2026-10-03T00:00:00.000Z") });
  const merged = mergeLedgers(base, here, there, testProfile.email) as ReturnType<typeof ledgerOf>;
  const sites = Object.values(merged.profiles)[0]!;
  assert.deepEqual(Object.keys(sites).sort(), ["x-signup", "y-signup", "z-signup"]);
  assert.equal(sites["x-signup"]!.state, "failed");
  // Both ran the same site: the later run's, the account found by the earlier kept.
  const a = ledgerOf({ "x-signup": record("2026-10-04T00:00:00.000Z", { account: "existing" }) });
  const b = ledgerOf({ "x-signup": record("2026-10-05T00:00:00.000Z", { state: "failed", done: false }) });
  const both = Object.values((mergeLedgers(base, a, b, testProfile.email) as ReturnType<typeof ledgerOf>).profiles)[0]!["x-signup"]!;
  assert.equal(both.at, "2026-10-05T00:00:00.000Z");
  assert.equal(both.account, "existing");
  // The other side's ledger keyed with another salt: its records are this one's, keyed again.
  const salted = ledgerOf({ "w-signup": record("2026-10-06T00:00:00.000Z") }, "bb");
  const resalted = mergeLedgers(null, here, salted, testProfile.email) as ReturnType<typeof ledgerOf>;
  assert.deepEqual(Object.keys(resalted.profiles), [saltedKey("aa", testProfile.email)]);
  assert.ok(resalted.profiles[saltedKey("aa", testProfile.email)]!["w-signup"]);
});

test("a sync takes the other computer's changes, keeps this one's, and adds, removes and keeps profiles as each side did", () => {
  const sam = profile();
  const alex = profile({ id: "bbbbbbbbbbbb", name: "Alex", profile: { ...values, firstName: "Alex", email: "alex@example.com" } });
  const base = snapshot(sam, alex);
  const at = "2026-10-17T12:00:00.000Z";
  // Nothing changed: nothing to do.
  assert.deepEqual(planSync(base, base, base, "Sam's MacBook", at).steps, []);
  // Changed there: merged here. Changed here: nothing to do here (the upload takes it).
  const phoned = { ...sam, profile: { ...values, phone: "2065550199" } };
  assert.deepEqual(planSync(base, base, snapshot(phoned, alex), "Sam's MacBook", at).steps, [{ kind: "update", id: sam.id }]);
  assert.deepEqual(planSync(base, snapshot(phoned, alex), base, "Sam's MacBook", at).steps, []);
  // Added there: added here, said. Deleted there, unchanged here: deleted here, said.
  const pat = profile({ id: "cccccccccccc", name: "Pat", profile: null, ledger: null });
  const added = planSync(base, base, snapshot(sam, alex, pat), "Sam's MacBook", at);
  assert.deepEqual(added.steps, [{ kind: "add", profile: pat }]);
  assert.match(added.notices[0]!, /“Pat” was added from your backup, made on Sam's MacBook/);
  const removed = planSync(base, base, snapshot(sam), "Sam's MacBook", at);
  assert.deepEqual(removed.steps, [{ kind: "remove", id: alex.id }]);
  assert.match(removed.notices[0]!, /“Alex” was deleted on Sam's MacBook, so it was deleted here too/);
  // Deleted there, changed here: kept. Deleted here, changed there: added back.
  const changedAlex = { ...alex, profile: { ...alex.profile, phone: "2065550142" } };
  const kept = planSync(base, snapshot(sam, changedAlex), snapshot(sam), "Sam's MacBook", at);
  assert.deepEqual(kept.steps, []);
  assert.match(kept.notices[0]!, /changed on this computer since, so it was kept/);
  const back = planSync(base, snapshot(sam), snapshot(sam, changedAlex), "Sam's MacBook", at);
  assert.deepEqual(back.steps, [{ kind: "add", profile: changedAlex }]);
  assert.match(back.notices[0]!, /deleted on this computer, but changed on Sam's MacBook since, so it was kept/);
  // Renamed on both: this computer's name kept, said.
  const renamed = planSync(base, snapshot({ ...sam, name: "Zee" }, alex), snapshot({ ...sam, name: "Lindy" }, alex), "Sam's MacBook", at);
  assert.deepEqual(renamed.steps, []);
  assert.match(renamed.notices[0]!, /renamed here and on Sam's MacBook \(“Lindy”\) before they synced: this computer's name is kept/);
});

test("a profile's details changed on both computers: both kept, the other's as a copy named for its computer, and once made never made again", () => {
  const sam = profile();
  const base = snapshot(sam);
  const here = { ...sam, profile: { ...values, phone: "2065550111" } };
  const there = { ...sam, profile: { ...values, city: "Tacoma" }, ledger: ledgerOf({ "x-signup": record("2026-10-01T00:00:00.000Z"), "z-signup": record("2026-10-09T00:00:00.000Z") }) };
  const plan = planSync(base, snapshot(here), snapshot(there), "Sam's MacBook", "2026-10-17T12:00:00.000Z");
  const made = copyId(sam.id, there);
  assert.deepEqual(plan.steps, [{ kind: "copy", of: sam.id, profile: { ...there, id: made, name: "Zelinda (Sam's MacBook)" } }]);
  assert.deepEqual(plan.conflicts, [{ kept: sam.id, copy: made, by: "Sam's MacBook", at: "2026-10-17T12:00:00.000Z" }]);
  assert.match(plan.notices[0]!, /“Zelinda” was changed on this computer and on Sam's MacBook before they synced\. Both are kept: “Zelinda” has this computer's changes and “Zelinda \(Sam's MacBook\)” the other's/);
  // A sync tried again (its upload failed) finds the copy made, and makes no other.
  const again = planSync(base, { profiles: [here, { ...there, id: made, name: "Zelinda (Sam's MacBook)" }], conflicts: [] }, snapshot(there), "Sam's MacBook", "2026-10-17T12:01:00.000Z");
  assert.deepEqual(again.steps, []);
  assert.deepEqual(again.conflicts.map((c) => c.copy), [made]);
  // A conflict chosen on one computer (gone from its list) is gone from the other's too.
  const conflict = plan.conflicts[0]!;
  const withConflict = { profiles: [here, { ...there, id: made }], conflicts: [conflict] };
  assert.deepEqual(planSync(withConflict, withConflict, { ...withConflict, conflicts: [] }, "x", "t").conflicts, []);
});

test("a copy's name fits a profile's 40 characters and is numbered where taken", () => {
  assert.equal(copyName("Sam", "Sam's MacBook Pro", []), "Sam (Sam's MacBook Pro)");
  const long = copyName("Bartholomew Montgomery-Featherstonehaugh", "Bartholomew's Windows Desktop PC", []);
  assert.ok(long.length <= 40, long);
  assert.equal(copyName("Sam", "Mac", ["Sam (Mac)"]), "Sam (Mac) 2");
});
