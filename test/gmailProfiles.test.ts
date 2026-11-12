// Several profiles' Gmail through one Google app (one OAuth client in testing mode, each profile's
// Gmail one of its test users), against a stand-in for Google (fakeGoogle.ts): connecting each
// profile in the browser, the emailed codes each profile's runs read, two profiles at once too, and
// what the sidebar is told of each profile's connection. No real account, token, code or email.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import type { Adapter } from "../src/main/adapters/types";
import { connectGmail, copyGmailClient, disconnectGmail, forgetGmail, gmailForwards, gmailReader, gmailStatus, inboxKey, onGmailStatus, revokeGmailOf, saveGmailClient } from "../src/main/gmail/gmail";
import { saveProfile } from "../src/main/profile";
import { addProfile, deleteProfile, openProfiles, profileId, profileStore, switchProfile, withProfileId, type Vault } from "../src/main/profiles";
import type { GmailStatus, ProfileInput } from "../src/shared/types";
import { FakeGoogle, TESTING_TOKEN_MS } from "./fakeGoogle";
import { testProfile } from "./profile";

const vault: Vault = {
  encrypt: (text) => Buffer.from(`enc:${Buffer.from(text).toString("base64")}`),
  decrypt: (data) => Buffer.from(data.toString().slice(4), "base64").toString(),
};

const CLIENT = "123456789012-oneprofile.apps.googleusercontent.com";
const SECRET = "GOCSPX-one-app-for-every-profile";
const ANN = "ann.quarrington@gmail.com";
const BEA = "bea.quarrington@gmail.com";
const SHOPIFY = "Store <mailer@shopifyemail.com>";

/** A sign-up on Shopify: every store's codes come from the same sender, to whichever address signed up. */
const site = (id: string): Adapter => ({ id, name: id, kind: "signup", startUrl: `https://${id}.example/`, allowedDomains: [`${id}.example`], emailed: { from: ["shopifyemail.com"] } }) as unknown as Adapter;

/** A profile's details, signing up as `email`. */
function details(firstName: string, email: string): ProfileInput {
  const { siteQuestions: _q, siteQuestionsListed: _l, ...rest } = testProfile;
  return { ...rest, firstName, email, siteAnswers: [] };
}

let google: FakeGoogle;
let root = "";
let ann = "";
let bea = "";

beforeEach(async () => {
  google = new FakeGoogle();
  google.addClient(CLIENT, SECRET, [ANN, BEA]);
  google.addAccount(ANN);
  google.addAccount(BEA);
  google.install();
  root = mkdtempSync(path.join(tmpdir(), "pq-gmail-profiles-"));
  openProfiles(root, vault, "account-sam");
  ann = profileId();
  await saveProfile(details("Ann", ANN));
  await saveGmailClient(CLIENT, SECRET);
  addProfile("Bea", false, copyGmailClient);
  bea = profileId();
  await saveProfile(details("Bea", BEA));
  switchProfile(ann);
});

afterEach(() => {
  onGmailStatus(null);
  forgetGmail();
  google.uninstall();
  rmSync(root, { recursive: true, force: true });
});

/** Connects the profile in use as the user does: Connect, then Google's sign-in in the browser. */
const connect = () => connectGmail((url) => google.open(url));

/** The user, at Google's account chooser, picking `address`. */
const picks = (address: string) => (listed: readonly string[]) => {
  assert.ok(listed.includes(address), `${address} is offered`);
  return address;
};

/** A run of `adapter` for profile `id` that started a moment ago, reading its code once. */
function readFor(id: string, adapter: Adapter, waitMs = 1000) {
  return withProfileId(id, () => gmailReader(adapter, { signal: new AbortController().signal, startedAt: Date.now() - 5000, log: () => undefined, waitMs })!.read());
}

/** Both profiles connected, each to its own Gmail. */
async function connectBoth(): Promise<void> {
  google.sessions = [ANN, BEA];
  google.choose = picks(ANN);
  await connect();
  switchProfile(bea);
  google.choose = picks(BEA);
  await connect();
  switchProfile(ann);
}

test("each profile, connected to its own Gmail through one app, reads its own code, two profiles at once", async () => {
  await connectBoth();
  google.deliver(ANN, SHOPIFY, "Your code", "Your verification code is 111111");
  google.deliver(BEA, SHOPIFY, "Your code", "Your verification code is 222222");
  const [a, b] = await Promise.all([readFor(ann, site("one")), readFor(bea, site("two"))]);
  assert.deepEqual(a, { found: "111111" });
  assert.deepEqual(b, { found: "222222" });
  assert.deepEqual(google.searches.sort(), [ANN, BEA]);
});

test("connecting a profile asks Google for its own Gmail at the account chooser, even with one account signed in in the browser", async () => {
  // Signed in to Google Cloud, to make the app, with the first profile's Gmail alone.
  google.sessions = [ANN];
  google.choose = picks(ANN);
  await connect();
  switchProfile(bea);
  google.choose = picks(BEA);
  const status = await connect();
  // Without the chooser Google takes the one account signed in, and Bea reads Ann's Gmail.
  assert.equal(status.account, BEA);
  assert.equal(status.mismatch, false);
  const asked = google.signIns.at(-1)!;
  assert.equal(asked.get("login_hint"), BEA);
  assert.deepEqual(asked.get("prompt")!.split(" ").sort(), ["consent", "select_account"]);

  google.deliver(BEA, SHOPIFY, "Your code", "Your verification code is 222222");
  assert.deepEqual(await readFor(bea, site("two")), { found: "222222" });
});

test("a profile connected to another address's Gmail says so, and a code not found there isn't taken as never sent", async () => {
  google.sessions = [ANN, BEA];
  google.choose = picks(ANN);
  await connect();
  switchProfile(bea);
  // The user picks Ann's at the chooser all the same.
  const status = await connect();
  assert.equal(status.account, ANN);
  assert.equal(status.address, BEA);
  assert.equal(status.mismatch, true);

  google.deliver(BEA, SHOPIFY, "Your code", "Your verification code is 222222");
  const read = await readFor(bea, site("two"));
  assert.ok("missing" in read);
  // Not "No email from ...": the code quota doesn't learn Shopify sent none (main.ts watchedReader), nor does the run look again.
  assert.equal(read.missing, "No code from two reached this profile's Gmail. The connected Gmail isn't the address this profile signs up with, so the site's email went to another inbox. Connect this profile's own Gmail on the Gmail codes card.");
  assert.doesNotMatch(read.missing, /^No email from /);

  // The user says Bea's address forwards to Ann's Gmail: no longer another inbox, and read as Bea's own.
  const kept = await gmailForwards();
  assert.deepEqual([kept.account, kept.mismatch], [ANN, false]);
  assert.deepEqual(await readFor(bea, site("two")), { missing: "No email from two with a code reached your Gmail in 1 second." });
});

test("the card lists each profile's Gmail: which one each reads, and which need connecting", async () => {
  google.sessions = [ANN];
  google.choose = picks(ANN);
  await connect();
  const { profiles } = await gmailStatus();
  assert.deepEqual(profiles.map(({ name: _name, ...p }) => p), [
    { id: ann, inUse: true, connecting: false, clientId: CLIENT, connected: true, account: ANN, ended: false, address: ANN, mismatch: false },
    { id: bea, inUse: false, connecting: false, clientId: CLIENT, connected: false, account: null, ended: false, address: BEA, mismatch: false },
  ]);
  assert.equal(profiles[1]!.name, "Bea");

  // Connect by Bea in the list: signed in in Bea's profile, Ann still the one in use.
  google.choose = picks(BEA);
  const after = await withProfileId(bea, connect);
  assert.equal(after.account, ANN, "the sidebar's own status is still Ann's");
  assert.deepEqual(after.profiles.map((p) => [p.inUse, p.account]), [[true, ANN], [false, BEA]]);
});

test("a connection Google ended after testing mode's 7 days: the run says Reconnect, the card whose it was, and Reconnect signs in as it again", async () => {
  google.sessions = [ANN, BEA];
  google.choose = picks(ANN);
  await connect();
  google.now += TESTING_TOKEN_MS;
  // A run a week on: the app has started again since, so it has no access token in memory.
  forgetGmail();
  google.deliver(ANN, SHOPIFY, "Your code", "Your verification code is 111111");
  const read = await readFor(ann, site("one"));
  assert.deepEqual(read, { missing: "Google ended this profile's Gmail connection, so your email wasn't read. Google does this 7 days after connecting, for an app in testing mode. Click Reconnect Gmail on the Gmail codes card." });
  const ended = await gmailStatus();
  assert.deepEqual([ended.connected, ended.ended, ended.account], [false, true, ANN]);
  assert.deepEqual(await readFor(ann, site("one")), read, "the next run says it too");

  const back = await connect();
  assert.equal(google.signIns.at(-1)!.get("login_hint"), ANN);
  assert.deepEqual([back.connected, back.ended, back.account], [true, false, ANN]);
  assert.deepEqual(await readFor(ann, site("one")), { found: "111111" });
});

test("a run of another profile whose connection Google ended tells the sidebar the profile in use's status, with that one's ended", async () => {
  await connectBoth();
  const told: GmailStatus[] = [];
  onGmailStatus((status) => told.push(status));
  google.now += TESTING_TOKEN_MS;
  forgetGmail();
  await readFor(bea, site("two"));
  const last = told.at(-1)!;
  // Ann's, the profile in use's, still connected; Bea's ended, in the list.
  assert.deepEqual([last.connected, last.account], [true, ANN]);
  assert.deepEqual(last.profiles.map((p) => [p.name === "Bea", p.connected, p.ended]), [[false, true, false], [true, false, true]]);
});

test("disconnecting or deleting a profile that reads the same Gmail as another doesn't end the other's", async () => {
  google.sessions = [ANN];
  google.choose = picks(ANN);
  await connect();
  switchProfile(bea);
  await connect();
  assert.equal((await gmailStatus()).account, ANN);
  // Google would end Ann's access too: only Bea's here is forgotten.
  const status = await disconnectGmail();
  assert.equal(status.connected, false);
  assert.deepEqual(google.revoked, []);
  await connect();
  switchProfile(ann);
  assert.equal(await revokeGmailOf(profileStore(bea).dir, true), "");
  deleteProfile(bea);
  assert.deepEqual(google.revoked, []);

  forgetGmail();
  google.deliver(ANN, SHOPIFY, "Your code", "Your verification code is 111111");
  assert.deepEqual(await readFor(ann, site("one")), { found: "111111" });
  // Its own Gmail, read by no other profile: revoked with Google.
  await disconnectGmail();
  assert.deepEqual(google.revoked, [ANN]);
});

test("connecting another Gmail in place of one no other profile reads revokes the one it replaces", async () => {
  google.sessions = [ANN, BEA];
  switchProfile(bea);
  google.choose = picks(ANN);
  await connect();
  google.choose = picks(BEA);
  assert.equal((await connect()).account, BEA);
  assert.deepEqual(google.revoked, [ANN]);
});

test("a profile made before Gmail was set up takes the same app's client, not another's connection", async () => {
  google.sessions = [ANN];
  google.choose = picks(ANN);
  await connect();
  addProfile("Cy", false);
  const status = await gmailStatus();
  assert.deepEqual([status.clientId, status.connected, status.account], [CLIENT, false, null]);
  assert.equal(google.signIns.length, 1);
});

test("an inbox is the same for an address in any case, with a +tag, and in gmail.com with its dots", () => {
  assert.equal(inboxKey("Ann.Quarrington+shops@GMAIL.com"), inboxKey(ANN));
  assert.equal(inboxKey("annquarrington@googlemail.com"), inboxKey(ANN));
  assert.notEqual(inboxKey("ann.q@example.com"), inboxKey("annq@example.com"), "dots count outside gmail.com");
  assert.notEqual(inboxKey(BEA), inboxKey(ANN));
});
