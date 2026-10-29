import type { DeleteCommand, GetCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import assert from "node:assert/strict";
import { test } from "node:test";
import { accountDataHandler } from "../src/handlers/accountData.ts";
import { accountDeleteHandler } from "../src/handlers/accountDelete.ts";
import { memoryRelay } from "./phoneFakes.ts";
import { meHandler } from "../src/handlers/me.ts";
import { webhookHandler } from "../src/handlers/stripeWebhook.ts";
import { termsHandler } from "../src/handlers/terms.ts";
import { type Sender, signedInRecently, tableAccountData } from "../src/lib/accountData.ts";
import type { Backups } from "../src/lib/backups.ts";
import { snapshotOf } from "../src/lib/dashboard.ts";
import { logger } from "../src/lib/log.ts";
import type { ProviderSubscription } from "../src/lib/payments.ts";
import { creditReferral } from "../src/lib/referrals.ts";
import { CURRENT_TERMS } from "../src/lib/terms.ts";
import type { UserDevice, UserProfile } from "../src/lib/users.ts";
import { memoryAccounts } from "./accounts.ts";
import { fakeProvider, memoryRewards, memoryRuns, memorySubscriptions } from "./billingFakes.ts";
import { event, signedIn } from "./events.ts";
import { reservedIn } from "./reservedWords.ts";

// The account's data, as its owner asks for it (docs/aws-architecture.md, "Your data, as built"):
// everything the backend holds about it, downloaded (GET /account/data), and the account deleted
// (DELETE /account), with a sign-in that just proved the password.

const USER = "11111111-2222-4333-8444-555555555555";
const FRIEND = "99999999-8888-4777-8666-555555555555";
const INSTALLATION = "0b5a4f7e-3c1d-4e2f-9a8b-7c6d5e4f3a2b";
const KEY = "us-east-1_aaaaaaaa-0000-4000-8000-000000000001";
const RUN_PAID = "11111111-1111-4111-8111-111111111111";
const RUN_BEGUN = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-10-17T12:00:00Z");
const seconds = (date: Date) => Math.floor(date.getTime() / 1000);
const body = (response: { body?: string }) => JSON.parse(response.body ?? "");
const quiet = logger({ info: () => undefined, warn: () => undefined, error: () => undefined });

type Command = DeleteCommand | GetCommand | PutCommand | QueryCommand | UpdateCommand;

/**
 * The table tableAccountData is sent, over memoryAccounts' items (which the other handlers read and
 * write), answering the commands it sends as DynamoDB does: each expression's words checked for
 * DynamoDB's reserved ones, as the stand-in can't refuse them itself.
 */
function tableOver(memory: ReturnType<typeof memoryAccounts>) {
  const sent: Command[] = [];
  const client: Sender = {
    async send(command) {
      sent.push(command);
      const input = command.input as Record<string, unknown> & { Key?: { PK: string; SK: string } };
      for (const name of ["KeyConditionExpression", "FilterExpression", "UpdateExpression", "ConditionExpression"]) if (typeof input[name] === "string") assert.deepEqual(reservedIn(input[name] as string), [], `${name}: ${input[name]}`);
      const names = (input.ExpressionAttributeNames ?? {}) as Record<string, string>;
      const values = (input.ExpressionAttributeValues ?? {}) as Record<string, unknown>;
      const name = command.constructor.name;
      if (name === "QueryCommand") {
        const pk = values[":pk"] as string;
        let items = memory.keys().filter((key) => key.split("|")[0] === pk).map((key) => ({ PK: pk, SK: key.split("|")[1]!, ...memory.item(pk, key.split("|")[1]!) }));
        if (input.FilterExpression) {
          // The two filters tableAccountData sends: an attribute naming the account, or (its reports) that or one of its installations.
          const listed = /^#user = :user(?: OR #installation IN \((.*)\))?$/.exec(String(input.FilterExpression));
          assert.ok(listed, String(input.FilterExpression));
          const installations = (listed[1] ?? "").split(", ").filter(Boolean).map((name) => values[name]);
          items = items.filter((item) => (item as Record<string, unknown>)[names["#user"]!] === values[":user"] || installations.includes((item as Record<string, unknown>)[names["#installation"] ?? ""]));
        }
        return { Items: structuredClone(items) };
      }
      const key = input.Key!;
      if (name === "GetCommand") {
        const found = memory.item(key.PK, key.SK);
        return { Item: found ? structuredClone({ ...key, ...found }) : undefined };
      }
      if (name === "PutCommand") {
        const { PK, SK, ...item } = input.Item as Record<string, unknown> & { PK: string; SK: string };
        memory.remove(PK, SK);
        memory.put(PK, SK, item);
        return {};
      }
      if (name === "DeleteCommand") {
        memory.remove(key.PK, key.SK);
        return {};
      }
      // UpdateCommand: the two tableAccountData sends, a REMOVE of attributes on a condition.
      const found = memory.item(key.PK, key.SK);
      const holds = input.ConditionExpression === "userId = :user" ? found?.userId === values[":user"] : input.ConditionExpression === "attribute_exists(deletedAt)" ? !!found?.deletedAt : false;
      if (!holds) throw Object.assign(new Error("The conditional request failed"), { name: "ConditionalCheckFailedException" });
      const removed = String(input.UpdateExpression).replace(/^REMOVE /, "").split(/,\s*/);
      const next = Object.fromEntries(Object.entries(found!).filter(([attribute]) => !removed.includes(attribute)));
      memory.remove(key.PK, key.SK);
      memory.put(key.PK, key.SK, next);
      return {};
    },
  };
  /** The reports bucket's objects, by key. */
  const objects = new Map<string, string>();
  const s3 = {
    async send(command: { constructor: { name: string }; input: { Bucket?: string; Key?: string } }) {
      assert.equal(command.input.Bucket, "reports-bucket");
      const key = command.input.Key!;
      if (command.constructor.name === "DeleteObjectCommand") return void objects.delete(key);
      const text = objects.get(key);
      if (text === undefined) throw Object.assign(new Error("The specified key does not exist."), { name: "NoSuchKey" });
      return { Body: { transformToString: async () => text } };
    },
  };
  return { sent, objects, data: tableAccountData("prequal-checker-test", client, { bucket: "reports-bucket", s3 }) };
}

const subscription = (more: Partial<ProviderSubscription> = {}): ProviderSubscription => ({
  id: "sub_1",
  customerId: "cus_1",
  status: "active",
  plan: "pro",
  interval: "month",
  currentPeriodEnd: "2026-11-14T12:00:00Z",
  cancelsAt: null,
  endedAt: null,
  userId: USER,
  itemId: "si_1",
  runFrom: null,
  priceAccount: null,
  discount: null,
  ...more,
});

/**
 * An account subscribed to Pro (its Stripe customer cus_1, subscription sub_1), with a computer
 * holding its session, a person claimed, its trial's computer, a referral code, a friend's code it
 * entered, a promo code, a site request, two OneProfile Run runs (one charged and never begun, one
 * begun), an owner's record of its access changed, and the routes over it; and another account's
 * items it must leave as they are.
 */
/** The backup bucket in memory: each account's versions, newest first. */
function backupStore() {
  const versions = new Map<string, Array<{ versionId: string; etag: string; size: number; updatedAt: string }>>();
  const store: Backups = {
    latest: async (userId) => (versions.get(userId)?.[0] ? { ...versions.get(userId)![0]!, latest: true } : null),
    version: async () => null,
    versions: async (userId) => (versions.get(userId) ?? []).map((v, i) => ({ ...v, latest: i === 0 })),
    downloadUrl: async () => "",
    uploadUrl: async () => ({ url: "", headers: {} }),
    deleteAll: async (userId) => {
      const count = versions.get(userId)?.length ?? 0;
      versions.delete(userId);
      return count;
    },
  };
  return { versions, store };
}

async function account() {
  const memory = memoryAccounts();
  await memory.accounts.acceptTerms(USER, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: INSTALLATION, network: "net" });
  const user = `USER#${USER}`;
  memory.put(user, "ACCOUNT", { providerCustomerId: "cus_1", GSI1PK: "CUSTOMER#stripe#cus_1", GSI1SK: user, referralCode: "K7Q2M9XD", computers: new Set(["computer-a", "computer-b"]), activeDevices: 1, activeProfiles: 1 });
  memory.put(user, "TRIAL", { plan: "pro", startedAt: "2026-10-14T00:00:00Z", signups: 30, signupsUsed: 3, computer: "computer-a" });
  memory.put(user, "SUBSCRIPTION", { provider: "stripe", providerSubscriptionId: "sub_1", status: "ACTIVE", plan: "pro", currentPeriodEnd: "2026-11-14T12:00:00Z", cancelAtPeriodEnd: false, lastEventAt: "2026-10-14T12:00:00Z" });
  memory.put(user, `DEVICE#${INSTALLATION}`, { GSI1PK: `INSTALLATION#${INSTALLATION}`, GSI1SK: user, status: "ACTIVE", platform: "darwin", label: "Sam's MacBook", cognitoDeviceKey: KEY, registeredAt: "2026-10-14T00:00:00Z" });
  memory.put(user, "LEASE", { installationId: INSTALLATION, sessionId: "5f0c2a8e-1b3d-4c5e-8f7a-9b0c1d2e3f4a", leaseUntil: "2026-10-17T12:05:00Z", expiresAt: seconds(new Date("2026-10-18T12:05:00Z")) });
  memory.put(user, "PROFILE#fingerprint-1", { claimedAt: "2026-10-14T00:00:00Z", person: "person-1" });
  memory.put(user, "SIGNAL#2026-10-17T11:00:00Z", { installationId: INSTALLATION, network: "net", country: "US", expiresAt: seconds(new Date("2026-11-16T11:00:00Z")) });
  memory.put(user, "REFERRED", { referrerId: FRIEND, code: "FRNDCODE", referredAt: "2026-10-14T00:00:00Z", state: "PENDING" });
  memory.put(user, "PROMOTION#promo_1", { code: "SPRING20", percentOff: 20, duration: "once", redeemedAt: "2026-10-15T00:00:00Z" });
  memory.put(`RUNS#${USER}`, `RUN#${RUN_PAID}`, { runId: RUN_PAID, kind: "yolo", startedAt: "2026-10-17T11:00:00Z", state: "paid", amountCents: 5000, listCents: 5000, paymentIntentId: "pi_paid", paidAt: "2026-10-17T11:00:01Z", expiresAt: 0 });
  memory.put(`RUNS#${USER}`, `COVER#2026-10-17T11:00:00Z#${RUN_PAID}`, { runId: RUN_PAID, startedAt: "2026-10-17T11:00:00Z", kind: "yolo", profile: "p", person: "person-1", expiresAt: 0 });
  memory.put(`RUNS#${USER}`, `RUN#${RUN_BEGUN}`, { runId: RUN_BEGUN, kind: "site", startedAt: "2026-10-16T11:00:00Z", state: "begun", amountCents: 5000, paymentIntentId: "pi_begun", expiresAt: 0 });
  memory.put(`RUNS#${USER}`, "TRIALSIGNUP#site-1#person-1", { profile: "p", person: "person-1", takenAt: "2026-10-14T01:00:00Z" });
  memory.put("OPENRUNS", `2026-10-17T11:00:00Z#${USER}#${RUN_PAID}`, { userId: USER, runId: RUN_PAID, startedAt: "2026-10-17T11:00:00Z", expiresAt: 0 });
  memory.put("SITEREQUESTS", `REQUEST#example.com#${USER}`, { userId: USER, name: "Example", url: "https://example.com", domain: "example.com", note: "please", at: "2026-10-15T00:00:00Z" });
  memory.put("SITEREQUESTS", "DOMAIN#example.com", { domain: "example.com", count: 2, status: "new" });
  memory.put("SITEREQUESTS", `REQUEST#example.com#${FRIEND}`, { userId: FRIEND, name: "Example", url: "https://example.com", domain: "example.com" });
  memory.put("AUDIT", "2026-10-15T00:00:00Z#a", { at: "2026-10-15T00:00:00Z", actor: "owner-1", action: "tester.cancel", target: USER });
  memory.put("AUDIT", "2026-10-15T00:00:00Z#b", { at: "2026-10-15T00:00:00Z", actor: "owner-1", action: "tester.invite", target: FRIEND });
  memory.put("REFERRALCODE#K7Q2M9XD", "CODE", { userId: USER, createdAt: "2026-10-14T00:00:00Z" });
  // Problems reported: signed in, signed out from its computer, and another account's; its day's count.
  memory.put("REPORTS", "REPORT#2026-10-16T10:00:00Z#report-1", { reportId: "report-1", at: "2026-10-16T10:00:00Z", userId: USER, installationId: INSTALLATION, version: "1.2.9", note: "It froze", bytes: 40, logs: ["errors.log"], expiresAt: 0 });
  memory.put("REPORTS", "REPORT#2026-10-16T11:00:00Z#report-2", { reportId: "report-2", at: "2026-10-16T11:00:00Z", userId: null, installationId: INSTALLATION, version: "1.2.9", note: "Can't sign in", bytes: 40, logs: [], expiresAt: 0 });
  memory.put("REPORTS", "REPORT#2026-10-16T12:00:00Z#report-3", { reportId: "report-3", at: "2026-10-16T12:00:00Z", userId: FRIEND, installationId: null, version: "1.2.9", note: null, bytes: 40, logs: [], expiresAt: 0 });
  memory.put(`REPORTLIMIT#account#${USER}`, "DAY#2026-10-16", { count: 1, expiresAt: 0 });
  // Its apps' site outcomes counted that day, and a site's day of them, which names no account.
  memory.put(`SITEOUTCOMELIMIT#${USER}`, "DAY#2026-10-16", { count: 12, expiresAt: 0 });
  memory.put("SITEOUTCOMES", "DAY#2026-10-16#SITE#acme-signup", { siteId: "acme-signup", day: "2026-10-16", made: 11, failed: 1, expiresAt: 0 });
  memory.put("TRIALCOMPUTER#computer-a", "CLAIM", { userId: USER, claimedAt: "2026-10-14T00:00:00Z" });
  // A phone paired with its computer, both connected to the relay; an offer to pair another, and the requests counted.
  const phones = `PHONE#${USER}`;
  memory.put(phones, "PAIRING", { pairId: "pair-2", installationId: INSTALLATION, key: "computer-key", proof: "proof", computer: { label: "Sam's MacBook", platform: "darwin" }, createdAt: "2026-10-17T11:55:00Z", expiresAt: seconds(new Date("2026-10-17T12:05:00Z")) });
  memory.put(phones, "PAIR#pair-1", { pairId: "pair-1", installationId: INSTALLATION, phone: { label: "iPhone", platform: "ios" }, phoneDeviceKey: "phone-device", pairedAt: "2026-10-16T10:00:00Z" });
  memory.put(phones, "CONN#conn-computer", { connectionId: "conn-computer", side: "computer", installationId: INSTALLATION, connectedAt: "2026-10-17T11:00:00Z", expiresAt: seconds(new Date("2026-10-17T14:00:00Z")) });
  memory.put(phones, "CONN#conn-phone", { connectionId: "conn-phone", side: "phone", pairId: "pair-1", connectedAt: "2026-10-17T11:30:00Z", expiresAt: seconds(new Date("2026-10-17T14:30:00Z")) });
  memory.put(`PHONEUSE#${USER}`, "LIMIT#send:pair-1:phone#29871679", { count: 4, expiresAt: seconds(new Date("2026-10-17T12:02:00Z")) });
  // A ticket to the relay given and not taken yet: its reference, and the ticket found by its hash alone.
  memory.put(`PHONEUSE#${USER}`, "TICKET#ticket-hash", { expiresAt: seconds(new Date("2026-10-17T12:01:00Z")) });
  memory.put("TICKET#ticket-hash", "TICKET", { userId: USER, side: "phone", pairId: "pair-1", expiresAt: seconds(new Date("2026-10-17T12:01:00Z")) });
  memory.put("RELAYCONN#conn-computer", "CONNECTION", { userId: USER, connectionId: "conn-computer", expiresAt: seconds(new Date("2026-10-17T14:00:00Z")) });
  memory.put("RELAYCONN#conn-phone", "CONNECTION", { userId: USER, connectionId: "conn-phone", expiresAt: seconds(new Date("2026-10-17T14:30:00Z")) });
  // Another account's trial on the second computer, and the friend's own items.
  memory.put("TRIALCOMPUTER#computer-b", "CLAIM", { userId: FRIEND, claimedAt: "2026-10-01T00:00:00Z" });
  memory.put(`USER#${FRIEND}`, "ACCOUNT", { referralCode: "FRNDCODE", termsVersion: CURRENT_TERMS });

  const stripe = fakeProvider();
  stripe.customers.set("cus_1", { userId: USER, email: "sam@example.com" });
  stripe.subscriptions.set("sub_1", subscription());
  stripe.payments.set("pi_paid", { runId: RUN_PAID, userId: USER, customerId: "cus_1", amountCents: 5000, card: "pm_1", status: "succeeded" });
  stripe.payments.set("pi_begun", { runId: RUN_BEGUN, userId: USER, customerId: "cus_1", amountCents: 5000, card: "pm_1", status: "succeeded" });
  const { runs } = memoryRuns(memory);
  const { data, sent, objects } = tableOver(memory);
  for (const id of ["report-1", "report-2", "report-3"]) objects.set(`reports/${id}.json`, JSON.stringify({ reportId: id, note: id, logs: [{ name: "errors.log", text: "scrubbed", truncated: false }] }));
  const deletedUsers: string[] = [];
  const backups = backupStore();
  backups.versions.set(USER, [
    { versionId: "v2", etag: '"b"', size: 4096, updatedAt: "2026-10-17T11:00:00.000Z" },
    { versionId: "v1", etag: '"a"', size: 2048, updatedAt: "2026-10-16T11:00:00.000Z" },
  ]);
  backups.versions.set(FRIEND, [{ versionId: "f1", etag: '"f"', size: 1024, updatedAt: "2026-10-16T11:00:00.000Z" }]);
  const profile: UserProfile = { email: "sam@example.com", emailVerified: true, createdAt: "2026-10-14T00:00:00Z", changedAt: "2026-10-14T00:00:00Z", status: "CONFIRMED", enabled: true, twoStepSignIn: [] };
  const devices: UserDevice[] = [{ name: "OneProfile on macOS", lastIpAddress: "192.0.2.1", remembered: true, createdAt: "2026-10-14T00:00:00Z", lastSignInAt: "2026-10-17T11:58:00Z" }];
  const users = { profile: async () => profile, devices: async () => devices, deleteUser: async (username: string) => void deletedUsers.push(username) };
  let clock = NOW;
  const relay = memoryRelay();
  const options = { now: () => clock, data: () => data, users: () => users, provider: () => stripe.provider, runs: () => runs, backups: () => backups.store, relay: () => relay.relay, log: quiet };
  const download = accountDataHandler(() => memory.accounts, options);
  const remove = accountDeleteHandler(() => memory.accounts, options);
  /** The claims of a sign-in that proved the password `authAgo` seconds ago, its token made `issuedAgo` seconds ago. */
  const claims = (authAgo = 60, issuedAgo = authAgo, more: Record<string, string> = {}) => ({ sub: USER, token_use: "access", username: USER, device_key: KEY, auth_time: String(seconds(clock) - authAgo), iat: String(seconds(clock) - issuedAgo), ...more });
  type Claims = Record<string, string | number | boolean | string[]>;
  const from = (route: string, c: Claims = claims()) => signedIn(route, c, { headers: { "x-installation-id": INSTALLATION } });
  return {
    memory,
    stripe,
    relay,
    sent,
    objects,
    backups,
    deletedUsers,
    claims,
    tick: (ms: number) => (clock = new Date(clock.getTime() + ms)),
    users,
    download: (c: Claims = claims()) => download(from("GET /account/data", c)),
    remove: (c: Claims = claims()) => remove(from("DELETE /account", c)),
    /** The keys left in the table, but the friend's own. */
    left: () => memory.keys().filter((key) => key.includes(USER) || (!key.includes(FRIEND) && !key.startsWith("PLAN#") && !key.includes("report-3"))).sort(),
  };
}

test("a sign-in proved the password recently: within 5 minutes, by its auth_time, a refreshed token's too", () => {
  const at = (minutesAgo: number) => ({ authTime: seconds(NOW) - minutesAgo * 60 });
  assert.equal(signedInRecently(at(0), NOW), true);
  assert.equal(signedInRecently(at(5), NOW), true);
  assert.equal(signedInRecently(at(5.1), NOW), false);
  assert.equal(signedInRecently(at(60), NOW), false);
  // A clock a little ahead of the server's; but not a token from the future.
  assert.equal(signedInRecently(at(-0.5), NOW), true);
  assert.equal(signedInRecently(at(-2), NOW), false);
  assert.equal(signedInRecently({ authTime: null }, NOW), false);
});

test("the download is everything the backend holds about the account, each kind under its name, and none of another's", async () => {
  const { download } = await account();
  const response = await download();
  assert.equal(response.statusCode, 200);
  const file = body(response);
  assert.equal(file.exportedAt, "2026-10-17T12:00:00Z");
  assert.equal(file.userId, USER);
  assert.match(file.about, /Everything OneProfile's servers hold about your OneProfile account/);
  assert.deepEqual(file.signIn, { email: "sam@example.com", emailVerified: true, createdAt: "2026-10-14T00:00:00Z", changedAt: "2026-10-14T00:00:00Z", status: "CONFIRMED", enabled: true, twoStepSignIn: [], rememberedDevices: [{ name: "OneProfile on macOS", lastIpAddress: "192.0.2.1", remembered: true, createdAt: "2026-10-14T00:00:00Z", lastSignInAt: "2026-10-17T11:58:00Z" }] });
  // One of a kind, as the item; a set as a sorted list; the table's keys left out.
  assert.equal(file.account.providerCustomerId, "cus_1");
  assert.deepEqual(file.account.computers, ["computer-a", "computer-b"]);
  assert.equal(file.account.GSI1PK, undefined);
  assert.equal(file.account.PK, undefined);
  assert.equal(file.subscription.providerSubscriptionId, "sub_1");
  assert.equal(file.trial.signupsUsed, 3);
  assert.deepEqual(file.termsAccepted, [{ version: CURRENT_TERMS, acceptedAt: "2026-10-14T00:00:00Z", installationId: INSTALLATION, network: "net" }]);
  assert.deepEqual(file.computers, [{ installationId: INSTALLATION, status: "ACTIVE", platform: "darwin", label: "Sam's MacBook", cognitoDeviceKey: KEY, registeredAt: "2026-10-14T00:00:00Z" }]);
  // A time to live as the date it goes by.
  assert.equal(file.session.deletedAfter, "2026-10-18T12:05:00Z");
  assert.deepEqual(file.securitySignals, [{ at: "2026-10-17T11:00:00Z", installationId: INSTALLATION, network: "net", country: "US", deletedAfter: "2026-11-16T11:00:00Z" }]);
  assert.deepEqual(file.profileFingerprints, [{ fingerprint: "fingerprint-1", claimedAt: "2026-10-14T00:00:00Z", person: "person-1" }]);
  assert.deepEqual(file.runs.map((run: { runId: string; state: string }) => [run.runId, run.state]).sort(), [[RUN_PAID, "paid"], [RUN_BEGUN, "begun"]].sort());
  assert.equal(file.runCovers.length, 1);
  assert.equal(file.trialSignups.length, 1);
  assert.equal(file.runsBeingSettled.length, 1);
  assert.deepEqual(file.referralCodeYouEntered, { referrerId: FRIEND, code: "FRNDCODE", referredAt: "2026-10-14T00:00:00Z", state: "PENDING" });
  assert.deepEqual(file.promoCodesRedeemed, [{ promotionCodeId: "promo_1", code: "SPRING20", percentOff: 20, duration: "once", redeemedAt: "2026-10-15T00:00:00Z" }]);
  assert.deepEqual(file.siteRequests, [{ userId: USER, name: "Example", url: "https://example.com", domain: "example.com", note: "please", at: "2026-10-15T00:00:00Z" }]);
  assert.deepEqual(file.changesToYourAccess, [{ at: "2026-10-15T00:00:00Z", actor: "owner-1", action: "tester.cancel", target: USER }]);
  assert.deepEqual(file.yourReferralCode, [{ code: "K7Q2M9XD", userId: USER, createdAt: "2026-10-14T00:00:00Z" }]);
  // The trial claim of its computer, not the other account's on its second.
  assert.deepEqual(file.trialComputers, [{ computer: "computer-a", userId: USER, claimedAt: "2026-10-14T00:00:00Z" }]);
  assert.deepEqual(file.problemsReported.map((report: { reportId: string }) => report.reportId), ["report-1", "report-2"]);
  assert.deepEqual(file.problemsReportedToday, [{ day: "2026-10-16", count: 1, deletedAfter: "1970-01-01T00:00:00Z" }]);
  assert.deepEqual(file.siteOutcomesSentToday, [{ day: "2026-10-16", count: 12, deletedAfter: "1970-01-01T00:00:00Z" }]);
  assert.ok(!JSON.stringify(file).includes("acme-signup"), "a site's day of outcomes is no account's");
  assert.deepEqual(file.problemsReportedInFull, [
    { reportId: "report-1", report: { reportId: "report-1", note: "report-1", logs: [{ name: "errors.log", text: "scrubbed", truncated: false }] } },
    { reportId: "report-2", report: { reportId: "report-2", note: "report-2", logs: [{ name: "errors.log", text: "scrubbed", truncated: false }] } },
  ]);
  // The phone paired and the offer to pair, the connections to the relay (each once), the requests counted.
  assert.deepEqual(file.pairedPhones.map((pair: { pairId: string }) => pair.pairId), ["pair-1"]);
  assert.equal(file.phonePairing.pairId, "pair-2");
  assert.deepEqual(file.phoneConnections.map((c: { connectionId: string; side: string }) => [c.connectionId, c.side]), [["conn-computer", "computer"], ["conn-phone", "phone"]]);
  assert.deepEqual(file.phoneConnectionLookups.map((c: { connectionId: string }) => c.connectionId), ["conn-computer", "conn-phone"]);
  assert.equal(file.phoneRequestsCounted.length, 1);
  assert.deepEqual(file.relayTicketsGiven.map((t: { ticket: string }) => t.ticket), ["ticket-hash"]);
  assert.deepEqual(file.relayTickets.map((t: { ticket: string; side: string }) => [t.ticket, t.side]), [["ticket-hash", "phone"]]);
  assert.equal(file.other, undefined);
  assert.deepEqual(Object.keys(file.notIncluded), ["profiles", "payments", "requestLogs"]);
  // The backup's versions, by size and time: what they hold is sealed, and none of another account's.
  assert.deepEqual(file.backup.versions, [{ bytes: 4096, uploadedAt: "2026-10-17T11:00:00Z", latest: true }, { bytes: 2048, uploadedAt: "2026-10-16T11:00:00Z", latest: false }]);
  assert.match(file.backup.about, /encrypted on your computer with your backup passphrase/);
  assert.ok(!JSON.stringify(file.siteRequests).includes(FRIEND));
});

test("an item of a kind the file doesn't name is in it too, under other, with its key", async () => {
  const { memory, download } = await account();
  memory.put(`USER#${USER}`, "NEWKIND#1", { what: "something" });
  assert.deepEqual(body(await download()).other, [{ key: `USER#${USER} NEWKIND#1`, what: "something" }]);
});

test("any signed-in account may download its data, whatever its state; not a sign-in a reset ended, nor a computer removed", async () => {
  const { memory, download, claims } = await account();
  memory.remove(`USER#${USER}`, "SUBSCRIPTION");
  memory.put(`USER#${USER}`, "ACCOUNT", { disabledAt: "2026-10-16T00:00:00Z", termsVersion: "2025-01" });
  assert.equal((await download()).statusCode, 200);
  memory.put(`USER#${USER}`, "ACCOUNT", { signedOutAt: "2026-10-17T11:59:00Z" });
  assert.equal(body(await download(claims(120))).error, "signed_out");
  memory.put(`USER#${USER}`, "ACCOUNT", { signedOutAt: "2026-10-01T00:00:00Z" });
  memory.put(`USER#${USER}`, `DEVICE#${INSTALLATION}`, { status: "REMOVED" });
  assert.equal(body(await download()).error, "device_removed");
});

test("deleting needs a sign-in that proved the password in the last 5 minutes, and never the owner's account", async () => {
  const { memory, remove, claims, stripe } = await account();
  const stale = await remove(claims(6 * 60, 30));
  assert.equal(stale.statusCode, 403);
  assert.deepEqual(body(stale), { error: "recent_sign_in_required", maxAgeMinutes: 5, message: "Sign in again with the account's password to delete it" });
  assert.equal(body(await remove({ sub: USER, token_use: "access", username: USER })).error, "recent_sign_in_required");
  const owner = await remove(claims(60, 60, { "cognito:groups": "[owners]" }));
  assert.equal(owner.statusCode, 403);
  assert.equal(body(owner).error, "owner_cannot_delete");
  // Nothing was touched.
  assert.ok(memory.item(`USER#${USER}`, "SUBSCRIPTION"));
  assert.equal(stripe.calls.length, 0);
});

test("deleting a subscribed account: its run refunded, Stripe's subscription cancelled and customer deleted, every item gone but its mark and its computer's trial claim, its user deleted", async () => {
  const { memory, remove, stripe, deletedUsers, left, sent, objects, backups, relay } = await account();
  const response = await remove();
  assert.equal(response.statusCode, 200);
  assert.deepEqual(body(response), { deleted: true });
  // The run charged and never begun refunded; the one begun kept, in Stripe.
  assert.deepEqual([...stripe.refunds.keys()], ["pi_paid"]);
  assert.deepEqual(
    stripe.calls.filter((call) => ["liveSubscriptions", "endSubscription", "deleteCustomer"].includes(call.call)),
    [{ call: "liveSubscriptions", customerId: "cus_1" }, { call: "endSubscription", id: "sub_1", when: "now" }, { call: "deleteCustomer", customerId: "cus_1" }],
  );
  assert.equal(stripe.subscriptions.get("sub_1")?.status, "canceled");
  assert.equal(stripe.customers.has("cus_1"), false);
  assert.deepEqual(deletedUsers, [USER]);
  // Its backup with it, every version; another account's kept.
  assert.equal(backups.versions.has(USER), false);
  assert.equal(backups.versions.get(FRIEND)?.length, 1);
  // A site's day of outcomes stays: it names no account, its day's count of them went.
  assert.deepEqual(left(), [`AUDIT|2026-10-15T00:00:00Z#b`, "SITEOUTCOMES|DAY#2026-10-16#SITE#acme-signup", "SITEREQUESTS|DOMAIN#example.com", "TRIALCOMPUTER#computer-a|CLAIM", "TRIALCOMPUTER#computer-b|CLAIM", `USER#${USER}|ACCOUNT`].sort());
  // The mark: when, nothing more, gone in a day.
  assert.deepEqual(memory.item(`USER#${USER}`, "ACCOUNT"), { deletedAt: "2026-10-17T12:00:00Z", signedOutAt: "2026-10-17T12:00:00Z", expiresAt: seconds(NOW) + 86_400 });
  // The computer keeps its trial, naming no account; the other account's claim is as it was.
  assert.deepEqual(memory.item("TRIALCOMPUTER#computer-a", "CLAIM"), { claimedAt: "2026-10-14T00:00:00Z" });
  assert.deepEqual(memory.item("TRIALCOMPUTER#computer-b", "CLAIM"), { userId: FRIEND, claimedAt: "2026-10-01T00:00:00Z" });
  // The domain's count of the accounts that asked stays: it names none.
  assert.equal(memory.item("SITEREQUESTS", "DOMAIN#example.com")?.count, 2);
  assert.ok(memory.item("SITEREQUESTS", `REQUEST#example.com#${FRIEND}`));
  // Its problem reports, signed in and from its computer signed out, whole and indexed; another's left.
  assert.deepEqual([...objects.keys()], ["reports/report-3.json"]);
  assert.ok(memory.item("REPORTS", "REPORT#2026-10-16T12:00:00Z#report-3"));
  assert.ok(sent.length > 0);
  // Its computer's and its phone's connections to the relay told the account is gone, and closed.
  for (const connection of ["conn-computer", "conn-phone"]) assert.deepEqual(relay.frames(connection), [{ type: "ended", reason: "account_deleted" }], connection);
  assert.deepEqual([...relay.closed].sort(), ["conn-computer", "conn-phone"]);
});

test("a deletion that stopped part way finishes when asked again: before Stripe answered, nothing is gone; after the mark, with the same sign-in", async () => {
  const { memory, remove, stripe, left } = await account();
  stripe.failing.add("deleteCustomer");
  assert.equal((await remove()).statusCode, 500);
  // Stripe's subscription was cancelled; nothing in the table was deleted.
  assert.equal(stripe.subscriptions.get("sub_1")?.status, "canceled");
  assert.ok(memory.item(`USER#${USER}`, "SUBSCRIPTION"));
  assert.equal(memory.item(`USER#${USER}`, "ACCOUNT")?.deletedAt, undefined);
  stripe.failing.delete("deleteCustomer");
  assert.equal((await remove()).statusCode, 200);
  // A site's day of outcomes stays: it names no account, its day's count of them went.
  assert.deepEqual(left(), [`AUDIT|2026-10-15T00:00:00Z#b`, "SITEOUTCOMES|DAY#2026-10-16#SITE#acme-signup", "SITEREQUESTS|DOMAIN#example.com", "TRIALCOMPUTER#computer-a|CLAIM", "TRIALCOMPUTER#computer-b|CLAIM", `USER#${USER}|ACCOUNT`].sort());

  // Stopped after the mark, its items part deleted (the table not answering): asked again with the
  // token from before the mark, it finishes, what the items pointed at (the mark kept it) too.
  const second = await account();
  const { data: table } = tableOver(second.memory);
  let failErase = true;
  const data = {
    ...table,
    async erase(userId: string, items: Parameters<typeof table.erase>[1]) {
      if (!failErase) return table.erase(userId, items);
      failErase = false;
      await table.erase(userId, items.filter((item) => item.PK.startsWith("RUNS#")));
      throw new Error("DynamoDB didn't answer");
    },
  };
  const handler = accountDeleteHandler(() => second.memory.accounts, { now: () => NOW, data: () => data, users: () => second.users, provider: () => second.stripe.provider, runs: () => memoryRuns(second.memory).runs, backups: () => second.backups.store, log: quiet });
  const request = () => handler(signedIn("DELETE /account", second.claims(), { headers: { "x-installation-id": INSTALLATION } }));
  assert.equal((await request()).statusCode, 500);
  assert.equal(second.memory.item(`USER#${USER}`, "ACCOUNT")?.deletedAt, "2026-10-17T12:00:00Z");
  assert.deepEqual(second.memory.item(`USER#${USER}`, "ACCOUNT")?.computers, new Set(["computer-a", "computer-b"]));
  assert.ok(second.memory.item("REFERRALCODE#K7Q2M9XD", "CODE"));
  assert.deepEqual(second.deletedUsers, []);
  assert.equal((await request()).statusCode, 200);
  assert.equal(second.memory.item("REFERRALCODE#K7Q2M9XD", "CODE"), undefined);
  assert.deepEqual(second.memory.item("TRIALCOMPUTER#computer-a", "CLAIM"), { claimedAt: "2026-10-14T00:00:00Z" });
  assert.deepEqual(second.left(), [`AUDIT|2026-10-15T00:00:00Z#b`, "SITEOUTCOMES|DAY#2026-10-16#SITE#acme-signup", "SITEREQUESTS|DOMAIN#example.com", "TRIALCOMPUTER#computer-a|CLAIM", "TRIALCOMPUTER#computer-b|CLAIM", `USER#${USER}|ACCOUNT`].sort());
  assert.deepEqual(second.memory.item(`USER#${USER}`, "ACCOUNT"), { deletedAt: "2026-10-17T12:00:00Z", signedOutAt: "2026-10-17T12:00:00Z", expiresAt: seconds(NOW) + 86_400 });
  assert.deepEqual(second.deletedUsers, [USER]);
  // Stripe was asked once: the account's customer is gone.
  assert.equal(second.stripe.calls.filter((call) => call.call === "deleteCustomer").length, 1);
});

test("a deleted account's access tokens still valid to the authorizer are refused everywhere: GET /me, POST /terms, the download", async () => {
  const { memory, remove, download, claims } = await account();
  assert.equal((await remove()).statusCode, 200);
  const old = claims(60);
  const me = await meHandler(() => memory.accounts, { now: () => NOW, computerKey: async () => "computer-a", log: quiet })(signedIn("GET /me", old, { headers: { "x-installation-id": INSTALLATION } }));
  assert.equal(me.statusCode, 401);
  assert.equal(body(me).error, "account_deleted");
  const terms = await termsHandler(() => memory.accounts, () => NOW)(signedIn("POST /terms", old, { body: JSON.stringify({ version: CURRENT_TERMS }) }));
  assert.equal(body(terms).error, "account_deleted");
  assert.equal(body(await download(old)).error, "account_deleted");
  // Nothing was written by them: the mark is as it was.
  assert.deepEqual(Object.keys(memory.item(`USER#${USER}`, "ACCOUNT") ?? {}).sort(), ["deletedAt", "expiresAt", "signedOutAt"]);
});

test("Stripe's last events of a deleted account's subscription write nothing, and the owner's panels count no deleted account", async () => {
  const { memory, remove, stripe } = await account();
  assert.equal((await remove()).statusCode, 200);
  const { subscriptions } = memorySubscriptions(memory);
  const { rewards } = memoryRewards(memory);
  const delivery = stripe.deliver({ type: "customer.subscription.deleted", subscriptionId: "sub_1", customerId: "cus_1", userId: USER });
  const answer = await webhookHandler(() => memory.accounts, { provider: stripe.provider, subscriptions, rewards, now: () => NOW, log: quiet })({ ...event("POST /webhooks/stripe"), body: delivery.body, isBase64Encoded: delivery.isBase64Encoded, headers: delivery.headers });
  assert.equal(answer.statusCode, 200);
  assert.equal(memory.item(`USER#${USER}`, "SUBSCRIPTION"), undefined);
  assert.equal(memory.item(`USER#${USER}`, "ACCOUNT")?.providerCustomerId, undefined);
  const items = memory.keys().map((key) => ({ PK: key.split("|")[0], SK: key.split("|")[1], ...memory.item(key.split("|")[0]!, key.split("|")[1]!) }));
  assert.equal(snapshotOf(items).records.has(USER), false);
  assert.equal(snapshotOf(items).records.has(FRIEND), true);
});

test("a referral whose friend deleted their account is refused when its payment comes: no credit for an account that's gone", async () => {
  const memory = memoryAccounts();
  const { rewards } = memoryRewards(memory);
  memory.put(`USER#${USER}`, "REFERRED", { referrerId: FRIEND, code: "FRNDCODE", referredAt: "2026-10-14T00:00:00Z", state: "PENDING", paidAt: "2026-10-16T00:00:00Z" });
  memory.put(`USER#${FRIEND}`, "ACCOUNT", { deletedAt: "2026-10-15T00:00:00Z", signedOutAt: "2026-10-15T00:00:00Z", expiresAt: 1 });
  const deps = { accounts: memory.accounts, rewards, provider: { cardFingerprints: async () => [] }, now: () => NOW, log: quiet };
  assert.equal(await creditReferral(deps, USER), "REFUSED");
  assert.equal(memory.item(`USER#${USER}`, "REFERRED")?.reason, "referrer_deleted");
  assert.equal(memory.item(`USER#${FRIEND}`, "CREDITS"), undefined);
  // Its mark tidied away too: nothing of the friend's left.
  memory.put(`USER#${USER}`, "REFERRED", { state: "PENDING", reason: undefined });
  memory.remove(`USER#${FRIEND}`, "ACCOUNT");
  assert.equal(await creditReferral(deps, USER), "REFUSED");
  assert.equal(memory.item(`USER#${FRIEND}`, "CREDITS"), undefined);
});

test("an account with no Stripe customer, a trial's, is deleted with nothing asked of Stripe", async () => {
  const memory = memoryAccounts();
  await memory.accounts.acceptTerms(USER, { version: CURRENT_TERMS, at: "2026-10-14T00:00:00Z", installationId: null, network: null });
  memory.put(`USER#${USER}`, "TRIAL", { plan: "pro", startedAt: "2026-10-14T00:00:00Z", signups: 30, signupsUsed: 0, computer: "computer-a" });
  memory.put("TRIALCOMPUTER#computer-a", "CLAIM", { userId: USER, claimedAt: "2026-10-14T00:00:00Z" });
  const stripe = fakeProvider();
  const { data } = tableOver(memory);
  const deleted: string[] = [];
  const handler = accountDeleteHandler(() => memory.accounts, { now: () => NOW, data: () => data, users: () => ({ deleteUser: async (u: string) => void deleted.push(u) }), provider: () => stripe.provider, runs: () => memoryRuns(memory).runs, backups: () => backupStore().store, log: quiet });
  const response = await handler(signedIn("DELETE /account", { sub: USER, token_use: "access", username: USER, auth_time: String(seconds(NOW) - 10), iat: String(seconds(NOW) - 10) }));
  assert.equal(response.statusCode, 200);
  assert.deepEqual(stripe.calls, []);
  assert.deepEqual(memory.keys().sort(), ["TRIALCOMPUTER#computer-a|CLAIM", `USER#${USER}|ACCOUNT`]);
  assert.deepEqual(memory.item("TRIALCOMPUTER#computer-a", "CLAIM"), { claimedAt: "2026-10-14T00:00:00Z" });
  assert.deepEqual(deleted, [USER]);
});

test("a Business account's own price is archived as it is deleted", async () => {
  const { memory, remove, stripe } = await account();
  memory.put(`USER#${USER}`, "BUSINESS", { invitedBy: "owner-1", invitedAt: "2026-10-01T00:00:00Z", priceCents: 50000, priceId: "price_business_1", note: "Acme" });
  stripe.prices.set("price_business_1", { userId: USER, amountCents: 50000, active: true });
  assert.equal((await remove()).statusCode, 200);
  assert.equal(stripe.prices.get("price_business_1")?.active, false);
});
