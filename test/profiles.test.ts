// Several profiles: the first start's migration of an older version's one profile (cut short and
// repeated too), switching, what each profile keeps to itself (its ledger, Site questions and
// Gmail), --profile, and the copies --isolated makes. Every test works in its own temp userData,
// with a stand-in for safeStorage.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { needsYou, type ProfileInput } from "../src/shared/types";
import { copyGmailClient, gmailConnection, gmailStatus, saveGmailClient } from "../src/main/gmail/gmail";
import { isDone, isSkipped, SiteLedger } from "../src/main/ledger";
import { loadProfile, recordSiteQuestions, rememberAnswer, saveProfile } from "../src/main/profile";
import { accountProfileStores, addProfile, BACKUP, forgetAccountProfiles, cleanName, copyProfiles, deleteProfile, openProfiles, profileDir, profileId, profilesAccount, profilesView, profileStore, renameProfile, SIGNED_OUT, switchProfile, useAccount, withProfile, type Vault } from "../src/main/profiles";
import { testProfile } from "./profile";

/** The OneProfile account whose profiles these are (its Cognito user id). */
const ACCOUNT = "account-sam";

/** Reversible, and not plaintext: a file read without it isn't the JSON written. */
const vault: Vault = {
  encrypt: (text) => Buffer.from(`enc:${Buffer.from(text).toString("base64")}`),
  decrypt: (data) => {
    const s = data.toString();
    if (!s.startsWith("enc:")) throw new Error("not encrypted with this vault");
    return Buffer.from(s.slice(4), "base64").toString();
  },
};

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function newRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), "pq-profiles-test-"));
  roots.push(root);
  return root;
}

const input = (over: Partial<ProfileInput> = {}): ProfileInput => {
  const { siteQuestions: _q, siteQuestionsListed: _l, ...rest } = testProfile;
  return { ...rest, siteAnswers: [], ...over };
};

/** An older version's userData: its one profile and what was kept for it at the top. */
function oldUserData(root: string): Record<string, string> {
  const files: Record<string, string> = {
    "profile.bin": vault.encrypt(JSON.stringify({ ...testProfile, siteQuestions: [{ site: "six-flags-signup", siteName: "Six Flags", question: "Home park", control: "text", options: [], answer: "Cedar Point" }] })).toString(),
    "gmail.bin": vault.encrypt(JSON.stringify({ clientId: "1-x.apps.googleusercontent.com", clientSecret: "s", refreshToken: "r", account: "a@example.com" })).toString(),
    "site-ledger.json": JSON.stringify({ salt: "aa", profiles: { k: { "x-signup": { state: "submitted", done: true, reason: "Sign-up sent.", at: "2026-10-01T00:00:00.000Z", account: "created" } } } }),
    "site-ledger-test.json": JSON.stringify({ salt: "bb", profiles: {} }),
    "yolo-runs/2026-10-01T00-00-00-000Z-signup.json": JSON.stringify({ kind: "signup", test: false, startedAt: "2026-10-01T00:00:00.000Z", stopping: false, sites: [] }),
    "theme.json": JSON.stringify({ theme: "dark" }),
  };
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), content);
  }
  return files;
}

/** Every file under `dir`, by path, with its content. */
function tree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (at: string) => {
    for (const name of readdirSync(at)) {
      const full = path.join(at, name);
      if (statSync(full).isDirectory()) walk(full);
      else out[path.relative(dir, full)] = readFileSync(full, "utf8");
    }
  };
  walk(dir);
  return out;
}

function assertMigrated(root: string, files: Record<string, string>): void {
  const view = profilesView();
  assert.equal(view.profiles.length, 1);
  assert.equal(view.profiles[0]!.name, testProfile.firstName);
  assert.equal(view.active, view.profiles[0]!.id);
  const moved = Object.keys(files).filter((f) => f !== "theme.json");
  for (const name of moved) {
    // Every value kept, in the profile and in the backup; none left at the top.
    assert.equal(readFileSync(path.join(profileDir(), name), "utf8"), files[name], name);
    assert.equal(readFileSync(path.join(root, BACKUP, name), "utf8"), files[name], name);
    assert.ok(!existsSync(path.join(root, name)), name);
  }
  // What isn't a person's stays where it was.
  assert.equal(readFileSync(path.join(root, "theme.json"), "utf8"), files["theme.json"]);
  assert.deepEqual(readdirSync(root).filter((f) => f.includes("partial") || f.endsWith(".lock") || f.endsWith(".tmp")), []);
  assert.ok(!existsSync(path.join(root, "profiles", ".migrating")));
}

test("a new install starts with one empty profile, Profile 1", () => {
  const root = newRoot();
  openProfiles(root, vault, ACCOUNT);
  assert.deepEqual(profilesView().profiles.map((p) => p.name), ["Profile 1"]);
  assert.deepEqual(readdirSync(profileDir()), []);
  // profiles.bin is encrypted: no name in it as plaintext.
  assert.ok(!readFileSync(path.join(root, "profiles.bin"), "utf8").includes("Profile 1"));
});

test("an older version's profile becomes the first profile, named from its first name, with a backup", () => {
  const root = newRoot();
  const files = oldUserData(root);
  openProfiles(root, vault, ACCOUNT);
  assertMigrated(root, files);
});

test("a migrated profile without a first name, or that can't be read, is Profile 1", () => {
  const root = newRoot();
  writeFileSync(path.join(root, "gmail.bin"), vault.encrypt("{}"));
  writeFileSync(path.join(root, "profile.bin"), "not encrypted");
  openProfiles(root, vault, ACCOUNT);
  assert.deepEqual(profilesView().profiles.map((p) => p.name), ["Profile 1"]);
  assert.equal(readFileSync(path.join(profileDir(), "profile.bin"), "utf8"), "not encrypted");
});

test("migrating again does nothing: the same profile, the same files", () => {
  const root = newRoot();
  const files = oldUserData(root);
  openProfiles(root, vault, ACCOUNT);
  const id = profileId();
  const before = tree(root);
  openProfiles(root, vault, ACCOUNT);
  openProfiles(root, vault, ACCOUNT);
  assert.equal(profileId(), id);
  assert.deepEqual(tree(root), before);
  assertMigrated(root, files);
});

test("a migration cut short while saving the profiles is finished by the next start, every value kept", () => {
  const root = newRoot();
  const files = oldUserData(root);
  const failing: Vault = { ...vault, encrypt: () => { throw new Error("cut short"); } };
  assert.throws(() => openProfiles(root, failing, ACCOUNT), /cut short/);
  // Moved into the backup and copied, but never saved in profiles.bin.
  assert.ok(existsSync(path.join(root, BACKUP, "profile.bin")));
  assert.ok(!existsSync(path.join(root, "profiles.bin")));
  openProfiles(root, vault, ACCOUNT);
  assertMigrated(root, files);
});

test("a migration cut short part way through the backup, or its copy, is finished by the next start", () => {
  // Some files moved into the backup, the rest still at the top.
  let root = newRoot();
  let files = oldUserData(root);
  mkdirSync(path.join(root, `${BACKUP}.partial`));
  for (const f of ["profile.bin", "site-ledger.json"]) {
    writeFileSync(path.join(root, `${BACKUP}.partial`, f), readFileSync(path.join(root, f)));
    rmSync(path.join(root, f));
  }
  openProfiles(root, vault, ACCOUNT);
  assertMigrated(root, files);

  // The backup made, the profile's copy half made.
  root = newRoot();
  files = oldUserData(root);
  mkdirSync(path.join(root, BACKUP));
  for (const f of ["profile.bin", "gmail.bin", "site-ledger.json", "site-ledger-test.json", "yolo-runs"]) renameSync(path.join(root, f), path.join(root, BACKUP, f));
  mkdirSync(path.join(root, "profiles.partial", "abc"), { recursive: true });
  writeFileSync(path.join(root, "profiles.partial", "abc", "profile.bin"), "half");
  openProfiles(root, vault, ACCOUNT);
  assertMigrated(root, files);
  assert.deepEqual(readdirSync(path.join(root, "profiles")), [profileId()]);
});

test("a migration's copy that was moved in place but not saved is made again; anything else there is left alone", () => {
  const root = newRoot();
  const files = oldUserData(root);
  const failing: Vault = { ...vault, encrypt: () => { throw new Error("cut short"); } };
  assert.throws(() => openProfiles(root, failing, ACCOUNT));
  assert.ok(existsSync(path.join(root, "profiles", ".migrating")));
  openProfiles(root, vault, ACCOUNT);
  assertMigrated(root, files);
  assert.equal(readdirSync(path.join(root, "profiles")).length, 1);

  // profiles/ that no migration made, without profiles.bin: not removed.
  const other = newRoot();
  oldUserData(other);
  mkdirSync(path.join(other, "profiles", "mine"), { recursive: true });
  writeFileSync(path.join(other, "profiles", "mine", "profile.bin"), "keep");
  assert.throws(() => openProfiles(other, vault, ACCOUNT), /without profiles\.bin/);
  assert.equal(readFileSync(path.join(other, "profiles", "mine", "profile.bin"), "utf8"), "keep");
  assert.ok(existsSync(path.join(other, BACKUP, "profile.bin")));
});

test("switching profiles is remembered across restarts; adding one switches to it", () => {
  const root = newRoot();
  oldUserData(root);
  openProfiles(root, vault, ACCOUNT);
  const first = profileId();
  addProfile("Second", false);
  const second = profileId();
  assert.notEqual(second, first);
  assert.notEqual(profileDir(), path.join(root, "profiles", first));
  openProfiles(root, vault, ACCOUNT);
  assert.equal(profileId(), second);
  switchProfile(first);
  openProfiles(root, vault, ACCOUNT);
  assert.equal(profileId(), first);
  assert.deepEqual(profilesView().profiles.map((p) => p.name), [testProfile.firstName, "Second"]);
});

test("names are tidied and unique in any case; the last profile is never deleted", () => {
  const root = newRoot();
  openProfiles(root, vault, ACCOUNT);
  assert.equal(cleanName("  Sam   Sample ", []), "Sam Sample");
  assert.throws(() => cleanName(" ", []), /name/);
  assert.throws(() => cleanName("x".repeat(41), []), /40/);
  assert.throws(() => addProfile("profile 1", false), /already has that name/);
  assert.throws(() => deleteProfile(profileId()), /only profile/);
  const first = profileId();
  addProfile("Alex", false);
  assert.throws(() => renameProfile(profileId(), "PROFILE 1"), /already has that name/);
  renameProfile(first, "Sam");
  // Deleting the one in use switches to another, and removes its folder.
  const alex = profileDir();
  deleteProfile(profileId());
  assert.equal(profileId(), first);
  assert.ok(!existsSync(alex));
  assert.deepEqual(profilesView().profiles.map((p) => p.name), ["Sam"]);
});

test("--profile picks a profile by name in any case, without changing the active one", () => {
  const root = newRoot();
  oldUserData(root);
  openProfiles(root, vault, ACCOUNT);
  const first = profileId();
  addProfile("Work Self", false);
  const work = profileId();
  switchProfile(first);
  openProfiles(root, vault, ACCOUNT, "  work   SELF ");
  assert.equal(profileId(), work);
  assert.equal(profilesView().active, work);
  openProfiles(root, vault, ACCOUNT);
  assert.equal(profileId(), first);
  // The name given is never repeated: it may be a profile value.
  assert.throws(() => openProfiles(root, vault, ACCOUNT, "Nobody Here"), (err: Error) => /--profile names none of the 2/.test(err.message) && !err.message.includes("Nobody"));
});

test("each profile has its own site ledger", () => {
  const root = newRoot();
  openProfiles(root, vault, ACCOUNT);
  const ledger = new SiteLedger(false, profileDir);
  const record = { state: "submitted" as const, done: true, reason: "Sign-up sent.", at: "2026-10-01T00:00:00.000Z", account: "created" as const };
  ledger.record(testProfile.email, "x-signup", record);
  const first = profileId();
  addProfile("Same Email", false);
  // The same email, another profile: none of the first one's outcomes or accounts.
  assert.deepEqual(ledger.records(testProfile.email), {});
  ledger.record(testProfile.email, "y-signup", { ...record, account: undefined });
  switchProfile(first);
  assert.deepEqual(Object.keys(ledger.records(testProfile.email)), ["x-signup"]);
  assert.equal(ledger.records(testProfile.email)["x-signup"]!.account, "created");
});

test("the profile editor's save keeps the passwords saved for single sites, which it never sends", async () => {
  const root = newRoot();
  openProfiles(root, vault, ACCOUNT);
  await saveProfile(input({ firstName: "Ann" }));
  const file = path.join(profileDir(), "profile.bin");
  const saved = (await loadProfile())!;
  writeFileSync(file, vault.encrypt(JSON.stringify({ ...saved, sitePasswords: { "hard-rock-signup": "HorseBattery7%x" } })));
  await saveProfile(input({ firstName: "Bea" }));
  const again = (await loadProfile())!;
  assert.equal(again.firstName, "Bea");
  assert.deepEqual(again.sitePasswords, { "hard-rock-signup": "HorseBattery7%x" });
  // The editor can't set them: what it sends is ignored.
  await saveProfile({ ...input({ firstName: "Cy" }), sitePasswords: { "hard-rock-signup": "Other1!xx" } } as ProfileInput);
  assert.deepEqual((await loadProfile())!.sitePasswords, { "hard-rock-signup": "HorseBattery7%x" });
});

test("a site left out for one profile stays left out across runs until taken back, and is neither done nor needing it", () => {
  const root = newRoot();
  openProfiles(root, vault, ACCOUNT);
  const ledger = new SiteLedger(false, profileDir);
  const parked = { state: "parked" as const, done: false, reason: "It needs the code the site emailed you.", at: "2026-10-01T00:00:00.000Z", need: "code" as const };
  ledger.record(testProfile.email, "x-signup", parked);
  ledger.skip(testProfile.email, "x-signup", "The captain dropped it for this profile");
  const skipped = ledger.records(testProfile.email)["x-signup"]!;
  assert.equal(skipped.skipped, "The captain dropped it for this profile");
  // Its last outcome is kept as it was, and it is neither done nor under Needs you.
  assert.equal(skipped.reason, parked.reason);
  assert.equal(isSkipped(skipped), true);
  assert.equal(isDone(skipped), false);
  assert.equal(needsYou(skipped), undefined);
  // A later run's outcome keeps it left out.
  ledger.record(testProfile.email, "x-signup", { ...parked, at: "2026-10-02T00:00:00.000Z" });
  assert.equal(ledger.records(testProfile.email)["x-signup"]!.skipped, "The captain dropped it for this profile");
  // Never-run sites can be left out too; another profile's same site is not.
  ledger.skip(testProfile.email, "y-signup", "Not for this profile");
  assert.equal(isSkipped(ledger.records(testProfile.email)["y-signup"]), true);
  addProfile("Other", false);
  assert.equal(isSkipped(ledger.records(testProfile.email)["x-signup"]), false);
  switchProfile(profilesView().profiles[0]!.id);
  // Taken back: runs take it again, and Needs you has it again.
  ledger.skip(testProfile.email, "x-signup", null);
  const back = ledger.records(testProfile.email)["x-signup"]!;
  assert.equal(isSkipped(back), false);
  assert.equal(needsYou(back), "code");
});

test("each profile has its own values and Site questions; a copy takes the values, not the ledger", async () => {
  const root = newRoot();
  openProfiles(root, vault, ACCOUNT);
  await saveProfile(input({ firstName: "Ann" }));
  await recordSiteQuestions("six-flags-signup", "Six Flags", [{ question: "Select Home Park", control: "choice", options: ["Cedar Point"] }]);
  new SiteLedger(true, profileDir).record(testProfile.email, "x-signup", { state: "ready-to-submit", done: true, reason: "", at: "2026-10-01T00:00:00.000Z" });
  const ann = profileId();

  addProfile("Blank", false);
  assert.equal(await loadProfile(), null);
  await saveProfile(input({ firstName: "Bea" }));
  assert.equal((await loadProfile())!.siteQuestions.some((q) => q.site === "six-flags-signup"), false);

  switchProfile(ann);
  addProfile("Ann copy", true);
  const copy = (await loadProfile())!;
  assert.equal(copy.firstName, "Ann");
  assert.equal(copy.ssn, testProfile.ssn);
  assert.ok(copy.siteQuestions.some((q) => q.site === "six-flags-signup" && q.question === "Select Home Park"));
  assert.deepEqual(new SiteLedger(true, profileDir).records(testProfile.email), {});
  assert.deepEqual(readdirSync(profileDir()), ["profile.bin"]);

  switchProfile(ann);
  assert.equal((await loadProfile())!.firstName, "Ann");
});

test("each profile connects its own Gmail; one added later gets the client, not the connection", async () => {
  const root = newRoot();
  openProfiles(root, vault, ACCOUNT);
  await saveGmailClient("123-abc.apps.googleusercontent.com", "GOCSPX-sample-secret-for-tests");
  // Connected, as a finished sign-in leaves it.
  writeFileSync(path.join(profileDir(), "gmail.bin"), vault.encrypt(JSON.stringify({ clientId: "123-abc.apps.googleusercontent.com", clientSecret: "secret", refreshToken: "token", account: "ann@example.com" })));
  const ann = profileId();
  assert.equal((await gmailConnection()).connected, true);

  addProfile("Bea", false, copyGmailClient);
  const bea = await gmailConnection();
  assert.deepEqual(bea, { clientId: "123-abc.apps.googleusercontent.com", connected: false, account: null, ended: false, address: "", mismatch: false });
  assert.ok(!vault.decrypt(readFileSync(path.join(profileDir(), "gmail.bin"))).includes("token"));

  // One made without it takes the same client once asked: one Google app serves every profile.
  addProfile("Cy", false);
  assert.equal(existsSync(path.join(profileDir(), "gmail.bin")), false);
  assert.equal((await gmailConnection()).clientId, "123-abc.apps.googleusercontent.com");
  assert.ok(!vault.decrypt(readFileSync(path.join(profileDir(), "gmail.bin"))).includes("token"));

  switchProfile(ann);
  assert.deepEqual(await gmailConnection(), { clientId: "123-abc.apps.googleusercontent.com", connected: true, account: "ann@example.com", ended: false, address: "", mismatch: false });
  assert.deepEqual((await gmailStatus()).profiles.map((p) => [p.name, p.inUse, p.connected]), [[profilesView().profiles[0]!.name, true, true], ["Bea", false, false], ["Cy", false, false]]);
});

test("--isolated copies the profiles and their list, never their Gmail, ledgers or histories", () => {
  const root = newRoot();
  oldUserData(root);
  // An older version's userData: its profile copied as it is, to be migrated there.
  const old = newRoot();
  copyProfiles(root, old);
  assert.deepEqual(readdirSync(old), ["profile.bin"]);

  openProfiles(root, vault, ACCOUNT);
  addProfile("Second", true);
  const to = newRoot();
  copyProfiles(root, to);
  const copied = tree(to);
  assert.deepEqual(Object.keys(copied).sort(), ["profiles.bin", ...profilesView().profiles.map((p) => path.join("profiles", p.id, "profile.bin"))].sort());
  openProfiles(to, vault, ACCOUNT, testProfile.firstName);
  assert.equal(profilesView().profiles.length, 2);
  assert.ok(existsSync(path.join(profileDir(), "profile.bin")));
});

test("runs going on at once (a YOLO run of several sites) each save their site's questions and answers, none lost", async () => {
  const root = newRoot();
  openProfiles(root, vault, ACCOUNT);
  await saveProfile(input({ firstName: "Ann" }));
  const sites = ["a-signup", "b-signup", "c-signup", "d-signup"];
  await Promise.all([
    ...sites.map((site) => recordSiteQuestions(site, site, [{ question: "Select Home Park", control: "choice", options: ["Cedar Point"] }])),
    rememberAnswer("Favorite color", "Teal"),
  ]);
  const saved = (await loadProfile())!;
  assert.deepEqual(saved.siteQuestions.map((q) => q.site).filter((site) => sites.includes(site)).sort(), sites);
  assert.deepEqual(saved.savedAnswers.map((a) => a.answer), ["Teal"]);
  assert.equal(saved.firstName, "Ann");
});

test("a profile list that can't be read is made again from the profiles saved, keeping each one's storage, and says so", async () => {
  const root = newRoot();
  openProfiles(root, vault, ACCOUNT);
  await saveProfile(input({ firstName: "Ann" }));
  const ann = profileId();
  addProfile("Ann Junior", false);
  await saveProfile(input({ firstName: "Ann" }));
  const junior = profileId();
  // The second profile's browser storage, as Chromium leaves it.
  mkdirSync(path.join(root, "Partitions", `profile-${junior}`), { recursive: true });
  writeFileSync(path.join(root, "profiles.bin"), "damaged");
  const notice = openProfiles(root, vault, ACCOUNT);
  assert.match(notice!, /couldn't be read, so it was made again from the 2 profiles saved/);
  assert.deepEqual(profilesView().profiles.map((p) => [p.id, p.name]), [[ann, "Ann"], [junior, "Ann 2"]]);
  assert.equal(profileId(), ann);
  assert.equal((await loadProfile())!.firstName, "Ann");
  assert.ok(existsSync(path.join(root, "profiles.bin.unreadable")));
  // Opened again, it reads as usual.
  assert.equal(openProfiles(root, vault, ACCOUNT), undefined);
});

test("a profile list gone missing is made again from the profiles saved, even after a migration", async () => {
  const root = newRoot();
  writeFileSync(path.join(root, "profile.bin"), vault.encrypt(JSON.stringify({ firstName: "Old" })));
  openProfiles(root, vault, ACCOUNT);
  assert.ok(existsSync(path.join(root, BACKUP)));
  const id = profileId();
  rmSync(path.join(root, "profiles.bin"));
  const notice = openProfiles(root, vault, ACCOUNT);
  assert.match(notice!, /was missing, so it was made again from the profile saved/);
  assert.deepEqual(profilesView().profiles.map((p) => p.id), [id]);
});

test("signed out, no profile is in use or listed, and none is made; the first account to sign in gets one", () => {
  const root = newRoot();
  openProfiles(root, vault, null);
  assert.equal(profilesAccount(), null);
  assert.throws(() => profilesView(), (err: Error) => err.message === SIGNED_OUT);
  assert.throws(() => profileDir(), (err: Error) => err.message === SIGNED_OUT);
  assert.throws(() => withProfile("Profile 1", () => undefined), (err: Error) => err.message === SIGNED_OUT);
  assert.ok(!existsSync(path.join(root, "profiles.bin")), "nothing made before an account signs in");
  useAccount(ACCOUNT);
  assert.equal(profilesAccount(), ACCOUNT);
  assert.deepEqual(profilesView().profiles.map((p) => p.name), ["Profile 1"]);
});

test("profiles of no account yet are claimed by the first account that signs in; another sees none of them", async () => {
  const root = newRoot();
  oldUserData(root);
  openProfiles(root, vault, null);
  useAccount(ACCOUNT);
  const mine = profileId();
  await saveProfile(input());
  addProfile("Work", false);
  const work = profileId();
  switchProfile(mine);
  // Another account on this computer: a new empty profile of its own, in a browser storage of its own.
  useAccount("account-alex");
  assert.deepEqual(profilesView().profiles.map((p) => p.name), ["Profile 1"]);
  assert.notEqual(profileId(), mine);
  assert.equal(await loadProfile(), null);
  assert.notEqual(profileStore(profileId()).partition, "persist:profile-default");
  for (const id of [mine, work]) {
    assert.throws(() => switchProfile(id), /isn't there any more/);
    assert.throws(() => profileStore(id), /isn't there any more/);
    assert.throws(() => deleteProfile(id), /isn't there any more/);
    assert.throws(() => renameProfile(id, "Taken"), /isn't there any more/);
  }
  assert.throws(() => withProfile(testProfile.firstName, () => undefined), /names none of the saved profiles/);
  // Its names are its own: the first account's "Work" doesn't stop it.
  addProfile("Work", false);
  assert.throws(() => deleteProfile(mine), /isn't there any more/);
  // Signing out deletes nothing; the first account has its profiles back, its active one in use.
  useAccount(null);
  assert.ok(existsSync(path.join(root, "profiles", mine, "profile.bin")));
  useAccount(ACCOUNT);
  assert.equal(profileId(), mine);
  assert.deepEqual(profilesView().profiles.map((p) => p.name), [testProfile.firstName, "Work"]);
  assert.equal((await loadProfile())?.lastName, testProfile.lastName);
  withProfile("work", () => assert.equal(profileId(), work));
  // And the other's active one is remembered for it.
  useAccount("account-alex");
  assert.equal(profilesView().profiles.find((p) => p.id === profileId())?.name, "Work");
  // A restart, signed in as the first: its own.
  openProfiles(root, vault, ACCOUNT);
  assert.equal(profileId(), mine);
});

test("a list of profiles made again from their folders names no account: the next to sign in claims them", () => {
  const root = newRoot();
  openProfiles(root, vault, ACCOUNT);
  const mine = profileId();
  // The list made again from its folders (lost, or unreadable) has no owners: claimed anew.
  rmSync(path.join(root, "profiles.bin"));
  writeFileSync(path.join(root, "profiles", mine, "profile.bin"), vault.encrypt(JSON.stringify({ firstName: "Sam" })));
  openProfiles(root, vault, "account-alex");
  assert.equal(profileId(), mine);
  useAccount(ACCOUNT);
  assert.notEqual(profileId(), mine, "the first account lost it to the one that signed in after the list was made again");
});


test("a deleted account's profiles here: deleted with their folders, another account's left; or kept, of no account, for the next to sign in", async () => {
  const root = newRoot();
  openProfiles(root, vault, null);
  useAccount(ACCOUNT);
  await saveProfile(input());
  addProfile("Work", false);
  const mine = profilesView().profiles.map((p) => p.id);
  useAccount("account-alex");
  const alex = profileId();
  // Not while in use: the account is signed out first.
  useAccount(ACCOUNT);
  assert.throws(() => forgetAccountProfiles(ACCOUNT, true), /in use/);
  useAccount(null);
  const stores = accountProfileStores(ACCOUNT);
  assert.deepEqual(stores.map((store) => store.dir), mine.map((id) => path.join(root, "profiles", id)));
  assert.deepEqual(forgetAccountProfiles(ACCOUNT, true), stores);
  for (const id of mine) assert.ok(!existsSync(path.join(root, "profiles", id)));
  useAccount("account-alex");
  assert.deepEqual(profilesView().profiles.map((p) => p.id), [alex]);
  // The last account's deleted too: no list left, and the next account starts anew.
  useAccount(null);
  forgetAccountProfiles("account-alex", true);
  assert.ok(!existsSync(path.join(root, "profiles.bin")));
  useAccount("account-jo");
  assert.deepEqual(profilesView().profiles.map((p) => p.name), ["Profile 1"]);

  // Kept: the next account signed in here gets them.
  const kept = newRoot();
  openProfiles(kept, vault, null);
  useAccount(ACCOUNT);
  await saveProfile(input());
  useAccount(null);
  assert.deepEqual(forgetAccountProfiles(ACCOUNT, false), []);
  useAccount("account-jo");
  assert.equal((await loadProfile())?.lastName, testProfile.lastName);
});
