// The move file: an account's profiles exported on one computer, locked with a passphrase, and
// imported on another with its own encryption key. A round trip keeps every value, saved site
// password, Site questions answer and site outcome, and leaves Gmail behind; a wrong passphrase, a
// changed byte or a newer file's version changes nothing; the plan's limit and a profile of the
// same name are each the user's choice, never a silent overwrite. Each computer is its own temp
// userData, with a stand-in for safeStorage of its own.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import type { MoveImportChoice, Profile, ProfileLimit, SiteRecord } from "../src/shared/types";
import { passphraseProblem, passphraseStrength } from "../src/shared/passphrase";
import { gmailStatus, saveGmailClient } from "../src/main/gmail/gmail";
import { SiteLedger } from "../src/main/ledger";
import { MoveFileError, openMoveFile, planImport, previewImport, readMoveHeader, sealMoveFile, type MovePayload } from "../src/main/moveFile";
import { loadProfile } from "../src/main/profile";
import { addProfile, importProfiles, openProfiles, profileDir, profileId, profilesContent, profilesHere, profilesView, profileVault, switchProfile, type Vault } from "../src/main/profiles";
import { testProfile } from "./profile";

const ACCOUNT = "account-sam";
const PASSPHRASE = "violet tractor seldom harbor";
/** scrypt's cheapest the file allows, so the tests take a moment, not seconds. */
const CHEAP = { N: 2 ** 15, r: 8, p: 1 };

/** A computer's own encryption: what one encrypts, another can't read. */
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

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function newRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), "pq-move-test-"));
  roots.push(root);
  return root;
}

const RECORD: SiteRecord = { state: "submitted", done: true, reason: "Sign-up sent.", at: "2026-10-01T00:00:00.000Z", account: "created", password: "main" };

/** The profile in use's values saved as a run leaves them: a site password and a Site questions answer too. */
function saveValues(values: Partial<Profile>): void {
  const profile: Profile = {
    ...testProfile,
    sitePasswords: { "six-flags-signup": "Saved-Site-Pass-1" },
    siteQuestions: [{ site: "six-flags-signup", siteName: "Six Flags", question: "Home park", control: "text", options: [], answer: "Cedar Point" }],
    savedAnswers: [{ question: "Favourite colour", answer: "Teal" }],
    ...values,
  } as Profile;
  writeFileSync(path.join(profileDir(), "profile.bin"), profileVault().encrypt(JSON.stringify(profile)));
}

/** The old computer: Sam's profile with a site account and Gmail, and Alex's. */
async function oldComputer(): Promise<{ payload: MovePayload; samLedger: string }> {
  openProfiles(newRoot(), vaultOf("old"), ACCOUNT);
  const sam = profileId();
  saveValues({ firstName: "Sam", email: "sam@example.com" });
  new SiteLedger(false, profileDir).record("sam@example.com", "six-flags-signup", RECORD);
  await saveGmailClient("123-abc.apps.googleusercontent.com", "GOCSPX-old-computer-secret");
  writeFileSync(path.join(profileDir(), "site-ledger-test.bin"), profileVault().encrypt(JSON.stringify({ salt: "t", profiles: {} })));
  const samLedger = profileVault().decrypt(readFileSync(path.join(profileDir(), "site-ledger.bin")));
  addProfile("Alex", false);
  saveValues({ firstName: "Alex", email: "alex@example.com", sitePasswords: {} });
  switchProfile(sam);
  // The names in the list are the profiles' own, not their first names.
  return { payload: { exportedAt: "2026-10-14T00:00:00.000Z", appVersion: "1.0.0", profiles: profilesContent() }, samLedger };
}

/** A new computer, signed in to the same account: its one empty profile. */
function newComputer(): string {
  const root = newRoot();
  openProfiles(root, vaultOf("new"), ACCOUNT);
  return root;
}

/** Pro's limit, a tester's too: 2 people. */
const PRO: ProfileLimit = { max: 2, trial: false, run: false };
/** OneProfile Run's and the owner's: any number. */
const ANY: ProfileLimit = { max: null, trial: false, run: false };

function importAll(payload: MovePayload, choices: MoveImportChoice[], limit: ProfileLimit = ANY): void {
  const plan = planImport(payload, profilesHere(), choices, limit);
  importProfiles(plan.add.map(({ name, from }) => ({ name, content: from })), plan.replace.map(({ id, from }) => ({ id, content: from })), plan.remove);
}

test("an export opened with its passphrase on a new computer brings every profile's values, site passwords, answers and outcomes, and no Gmail", async () => {
  const { payload, samLedger } = await oldComputer();
  const bytes = await sealMoveFile(payload, PASSPHRASE, CHEAP);
  // Locked: nothing of the profiles reads in it.
  for (const secret of ["Sam", "sam@example.com", "123456789", "Saved-Site-Pass-1", "Cedar Point", "GOCSPX-old-computer-secret", "six-flags-signup"]) {
    assert.ok(!bytes.toString("latin1").includes(secret), `the file shows ${secret}`);
  }
  const root = newComputer();
  const opened = await openMoveFile(bytes, PASSPHRASE);
  const preview = previewImport("profiles.oneprofile", opened, profilesHere(), PRO);
  assert.deepEqual(preview.profiles.map((p) => [p.name, p.details, p.accounts, p.passwords, p.answers, p.sameAs]), [["Profile 1", true, 1, 1, 2, null], ["Alex", true, 0, 0, 2, null]]);
  assert.deepEqual(preview.empty, ["Profile 1"], "the new computer's empty profile makes way");
  assert.equal(preview.kept, 0);
  importAll(opened, ["add", "add"], PRO);
  const view = profilesView();
  assert.deepEqual(view.profiles.map((p) => p.name), ["Profile 1", "Alex"], "the file's profiles, the empty one gone");
  assert.equal(view.active, view.profiles[0]!.id, "the first imported is the one in use");
  const sam = (await loadProfile())!;
  assert.equal(sam.firstName, "Sam");
  assert.equal(sam.ssn, "123456789");
  assert.deepEqual(sam.sitePasswords, { "six-flags-signup": "Saved-Site-Pass-1" });
  assert.equal(sam.siteQuestions[0]!.answer, "Cedar Point");
  assert.deepEqual(sam.savedAnswers, [{ question: "Favourite colour", answer: "Teal" }]);
  // Encrypted with the new computer's key, as every profile there is.
  assert.ok(readFileSync(path.join(profileDir(), "profile.bin"), "utf8").startsWith("enc-new:"));
  // The ledger too, as it was saved, and no plaintext copy of it.
  assert.ok(readFileSync(path.join(profileDir(), "site-ledger.bin"), "utf8").startsWith("enc-new:"));
  assert.equal(profileVault().decrypt(readFileSync(path.join(profileDir(), "site-ledger.bin"))), samLedger);
  assert.ok(!existsSync(path.join(profileDir(), "site-ledger.json")));
  assert.deepEqual(new SiteLedger(false, profileDir).records("sam@example.com")["six-flags-signup"], RECORD);
  // Gmail, test outcomes and YOLO history stay on the old computer.
  assert.equal((await gmailStatus()).clientId, "");
  for (const left of ["gmail.bin", "site-ledger-test.bin", "yolo-runs"]) assert.ok(!existsSync(path.join(profileDir(), left)), left);
  switchProfile(view.profiles[1]!.id);
  assert.equal((await loadProfile())!.firstName, "Alex");
  assert.ok(!readFileSync(path.join(root, "profiles.bin")).toString().includes("Alex"), "the list stays encrypted");
});

test("a wrong passphrase, or any byte of the file changed, opens nothing and changes nothing", async () => {
  const { payload } = await oldComputer();
  const bytes = await sealMoveFile(payload, PASSPHRASE, CHEAP);
  newComputer();
  const before = profilesView();
  await assert.rejects(openMoveFile(bytes, "violet tractor seldom harbour"), (err: MoveFileError) => err.code === "wrong-passphrase" && /passphrase doesn't open this file.*Nothing was imported/.test(err.message));
  const { head } = readMoveHeader(bytes);
  // A byte of the sealed profiles, of the tag, and of the header (its IV: still a fair header).
  for (const at of [head.length + 10, bytes.length - 1]) {
    const changed = Buffer.from(bytes);
    changed[at] = changed[at]! ^ 0x01;
    await assert.rejects(openMoveFile(changed, PASSPHRASE), (err: MoveFileError) => err.code === "wrong-passphrase", `byte ${at}`);
  }
  const header = JSON.parse(head.toString()) as { iv: string };
  const iv = Buffer.from(header.iv, "base64");
  iv[0] = iv[0]! ^ 0x01;
  const otherHead = Buffer.from(head.toString().replace(header.iv, iv.toString("base64")));
  await assert.rejects(openMoveFile(Buffer.concat([otherHead, bytes.subarray(head.length)]), PASSPHRASE), (err: MoveFileError) => err.code === "wrong-passphrase");
  await assert.rejects(openMoveFile(bytes.subarray(0, bytes.length - 20), PASSPHRASE), (err: MoveFileError) => err.code === "wrong-passphrase" || err.code === "damaged");
  assert.deepEqual(profilesView(), before);
});

test("a newer file's version, a file that isn't one, and a header asking for a weak or huge key are refused before any passphrase", async () => {
  const bytes = await sealMoveFile({ exportedAt: "", appVersion: "", profiles: [{ name: "Sam", profile: null, ledger: null }] }, PASSPHRASE, CHEAP);
  const { head, body } = readMoveHeader(bytes);
  const header = JSON.parse(head.toString()) as Record<string, unknown> & { kdf: Record<string, unknown> };
  const withHeader = (h: unknown) => Buffer.concat([Buffer.from(`${JSON.stringify(h)}\n`), body]);
  assert.throws(() => readMoveHeader(withHeader({ ...header, version: 2 })), (err: MoveFileError) => err.code === "newer-version" && /newer version of OneProfile/.test(err.message));
  assert.throws(() => readMoveHeader(withHeader({ ...header, version: 0 })), (err: MoveFileError) => err.code === "damaged");
  assert.throws(() => readMoveHeader(withHeader({ ...header, format: "something-else" })), (err: MoveFileError) => err.code === "not-a-move-file");
  assert.throws(() => readMoveHeader(Buffer.from("PK\u0003\u0004 a zip, not a move file")), (err: MoveFileError) => err.code === "not-a-move-file");
  assert.throws(() => readMoveHeader(withHeader({ ...header, kdf: { ...header.kdf, N: 2 ** 10 } })), (err: MoveFileError) => err.code === "damaged");
  assert.throws(() => readMoveHeader(withHeader({ ...header, kdf: { ...header.kdf, N: 2 ** 24 } })), (err: MoveFileError) => err.code === "damaged");
  // The version is the cipher's additional data too: one changed and changed back is still checked whole.
  assert.equal((await openMoveFile(withHeader(header), PASSPHRASE)).profiles[0]!.name, "Sam");
});

test("the plan's limit is said and kept: an import that would pass it changes nothing, and leaving one out fits", async () => {
  const { payload } = await oldComputer();
  newComputer();
  saveValues({ firstName: "Pat", email: "pat@example.com" });
  const here = profilesHere();
  assert.equal(previewImport("f", payload, here, PRO).kept, 1, "a profile filled in here stays, and counts");
  assert.throws(() => planImport(payload, here, ["add", "add"], PRO), /^Error: Your plan covers 2 people\. Remove one, or switch to OneProfile Run for any number\. This computer has 1 saved profile, so only 1 more can be added: leave some out, or replace a profile of the same name\.$/);
  assert.throws(() => planImport(payload, here, ["skip", "skip"], PRO), /Choose at least one profile/);
  assert.throws(() => planImport(payload, here, ["add"], PRO), /Bad import request/);
  assert.equal(profilesView().profiles.length, 1);
  importAll(payload, ["skip", "add"], PRO);
  assert.deepEqual(profilesView().profiles.map((p) => p.name), ["Profile 1", "Alex"]);
  // At the limit, nothing more is added; any number on a plan without one.
  assert.throws(() => planImport(payload, profilesHere(), ["skip", "add"], PRO), /no more can be added/);
  assert.throws(() => planImport(payload, profilesHere(), ["skip", "add"], { max: 1, trial: true, run: false }), /^Error: The free trial covers 1 person\. This computer has 2 saved profiles, so no more can be added/);
  importAll(payload, ["skip", "add"], ANY);
  assert.deepEqual(profilesView().profiles.map((p) => p.name), ["Profile 1", "Alex", "Alex 2"]);
});

test("only profiles with details count toward the plan's people: a blank one here or in the file doesn't", async () => {
  const { payload } = await oldComputer();
  newComputer();
  saveValues({ firstName: "Pat", email: "pat@example.com" });
  addProfile("Blank here", false);
  const here = profilesHere();
  assert.deepEqual(here.map((p) => [p.name, p.saved]), [["Profile 1", true], ["Blank here", false]]);
  const file = { ...payload, profiles: [payload.profiles[1]!, { ...payload.profiles[0]!, name: "Blank there", profile: null }] };
  const preview = previewImport("f", file, here, PRO);
  assert.equal(preview.kept, 1, "the blank one here doesn't count");
  // Pat and Alex are Pro's 2 people; the blank ones beside them count for none.
  importAll(file, ["add", "add"], PRO);
  assert.deepEqual(profilesView().profiles.map((p) => p.name), ["Profile 1", "Blank here", "Alex", "Blank there"]);
  assert.deepEqual(profilesView().saved.length, 2);
  assert.throws(() => planImport(payload, profilesHere(), ["add", "skip"], PRO), /This computer has 2 saved profiles, so no more can be added/);
});

test("a profile of the same name is kept beside this computer's, or replaces its values and outcomes but not its Gmail, as chosen", async () => {
  const { payload } = await oldComputer();
  newComputer();
  saveValues({ firstName: "Here", email: "here@example.com" });
  await saveGmailClient("456-def.apps.googleusercontent.com", "GOCSPX-new-computer-secret");
  addProfile("alex", false);
  saveValues({ firstName: "Local Alex", email: "local@example.com" });
  const preview = previewImport("f", payload, profilesHere(), ANY);
  assert.deepEqual(preview.profiles.map((p) => p.sameAs), ["Profile 1", "alex"], "same name, any case");
  assert.throws(() => planImport({ ...payload, profiles: [{ ...payload.profiles[1]!, name: "Nobody" }, payload.profiles[1]!] }, profilesHere(), ["replace", "skip"], ANY), /No profile here is named "Nobody"/);
  // Keep both: added under a free name, nothing here changed.
  importAll(payload, ["skip", "add"], ANY);
  assert.deepEqual(profilesView().profiles.map((p) => p.name), ["Profile 1", "alex", "Alex 2"]);
  assert.equal((await loadProfile())!.firstName, "Local Alex", "the profile in use is as it was");
  // Replace: Profile 1's values and outcomes are the file's; its Gmail connection here stays.
  const first = profilesView().profiles[0]!.id;
  importAll(payload, ["replace", "skip"], ANY);
  assert.deepEqual(profilesView().profiles.map((p) => p.name), ["Profile 1", "alex", "Alex 2"], "replaced in place, no new profile");
  switchProfile(first);
  assert.equal((await loadProfile())!.firstName, "Sam");
  assert.equal((await gmailStatus()).clientId, "456-def.apps.googleusercontent.com");
  assert.deepEqual(new SiteLedger(false, profileDir).records("sam@example.com")["six-flags-signup"], RECORD);
});

test("the passphrase needs 12 characters, typed twice the same, and its hint says how hard it is to guess", () => {
  assert.match(passphraseProblem("", "")!, /Choose a passphrase/);
  assert.match(passphraseProblem("short one", "short one")!, /at least 12 characters/);
  assert.match(passphraseProblem("violet tractor seldom", "violet tractor seldon")!, /don't match/);
  assert.equal(passphraseProblem(PASSPHRASE, PASSPHRASE), null);
  assert.equal(passphraseStrength("aaaaaaaaaaaa").level, "weak");
  assert.equal(passphraseStrength("MyPassword2026!").level, "weak");
  assert.equal(passphraseStrength("Summer2026!!").level, "fair");
  assert.equal(passphraseStrength(PASSPHRASE).level, "strong");
});
