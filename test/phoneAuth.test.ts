// The phone app's sign-in (src/phone/auth.ts), against the stand-in for Cognito that checks every
// SRP proof (test/fakeCognito.ts): signed in with the password, remembered as a device and signed in
// as it after, an authenticator code asked where the account has one, refreshed with its device,
// signed out and ended; each refusal in the user's words. And what kind of phone it says it is.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { Cognito } from "../src/shared/cognito";
import { PhoneApiError } from "../src/phone/api";
import { PhoneAuth, phoneKind, phonePlatform, SignInProblem } from "../src/phone/auth";
import { Link } from "../src/phone/link";
import type { Kept } from "../src/phone/storage";
import { FakeCognito, MFA_CODE, POOL_ID } from "./fakeCognito";

const fake = new FakeCognito();
before(() => fake.start());
after(() => fake.stop());
beforeEach(() => {
  fake.users.clear();
  fake.calls.length = 0;
  fake.failNext = null;
});

/** What the app keeps, in memory: shared by a phone's sign-ins, as the browser's storage is. */
function kept() {
  const values = new Map<string, unknown>();
  return {
    values,
    async get<T>(name: string) {
      return (values.has(name) ? structuredClone(values.get(name)) : null) as T | null;
    },
    async set(name: string, value: unknown) {
      if (value === null) values.delete(name);
      else values.set(name, structuredClone(value));
    },
  };
}

const phone = (store = kept()) => ({ store, auth: new PhoneAuth(store, { cognito: new Cognito({ region: "us-east-1", clientId: "testclient", endpoint: `${fake.url}/` }), userPoolId: POOL_ID }) });

test("signing in proves the password with SRP, remembers the phone as a device, and keeps the sign-in, not the password", async () => {
  const user = fake.addUser("sam@example.com", "Correct-horse-9");
  const { auth, store } = phone();
  assert.equal(await auth.signIn(" Sam@Example.com ", "Correct-horse-9"), "done");
  assert.ok(auth.signedIn());
  assert.equal(auth.email(), "sam@example.com");
  assert.equal(auth.userId(), user.username);
  assert.deepEqual(fake.operations(), ["InitiateAuth USER_SRP_AUTH", "Respond PASSWORD_VERIFIER", "ConfirmDevice"]);
  assert.ok(!JSON.stringify([...store.values.values()]).includes("Correct-horse-9"), "the password is never kept");
  assert.equal(user.devices.size, 1);
  assert.match((await auth.token()) ?? "", /./);
  // Signed out and in again: the same device, proved with its own secret.
  await auth.signOut();
  assert.ok(!auth.signedIn());
  fake.calls.length = 0;
  const again = phone(store).auth;
  await again.load();
  assert.ok(!again.signedIn());
  assert.equal(await again.signIn("sam@example.com", "Correct-horse-9"), "done");
  assert.deepEqual(fake.operations(), ["InitiateAuth USER_SRP_AUTH", "Respond PASSWORD_VERIFIER", "Respond DEVICE_SRP_AUTH", "Respond DEVICE_PASSWORD_VERIFIER"]);
  assert.equal(user.devices.size, 1, "no new device");
});

test("the sign-in is kept for the next time the app opens, and refreshed with its device", async () => {
  fake.addUser("sam@example.com", "Correct-horse-9");
  const { auth, store } = phone();
  await auth.signIn("sam@example.com", "Correct-horse-9");
  const reopened = phone(store).auth;
  await reopened.load();
  assert.ok(reopened.signedIn());
  fake.calls.length = 0;
  assert.match((await reopened.token()) ?? "", /./);
  assert.deepEqual(fake.operations(), ["InitiateAuth REFRESH_TOKEN_AUTH"]);
  assert.ok(fake.calls[0]!.body.AuthParameters && (fake.calls[0]!.body.AuthParameters as Record<string, string>).DEVICE_KEY, "with its device's key");
  // A refresh the service refuses (every sign-in revoked) ends it here.
  fake.revokeAll();
  const third = phone(store).auth;
  await third.load();
  assert.equal(await third.token(), null);
  assert.ok(!third.signedIn());
});

test("a sign-in the service ended sends the phone back to signing in, as it next calls the backend", async () => {
  fake.addUser("sam@example.com", "Correct-horse-9");
  const { auth, store } = phone();
  await auth.signIn("sam@example.com", "Correct-horse-9");
  fake.revokeAll();
  const reopened = phone(store).auth;
  await reopened.load();
  const ended: string[] = [];
  const link = new Link(reopened, store as unknown as Kept, { state: () => undefined, online: () => undefined, unpaired: () => undefined, signedOut: (message) => ended.push(message) });
  await assert.rejects(link.pairWith("K7QM-3XRD"), (err) => err instanceof PhoneApiError && err.code === "signed_out_here");
  assert.deepEqual(ended, ["Your sign-in on this phone ended. Sign in again."]);
  assert.ok(!reopened.signedIn());
});

test("an account with an authenticator is asked its code", async () => {
  fake.addUser("sam@example.com", "Correct-horse-9", { mfa: true });
  const { auth } = phone();
  assert.equal(await auth.signIn("sam@example.com", "Correct-horse-9"), "code");
  await assert.rejects(auth.submitCode("12"), /6 digits/);
  assert.equal(await auth.submitCode(MFA_CODE), "done");
  assert.ok(auth.signedIn());
});

test("refusals say what to do, in the user's words", async () => {
  fake.addUser("sam@example.com", "Correct-horse-9");
  const { auth } = phone();
  await assert.rejects(auth.signIn("sam@example.com", "wrong-password-1"), (err) => err instanceof SignInProblem && /email or password isn't right/.test(err.message));
  await assert.rejects(auth.signIn("not an email", "x"), /email address/);
  await assert.rejects(auth.signIn("sam@example.com", ""), /password/);
  fake.addUser("new@example.com", "Temp-password-1", { status: "FORCE_CHANGE_PASSWORD" });
  await assert.rejects(auth.signIn("new@example.com", "Temp-password-1"), /new password first/);
  fake.failNext = { type: "TooManyRequestsException", message: "Rate exceeded" };
  await assert.rejects(auth.signIn("sam@example.com", "Correct-horse-9"), /Too many tries/);
});

test("ended for a deleted account, its device is forgotten too", async () => {
  fake.addUser("sam@example.com", "Correct-horse-9");
  const { auth, store } = phone();
  await auth.signIn("sam@example.com", "Correct-horse-9");
  await auth.end(true);
  assert.ok(!auth.signedIn());
  assert.deepEqual(await store.get("devices"), {});
});

test("the phone says what kind it is, as the computer's Phone card names it", () => {
  assert.deepEqual([phoneKind("Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)"), phonePlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)")], ["iPhone", "ios"]);
  assert.deepEqual([phoneKind("Mozilla/5.0 (Linux; Android 14; Pixel 8)"), phonePlatform("Mozilla/5.0 (Linux; Android 14; Pixel 8)")], ["Android phone", "android"]);
  assert.deepEqual([phoneKind("Mozilla/5.0 (Windows NT 10.0)"), phonePlatform("Mozilla/5.0 (Windows NT 10.0)")], ["Phone", "other"]);
});
