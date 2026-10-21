// Mark all done (docs/multi-profile-runs.md, 3): the sites under Needs you a profile doesn't want
// to deal with, recorded done by the user and kept apart in its site ledger, each one taken back
// alone or all at once; and two profiles' ledgers written in turn, as a run of both at once does.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { needsYou, type SiteRecord } from "../src/shared/types";
import { isDone, SiteLedger } from "../src/main/ledger";
import { activeProfileId, addProfile, openProfiles, profileDir, profileId, profilesView, withProfileId, type Vault } from "../src/main/profiles";
import { testProfile } from "./profile";

const vault: Vault = {
  encrypt: (text) => Buffer.from(`enc:${Buffer.from(text).toString("base64")}`),
  decrypt: (data) => Buffer.from(data.toString().slice(4), "base64").toString(),
};

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function open(): void {
  const root = mkdtempSync(path.join(tmpdir(), "pq-mark-done-test-"));
  roots.push(root);
  openProfiles(root, vault, "account-sam");
}

const at = "2026-10-21T10:00:00.000Z";
const code: SiteRecord = { state: "parked", done: false, reason: "Enter the code the site emailed you.", at, need: "code" };
const question: SiteRecord = { state: "parked", done: false, reason: "Please choose your home park.", at, need: "question" };
const made: SiteRecord = { state: "submitted", done: true, reason: "Sign-up sent.", at, account: "created" };
const failed: SiteRecord = { state: "failed", done: false, reason: "Timed out", at };

test("marking done takes only the sites that need the profile, keeps what each needed, and YOLO runs leave them out", () => {
  open();
  const ledger = new SiteLedger(false, profileDir);
  const email = testProfile.email;
  for (const [id, record] of Object.entries({ a: code, b: question, c: made, d: failed })) ledger.record(email, id, record);
  const marked = ledger.markDone(email, ["a", "b", "c", "d", "gone"], "2026-10-21T11:00:00.000Z");
  assert.deepEqual(Object.keys(marked).sort(), ["a", "b"], "only those under Needs you");
  const records = ledger.records(email);
  assert.deepEqual(records.a, { ...code, done: true, markedDone: "2026-10-21T11:00:00.000Z" });
  assert.equal(needsYou(records.a), undefined);
  assert.ok(isDone(records.a) && isDone(records.b));
  assert.deepEqual(records.c, made, "a site with its account is as it was");
  assert.deepEqual(records.d, failed, "a failed site isn't under Needs you, so it isn't marked");
});

test("Undo takes the mark back, each site alone or all of them, and they need the profile again as before", () => {
  open();
  const ledger = new SiteLedger(false, profileDir);
  const email = testProfile.email;
  ledger.record(email, "a", code);
  ledger.record(email, "b", question);
  ledger.markDone(email, ["a", "b"], at);
  assert.deepEqual(Object.keys(ledger.markDone(email, ["a"], null)), ["a"]);
  assert.deepEqual(ledger.records(email).a, code);
  assert.equal(needsYou(ledger.records(email).a), "code");
  assert.equal(needsYou(ledger.records(email).b), undefined, "the other stays marked");
  assert.deepEqual(Object.keys(ledger.markDone(email, ["a", "b"], null)), ["b"], "only those marked are taken back");
  assert.equal(needsYou(ledger.records(email).b), "question");
});

test("a later run of a marked site replaces its mark with its outcome", () => {
  open();
  const ledger = new SiteLedger(false, profileDir);
  ledger.record(testProfile.email, "a", code);
  ledger.markDone(testProfile.email, ["a"], at);
  ledger.record(testProfile.email, "a", made);
  assert.deepEqual(ledger.records(testProfile.email).a, made);
  assert.deepEqual(ledger.markDone(testProfile.email, ["a"], null), {}, "nothing to take back");
});

test("two profiles' runs at once each read and write their own ledger, the one in use staying the sidebar's", () => {
  open();
  const main = profileId();
  // Added and in use, as the sidebar shows it: the first profile's run goes on beside it.
  addProfile("Sam Jr", false);
  const jr = profileId();
  const ledger = new SiteLedger(false, profileDir);
  const email = testProfile.email;
  assert.equal(activeProfileId(), jr);
  for (let i = 0; i < 3; i++) {
    withProfileId(main, () => ledger.record(email, `main-${i}`, made));
    withProfileId(jr, () => {
      assert.equal(profileId(), jr);
      assert.equal(activeProfileId(), jr, "the sidebar's profile is the one in use, whatever a run is in");
      ledger.record(email, `jr-${i}`, code);
    });
  }
  assert.deepEqual(Object.keys(withProfileId(main, () => ledger.records(email))).sort(), ["main-0", "main-1", "main-2"]);
  assert.deepEqual(Object.keys(withProfileId(jr, () => ledger.records(email))).sort(), ["jr-0", "jr-1", "jr-2"]);
  assert.deepEqual(Object.keys(new SiteLedger(false, profileDir).records(email)).sort(), ["jr-0", "jr-1", "jr-2"], "as saved, in the profile in use's folder");
  assert.throws(() => withProfileId("not-a-profile", () => undefined), /isn't there any more/);
  assert.equal(profilesView().profiles.length, 2);
});
