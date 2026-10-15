// The app's own records written safely: whole or not at all, a damaged one set aside with a word
// to the user, and processes sharing userData (the app, a spool runner, command-line runs) never
// writing over each other's changes. Every test works in its own temp folder.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs, { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, mock, test } from "node:test";
import { type ProfileInput } from "../src/shared/types";
import { CodeQuotas, quotaFile } from "../src/main/codeQuota";
import { updateShared, whyNotSaved, withLock, writeAtomic } from "../src/main/files";
import { SiteLedger } from "../src/main/ledger";
import type { Platform } from "../src/main/platforms";
import { loadProfile, saveProfile, UnreadableProfile } from "../src/main/profile";
import { openProfiles, profileDir, VAULT_UNAVAILABLE, type Vault } from "../src/main/profiles";
import { testProfile } from "./profile";

/** The OneProfile account whose profiles these are (its Cognito user id). */
const ACCOUNT = "account-sam";

// Run as a child process by the lock test: adds to a shared counter, read, changed and written
// with its lock held, as another process sharing userData would.
if (process.env.PQ_LOCK_CHILD) {
  const file = process.env.PQ_LOCK_CHILD;
  for (let i = 0; i < 40; i++) {
    updateShared(file, () => {
      const n = existsSync(file) ? Number(readFileSync(file, "utf8")) : 0;
      writeAtomic(file, String(n + 1));
    });
  }
  process.exit(0);
}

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
  for (const root of roots.splice(0)) {
    chmodSync(root, 0o700);
    rmSync(root, { recursive: true, force: true });
  }
});

function newRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), "pq-files-test-"));
  roots.push(root);
  return root;
}

const record = { state: "submitted" as const, done: true, reason: "Sign-up sent.", at: "2026-10-01T00:00:00.000Z" };

test("a write is whole or not at all, and leaves no temp file behind", () => {
  const root = newRoot();
  const file = path.join(root, "record.json");
  writeAtomic(file, "first");
  writeAtomic(file, Buffer.from("second"));
  assert.equal(readFileSync(file, "utf8"), "second");
  assert.deepEqual(readdirSync(root), ["record.json"]);
  // A write that can't be made (here a folder it may not write to; a full disk alike) throws and
  // leaves the file as it was.
  if (process.platform !== "win32" && process.getuid?.() !== 0) {
    chmodSync(root, 0o500);
    assert.throws(() => writeAtomic(file, "third"), (err: NodeJS.ErrnoException) => err.code === "EACCES");
    chmodSync(root, 0o700);
    assert.equal(readFileSync(file, "utf8"), "second");
    assert.deepEqual(readdirSync(root), ["record.json"]);
  }
});

test("a rename Windows refuses for a moment (a virus scanner holding the file) is tried again", () => {
  const root = newRoot();
  const file = path.join(root, "record.json");
  writeAtomic(file, "first");
  const rename = fs.renameSync;
  let refused = 0;
  const held = mock.method(fs, "renameSync", (from: fs.PathLike, to: fs.PathLike) => {
    if (refused++ < 3) throw Object.assign(new Error("EPERM: operation not permitted, rename"), { code: "EPERM" });
    rename(from, to);
  });
  try {
    writeAtomic(file, "second");
  } finally {
    held.mock.restore();
  }
  assert.equal(refused, 4);
  assert.equal(readFileSync(file, "utf8"), "second");
  assert.deepEqual(readdirSync(root), ["record.json"]);
});

test("a failed save is told in words: a full disk, a folder the app can't write to", () => {
  assert.equal(whyNotSaved(Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" })), "the disk is full");
  assert.equal(whyNotSaved(Object.assign(new Error("EACCES"), { code: "EACCES" })), "the app isn't allowed to write there");
  assert.equal(whyNotSaved(new Error("Something else")), "Something else");
});

test("processes sharing a record take turns: no change is written over", async () => {
  const root = newRoot();
  const file = path.join(root, "counter");
  const children = Array.from({ length: 4 }, () => new Promise<number | null>((resolve) => {
    spawn(process.execPath, [__filename], { env: { ...process.env, PQ_LOCK_CHILD: file }, stdio: "inherit" }).on("exit", resolve);
  }));
  assert.deepEqual(await Promise.all(children), [0, 0, 0, 0]);
  assert.equal(readFileSync(file, "utf8"), "160");
  assert.equal(existsSync(`${file}.lock`), false);
});

test("a lock left by a process that is gone is let go", () => {
  const root = newRoot();
  const lock = path.join(root, "x.lock");
  // A pid no process has.
  writeFileSync(lock, "2147483646");
  assert.equal(withLock(lock, () => "ran", { waitMs: 1000 }), "ran");
  assert.equal(existsSync(lock), false);
});

test("the ledger is read again once another process has recorded to it, and keeps that process's records", () => {
  const root = newRoot();
  openProfiles(root, vault, ACCOUNT);
  // The app's ledger, read once, and a spool runner's, recording meanwhile.
  const app = new SiteLedger(false, profileDir);
  const runner = new SiteLedger(false, profileDir);
  app.record(testProfile.email, "a-signup", record);
  assert.deepEqual(Object.keys(app.records(testProfile.email)), ["a-signup"]);
  runner.record(testProfile.email, "b-signup", { ...record, account: "created" });
  // The app sees it without a restart, and its next record doesn't write over it.
  assert.equal(app.records(testProfile.email)["b-signup"]?.account, "created");
  app.record(testProfile.email, "c-signup", record);
  assert.deepEqual(Object.keys(new SiteLedger(false, profileDir).records(testProfile.email)).sort(), ["a-signup", "b-signup", "c-signup"]);
});

test("a ledger that can't be read is set aside with a word to the user; one that can't be saved says why and is kept for the session", () => {
  const root = newRoot();
  openProfiles(root, vault, ACCOUNT);
  const said: string[] = [];
  // Sealed by another computer's key, or damaged: either way this vault can't open it.
  writeFileSync(path.join(profileDir(), "site-ledger.bin"), "{ half a fi");
  const ledger = new SiteLedger(false, profileDir, (message) => said.push(message));
  assert.deepEqual(ledger.records(testProfile.email), {});
  assert.match(said[0]!, /couldn't be read, so a new record was started\. The old one is kept as site-ledger\.bin\.unreadable-\d+/);
  const aside = readdirSync(profileDir()).find((f) => f.startsWith("site-ledger.bin.unreadable-"));
  assert.ok(aside);
  assert.equal(readFileSync(path.join(profileDir(), aside), "utf8"), "{ half a fi", "kept as it was");
  if (process.platform !== "win32" && process.getuid?.() !== 0) {
    ledger.record(testProfile.email, "a-signup", record);
    chmodSync(profileDir(), 0o500);
    ledger.record(testProfile.email, "b-signup", record);
    chmodSync(profileDir(), 0o700);
    // Not naming the site: the error log keeps what a warning says, and holds no results.
    assert.match(said.at(-1)!, /^A site's outcome couldn't be saved: the app isn't allowed to write there\./);
    assert.doesNotMatch(said.at(-1)!, /b-signup/);
    // Still shown this session, and saved with the next record that can be.
    assert.ok(ledger.records(testProfile.email)["b-signup"]);
    ledger.record(testProfile.email, "c-signup", record);
    assert.deepEqual(Object.keys(new SiteLedger(false, profileDir).records(testProfile.email)).sort(), ["a-signup", "b-signup", "c-signup"]);
  }
});

test("codes asked for by two processes at once are both kept", () => {
  const root = newRoot();
  const shopify: Platform = { id: "shopify", name: "Shopify", shared: true };
  const app = new CodeQuotas(() => quotaFile(root), vault);
  const runner = new CodeQuotas(() => quotaFile(root), vault);
  const now = Date.now();
  app.record(shopify, testProfile.email, { at: now - 2000, site: "a-signup", result: "received" });
  runner.record(shopify, testProfile.email, { at: now - 1000, site: "b-signup", result: "received" });
  app.record(shopify, testProfile.email, { at: now, site: "c-signup", result: "received" });
  const data = JSON.parse(vault.decrypt(readFileSync(quotaFile(root)))) as { platforms: Record<string, { addresses: Record<string, Array<{ site: string }>> }> };
  assert.deepEqual(Object.values(data.platforms[shopify.id]!.addresses)[0]!.map((r) => r.site), ["a-signup", "b-signup", "c-signup"]);
});

test("a damaged profile is never overwritten unasked: it says so, and saving the profile again keeps it beside the new one", async () => {
  const root = newRoot();
  openProfiles(root, vault, ACCOUNT);
  const file = path.join(profileDir(), "profile.bin");
  writeFileSync(file, "not a profile this vault made");
  await assert.rejects(loadProfile(), (err: Error) => err instanceof UnreadableProfile && /couldn't be read/.test(err.message));
  const { siteQuestions: _q, siteQuestionsListed: _l, ...rest } = testProfile;
  await saveProfile({ ...rest, siteAnswers: [] } as ProfileInput);
  assert.equal((await loadProfile())!.firstName, testProfile.firstName);
  const aside = readdirSync(profileDir()).find((f) => f.startsWith("profile.bin.unreadable-"));
  assert.ok(aside);
  assert.equal(readFileSync(path.join(profileDir(), aside), "utf8"), "not a profile this vault made");
});

test("encryption the OS refuses is said as such, never taken for a damaged profile", async () => {
  const root = newRoot();
  let refuse = false;
  const flaky: Vault = {
    encrypt: vault.encrypt,
    decrypt: (data) => {
      if (refuse) throw Object.assign(new Error("OS encryption is unavailable, refusing to store or read profiles"), { code: VAULT_UNAVAILABLE });
      return vault.decrypt(data);
    },
  };
  openProfiles(root, flaky, ACCOUNT);
  const { siteQuestions: _q, siteQuestionsListed: _l, ...rest } = testProfile;
  await saveProfile({ ...rest, siteAnswers: [] } as ProfileInput);
  refuse = true;
  await assert.rejects(loadProfile(), (err: Error) => !(err instanceof UnreadableProfile) && /OS encryption is unavailable/.test(err.message));
  // Nothing was set aside.
  mkdirSync(profileDir(), { recursive: true });
  assert.deepEqual(readdirSync(profileDir()), ["profile.bin"]);
});

test("a profile without an SSN or a date of birth saves, encrypted as any; one with them keeps checking them", async () => {
  const root = newRoot();
  openProfiles(root, vault, ACCOUNT);
  const { siteQuestions: _q, siteQuestionsListed: _l, ...rest } = testProfile;
  await saveProfile({ ...rest, ssn: "", dateOfBirth: "", siteAnswers: [] } as ProfileInput);
  const saved = (await loadProfile())!;
  assert.deepEqual([saved.ssn, saved.dateOfBirth], ["", ""]);
  assert.ok(readFileSync(path.join(profileDir(), "profile.bin"), "utf8").startsWith("enc:"), "written through the vault");
  await assert.rejects(saveProfile({ ...rest, ssn: "12345", dateOfBirth: "", siteAnswers: [] } as ProfileInput), /SSN must be 9 digits/);
  await assert.rejects(saveProfile({ ...rest, ssn: "", dateOfBirth: "1990-13-45", siteAnswers: [] } as ProfileInput), /date of birth must be YYYY-MM-DD/);
  // Added later, they are kept; an empty SSN box after that keeps the saved one, as the editor sends it.
  await saveProfile({ ...rest, siteAnswers: [] } as ProfileInput);
  await saveProfile({ ...rest, ssn: "", siteAnswers: [] } as ProfileInput);
  assert.deepEqual([(await loadProfile())!.ssn, (await loadProfile())!.dateOfBirth], [testProfile.ssn, testProfile.dateOfBirth]);
});
