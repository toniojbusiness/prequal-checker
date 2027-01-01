// The backup's sync (backupSync.ts) between two computers of one account, each its own userData
// and profiles, against a stand-in for the backend's bucket that keeps every version and refuses an
// upload that doesn't name the newest (S3's conditional writes): turned on, restored on the second
// with the passphrase (a wrong one refused, nothing changed), each one's changes reaching the
// other, a profile changed on both kept twice and chosen from, a deletion, and the bucket's copy
// never readable without the passphrase.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import type { BackupService } from "../src/main/api/backupService";
import { UploadConflict } from "../src/main/api/backupService";
import type { BackupLinked } from "../src/main/api/contract";
import { keyFor, openBackup } from "../src/main/backup";
import { BackupSync } from "../src/main/backupSync";
import { SiteLedger } from "../src/main/ledger";
import { loadProfile, saveProfile } from "../src/main/profile";
import { deleteProfile, onProfilesWritten, openProfiles, profileDir, profilesView, renameProfile, switchProfile, type Vault } from "../src/main/profiles";
import type { BackupView, MoveImportPreview, ProfileInput, SiteRecord } from "../src/shared/types";
import { testProfile } from "./profile";

const ACCOUNT = "account-sam";
const PASSPHRASE = "violet tractor seldom harbor";

const vault: Vault = {
  encrypt: (text) => Buffer.from(`enc:${Buffer.from(text).toString("base64")}`),
  decrypt: (data) => {
    const s = data.toString();
    if (!s.startsWith("enc:")) throw new Error("not encrypted with this vault");
    return Buffer.from(s.slice(4), "base64").toString();
  },
};

const input = (over: Partial<ProfileInput> = {}): ProfileInput => {
  const { siteQuestions: _q, siteQuestionsListed: _l, ...rest } = testProfile;
  return { ...rest, siteAnswers: [], ...over };
};

/** The backend's bucket in memory: each upload a version, its ETag its MD5; an upload naming another than the newest refused, as S3 refuses it. */
class Bucket {
  readonly versions: Array<{ versionId: string; etag: string; bytes: Buffer; updatedAt: string }> = [];
  private next = 1;
  service(): BackupService {
    const linked = (v: Bucket["versions"][number], latest: boolean): BackupLinked => ({ versionId: v.versionId, etag: v.etag, size: v.bytes.length, updatedAt: v.updatedAt, latest, url: `memory:${v.versionId}`, expiresAt: v.updatedAt });
    const service = {
      latest: async () => (this.versions.length ? linked(this.versions.at(-1)!, true) : null),
      versions: async () => this.versions.map((v, i) => linked(v, i === this.versions.length - 1)).reverse(),
      version: async (id: string) => {
        const found = this.versions.find((v) => v.versionId === id);
        if (!found) throw new Error("not found");
        return linked(found, found === this.versions.at(-1));
      },
      download: async (version: BackupLinked) => Buffer.from(this.versions.find((v) => v.versionId === version.versionId)!.bytes),
      upload: async (bytes: Buffer, ifMatch: string | null) => {
        const newest = this.versions.at(-1);
        if ((ifMatch ?? null) !== (newest?.etag ?? null)) throw new UploadConflict();
        const version = { versionId: `v${this.next++}`, etag: `"${createHash("md5").update(bytes).digest("hex")}"`, bytes, updatedAt: new Date(Date.now() + this.next * 1000).toISOString() };
        this.versions.push(version);
        return { etag: version.etag, versionId: version.versionId };
      },
      remove: async () => {
        const count = this.versions.length;
        this.versions.length = 0;
        return count;
      },
    };
    return service as unknown as BackupService;
  }
}

const roots: string[] = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** One of the account's computers: its own userData, profiles and sync, used in turn (the profiles are one process's). */
class Computer {
  readonly root = mkdtempSync(path.join(tmpdir(), "pq-backup-sync-"));
  readonly views: BackupView[] = [];
  readonly notices: string[] = [];
  readonly sync: BackupSync;
  editing = false;
  constructor(
    readonly name: string,
    bucket: Bucket,
  ) {
    roots.push(this.root);
    this.sync = new BackupSync({
      service: () => bucket.service(),
      dir: path.join(this.root, "backup"),
      vault,
      account: () => ACCOUNT,
      computer: async () => this.name,
      appVersion: "1.2.9",
      busy: () => ({ editing: this.editing, running: false }),
      canChangeProfile: () => undefined,
      remove: async (id) => deleteProfile(id),
      profileChanged: () => undefined,
      clearStorage: async () => undefined,
      synced: () => undefined,
      notice: (message) => this.notices.push(message),
      status: (view) => this.views.push(view),
      limit: async () => ({ max: null, tester: false }),
      timings: { quietMs: 60_000, checkEveryMs: 3_600_000, retryMs: 3_600_000 },
    });
  }
  /** This computer's profiles in use in the process, then its sync opened for the account. */
  use(): this {
    openProfiles(this.root, vault, ACCOUNT);
    onProfilesWritten(() => this.sync.changed());
    this.sync.open(ACCOUNT);
    return this;
  }
  names(): string[] {
    return profilesView().profiles.map((p) => p.name);
  }
  switchTo(name: string): void {
    switchProfile(profilesView().profiles.find((p) => p.name === name)!.id);
  }
}

const settle = (computer: Computer) => computer.sync.sync().then(() => computer.sync.refresh());

test("two computers: backed up, restored with the passphrase, changes both ways, a conflict kept twice and chosen, a deletion, never readable without the passphrase", async () => {
  const bucket = new Bucket();
  const home = new Computer("Sam's MacBook", bucket);
  const work = new Computer("Work PC", bucket);

  // The first computer: a profile saved, a site's outcome, and backup turned on.
  home.use();
  await home.sync.refresh();
  assert.equal(home.sync.current().state, "off");
  renameProfile(profilesView().active, "Sam");
  await saveProfile(input());
  new SiteLedger(false, profileDir).record(testProfile.email, "x-signup", { state: "submitted", done: true, reason: "Sign-up sent.", at: "2026-10-01T00:00:00.000Z", account: "created" });
  await assert.rejects(home.sync.turnOn(PASSPHRASE, "violet tractor seldom"), /don't match|aren't the same|same/i);
  await assert.rejects(home.sync.turnOn("short", "short"), /12 characters/);
  const on = await home.sync.turnOn(PASSPHRASE, PASSPHRASE);
  assert.equal(on.state, "on");
  assert.equal(bucket.versions.length, 1);
  // What the bucket holds: no profile value, name, site or outcome in it.
  const stored = bucket.versions[0]!.bytes.toString("latin1");
  for (const secret of [testProfile.ssn, testProfile.email, testProfile.firstName, testProfile.phone, "Sam", "x-signup", "created"]) assert.ok(!stored.includes(secret), secret);

  // The second computer: a new install's one empty profile, the backup there to restore.
  work.use();
  await work.sync.refresh();
  assert.equal(work.sync.current().state, "available");
  await assert.rejects(work.sync.unlock("violet tractor seldom harbour"), /doesn't open your backup/);
  assert.deepEqual(work.names(), ["Profile 1"], "a wrong passphrase changes nothing");
  const preview: MoveImportPreview = await work.sync.unlock(PASSPHRASE);
  assert.equal(preview.file, "Sam's MacBook");
  assert.deepEqual(preview.profiles.map((p) => [p.name, p.details, p.accounts, p.sameAs]), [["Sam", true, 1, null]]);
  assert.deepEqual(preview.empty, ["Profile 1"]);
  await work.sync.restore(["add"]);
  assert.deepEqual(work.names(), ["Sam"]);
  assert.equal((await loadProfile())?.ssn, testProfile.ssn);
  assert.equal(new SiteLedger(false, profileDir).records(testProfile.email)["x-signup"]?.account, "created");
  assert.equal(work.sync.current().state, "on");
  assert.equal(bucket.versions.length, 1, "nothing new to upload: it holds what the backup does");

  // A change on the second reaches the first; one there, the second.
  await saveProfile(input({ phone: "2065550199" }));
  await settle(work);
  assert.equal(bucket.versions.length, 2);
  home.use();
  await settle(home);
  assert.equal((await loadProfile())?.phone, "2065550199");
  new SiteLedger(false, profileDir).record(testProfile.email, "y-signup", { state: "submitted", done: true, reason: "Sign-up sent.", at: "2026-10-02T00:00:00.000Z" } satisfies SiteRecord);
  await settle(home);
  work.use();
  await settle(work);
  assert.ok(new SiteLedger(false, profileDir).records(testProfile.email)["y-signup"], "the first's new outcome is here");

  // Changed on both before they synced: the second keeps its own, and the first's as a copy.
  home.use();
  await saveProfile(input({ phone: "2065550199", city: "Tacoma" }));
  await settle(home);
  work.use();
  await saveProfile(input({ phone: "2065550199", city: "Spokane" }));
  await settle(work);
  assert.deepEqual(work.names(), ["Sam", "Sam (Sam's MacBook)"]);
  assert.equal((await loadProfile())?.city, "Spokane", "this computer's profile keeps its changes");
  const view = work.sync.current();
  assert.equal(view.state, "on");
  assert.deepEqual(view.state === "on" && view.conflicts.map((c) => [c.kept.name, c.copy.name, c.by]), [["Sam", "Sam (Sam's MacBook)", "Sam's MacBook"]]);
  assert.match(work.notices.join("\n"), /“Sam” was changed on this computer and on Sam's MacBook before they synced/);
  // The first gets both: its own changes in the copy, the second's in Sam.
  home.use();
  await settle(home);
  assert.deepEqual(home.names(), ["Sam", "Sam (Sam's MacBook)"]);
  assert.equal((await loadProfile())?.city, "Spokane");
  home.switchTo("Sam (Sam's MacBook)");
  assert.equal((await loadProfile())?.city, "Tacoma");
  home.switchTo("Sam");
  // Chosen on the first: the other's (Tacoma) kept as Sam, the copy deleted; the second follows.
  const homeView = home.sync.current();
  assert.ok(homeView.state === "on" && homeView.conflicts.length === 1);
  await home.sync.resolve(homeView.state === "on" ? homeView.conflicts[0]!.copy.id : "", "copy");
  assert.deepEqual(home.names(), ["Sam"]);
  assert.equal((await loadProfile())?.city, "Tacoma");
  await settle(home);
  work.use();
  await settle(work);
  assert.deepEqual(work.names(), ["Sam"]);
  assert.equal((await loadProfile())?.city, "Tacoma");
  assert.deepEqual(work.sync.current().state === "on" && (work.sync.current() as Extract<BackupView, { state: "on" }>).conflicts, []);

  // A profile added on one and deleted later reaches the other both times.
  work.use();
  const { addProfile } = await import("../src/main/profiles");
  addProfile("Alex", false);
  await saveProfile(input({ firstName: "Alex", email: "alex@example.com", ssn: "000008765" }));
  await settle(work);
  home.use();
  await settle(home);
  assert.deepEqual(home.names(), ["Sam", "Alex"]);
  deleteProfile(profilesView().profiles.find((p) => p.name === "Alex")!.id);
  await settle(home);
  work.use();
  await settle(work);
  assert.deepEqual(work.names(), ["Sam"]);

  // While the editor is open, a change of the profile in use waits for it to close.
  home.use();
  await saveProfile(input({ phone: "2065550142", city: "Tacoma" }));
  await settle(home);
  work.use();
  work.editing = true;
  await settle(work);
  assert.equal((await loadProfile())?.phone, "2065550199", "not changed under the open editor");
  work.editing = false;
  work.sync.free();
  await settle(work);
  assert.equal((await loadProfile())?.phone, "2065550142");

  // Every version is kept, and an earlier one restores what it held.
  const versions = await work.sync.versions();
  assert.equal(versions.length, bucket.versions.length);
  assert.equal(versions[0]!.latest, true);
  const first = versions.at(-1)!;
  const earlier = await work.sync.openVersion(first.versionId);
  assert.deepEqual(earlier.profiles.map((p) => [p.name, p.sameAs]), [["Sam", "Sam"]]);
  await work.sync.restoreVersion(["replace"]);
  assert.equal((await loadProfile())?.phone, testProfile.phone, "the first backup's phone, put back");
  await settle(work);
  home.use();
  await settle(home);
  assert.equal((await loadProfile())?.phone, testProfile.phone, "and synced");

  // Deleted from one computer: the other stops, saying so, and never uploads it again.
  await home.sync.delete();
  assert.equal(bucket.versions.length, 0);
  work.use();
  await settle(work);
  assert.equal(work.sync.current().state, "off");
  assert.match(work.notices.at(-1)!, /deleted on another computer/);
  assert.equal(bucket.versions.length, 0);
});

test("the passphrase forgotten: the backup made again on one computer, the other asked for the new passphrase, rejoining without a profile twice", async () => {
  const bucket = new Bucket();
  const home = new Computer("Sam's MacBook", bucket);
  const work = new Computer("Work PC", bucket);
  home.use();
  renameProfile(profilesView().active, "Sam");
  await saveProfile(input());
  await home.sync.turnOn(PASSPHRASE, PASSPHRASE);
  work.use();
  await work.sync.refresh();
  await work.sync.unlock(PASSPHRASE);
  await work.sync.restore(["add"]);
  assert.deepEqual(work.names(), ["Sam"]);
  // On the first computer: Forgot the passphrase? deletes it, and a new one starts with a new passphrase.
  home.use();
  await home.sync.delete();
  await home.sync.turnOn("crimson walrus quietly orbits", "crimson walrus quietly orbits");
  // The second finds another backup than its key's: it asks for the passphrase, and uploads nothing.
  work.use();
  const versions = bucket.versions.length;
  await settle(work);
  const locked = work.sync.current();
  assert.equal(locked.state, "locked");
  assert.match(locked.state === "locked" ? locked.message : "", /turned on again on another computer, with a new passphrase/);
  assert.equal(bucket.versions.length, versions);
  await assert.rejects(work.sync.unlock(PASSPHRASE), /doesn't open your backup/);
  const preview = await work.sync.unlock("crimson walrus quietly orbits");
  // The same profile, the same here and there: nothing to choose, and nothing added twice.
  assert.deepEqual(preview.profiles.map((p) => [p.name, p.sameAs, p.inSync ?? false]), [["Sam", "Sam", true]]);
  await work.sync.restore(["replace"]);
  assert.deepEqual(work.names(), ["Sam"]);
  assert.equal(work.sync.current().state, "on");
  assert.equal(bucket.versions.length, versions, "in sync: nothing to upload");
});

test("welcome offers found on a computer upload nothing, are in no version of the backup opened with the user's own key, and stay there through a sync", async () => {
  const bucket = new Bucket();
  const home = new Computer("Sam's MacBook", bucket);
  const work = new Computer("Work PC", bucket);
  const made = (at: string): SiteRecord => ({ state: "submitted", done: true, reason: "Sign-up sent.", at, account: "created" });
  const ledger = () => new SiteLedger(false, profileDir);
  const offer = { id: "0123456789abcdef", store: "Fernleaf", discount: "15% off your first order", said: "Enjoy 15% off your first order with code FERN15.", code: "FERN15", ends: "2027-01-14", at: "2026-12-30T12:00:00.000Z" };
  home.use();
  await home.sync.refresh();
  renameProfile(profilesView().active, "Sam");
  await saveProfile(input());
  ledger().record(testProfile.email, "fernleaf-signup", made("2026-12-29T09:00:00.000Z"));
  ledger().addWelcome(testProfile.email, "fernleaf-signup", [offer]);
  await home.sync.turnOn(PASSPHRASE, PASSPHRASE);
  work.use();
  await work.sync.refresh();
  await work.sync.unlock(PASSPHRASE);
  await work.sync.restore(["add"]);
  assert.equal(ledger().records(testProfile.email)["fernleaf-signup"]?.welcome, undefined, "the second computer got none");
  assert.equal(ledger().records(testProfile.email)["fernleaf-signup"]?.account, "created");

  // One more found here: the backup is as it was, so nothing goes up, not even that there was one.
  home.use();
  ledger().addWelcome(testProfile.email, "fernleaf-signup", [{ ...offer, id: "fedcba9876543210", discount: "free shipping on your first order", said: "Free shipping on your first order.", code: "SHIPFREE" }]);
  ledger().markWelcome(testProfile.email, "fernleaf-signup", offer.id, { used: true });
  await settle(home);
  assert.equal(bucket.versions.length, 1);

  // The other computer runs that site again, and another: merged here, the offers kept.
  work.use();
  ledger().record(testProfile.email, "fernleaf-signup", made("2026-12-31T09:00:00.000Z"));
  ledger().record(testProfile.email, "birch-signup", made("2026-12-31T09:00:00.000Z"));
  await settle(work);
  home.use();
  await settle(home);
  const here = ledger().records(testProfile.email);
  assert.equal(here["fernleaf-signup"]!.at, "2026-12-31T09:00:00.000Z");
  assert.ok(here["birch-signup"]);
  assert.deepEqual(here["fernleaf-signup"]!.welcome?.map((o) => [o.code, !!o.used]), [["FERN15", true], ["SHIPFREE", false]]);
  await saveProfile(input({ phone: "2065550177" }));
  await settle(home);

  // Every version the bucket was ever given, opened as the user would: no offer in any.
  assert.ok(bucket.versions.length >= 3);
  for (const { bytes } of bucket.versions) {
    const text = JSON.stringify(openBackup(bytes, await keyFor(bytes, PASSPHRASE)));
    assert.ok(text.includes("fernleaf-signup"));
    for (const word of ["FERN15", "SHIPFREE", "first order", "2027-01-14", offer.id, '"welcome"']) assert.ok(!text.includes(word), word);
  }
});
