// Signing in to the OneProfile account (src/main/api/authService.ts) against a stand-in Cognito and
// backend (test/fakeCognito.ts) that checks every SRP proof: sign-up with its code and the terms
// ticked, sign-in as a new device then a remembered one, the access token refreshed before it
// expires, sign-out revoking, the steps Cognito asks for, errors in the user's words, and auth.json
// holding nothing in the clear.
import assert from "node:assert/strict";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, before, beforeEach, test } from "node:test";
import { ApiClient } from "../src/main/api/apiClient";
import { AccountDataService, DELETED_NOTICE } from "../src/main/api/accountDataService";
import { AuthService, DELETED_ELSEWHERE_NOTICE, PASSWORD_RESET_NOTICE, REMOVED_NOTICE, RESET_NOTICE } from "../src/main/api/authService";
import { agreesToOutcomes } from "../src/main/api/terms";
import { Cognito } from "../src/shared/cognito";
import type { BackendConfig } from "../src/main/api/config";
import type { AuthView } from "../src/shared/types";
import { FakeCognito, MFA_CODE, POOL_ID, RESET_CODE, TERMS_VERSION } from "./fakeCognito";

const PASSWORD = "Correct-Horse-9-Battery";
const NEW_PASSWORD = "Another-Staple-7-Horse";

/** Stands in for the OS key: AES-GCM with a key of this run's, so nothing it seals is in the clear. */
const KEY = randomBytes(32);
const vault = {
  encrypt(text: string): Buffer {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", KEY, iv);
    const sealed = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), sealed]);
  },
  decrypt(data: Buffer): string {
    const decipher = createDecipheriv("aes-256-gcm", KEY, data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
  },
};

const fake = new FakeCognito();
let dir = "";
let file = "";
before(() => fake.start());
after(() => fake.stop());
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "pq-auth-"));
  file = path.join(dir, "auth.json");
  fake.users.clear();
  fake.calls.length = 0;
  fake.apiCalls.length = 0;
  fake.failNext = null;
  fake.emailed.length = 0;
  fake.billingEmails.length = 0;
  fake.billingDown = false;
  fake.recentSignInMs = 5 * 60_000;
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const configFor = (pool = POOL_ID): BackendConfig => ({ state: "configured", environment: "dev", apiUrl: fake.url, region: "us-east-1", userPoolId: pool, userPoolClientId: "testclient" });

/** The app's AuthService and API client as backend.ts puts them together, against the stand-in; `clock` is its time, ms. */
function service(options: { pool?: string; clock?: { now: number }; endpoint?: string; referred?: (code: string) => Promise<unknown>; file?: string } = {}) {
  let api: ApiClient | null = null;
  const auth = new AuthService({
    config: configFor(options.pool),
    file: options.file ?? file,
    vault,
    api: () => api,
    platform: "darwin",
    cognito: new Cognito({ region: "us-east-1", clientId: "testclient", endpoint: options.endpoint ?? `${fake.url}/` }),
    ...(options.clock ? { now: () => options.clock!.now } : {}),
    ...(options.referred ? { referred: options.referred } : {}),
  });
  api = new ApiClient({ baseUrl: fake.url, token: () => auth.accessToken(), retryDelayMs: 1 });
  return { auth, api: api as ApiClient };
}

/** The message `promise` rejects with. */
async function refusal(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
  assert.fail("it should have been refused");
}

/** Signs up `email`, which signs in to it: a new account, its terms ticked. */
async function signedUp(auth: AuthService, email = "sam@example.com"): Promise<AuthView> {
  return auth.signUp(email, PASSWORD, true);
}

test("signing up: the terms must be ticked and the password meet the policy before anything is sent", async () => {
  const { auth } = service();
  assert.match(await refusal(auth.signUp("sam@example.com", PASSWORD, false)), /Tick the box to agree to the Terms of Service and Privacy Policy/);
  assert.match(await refusal(auth.signUp("sam@example.com", "short", true)), /at least 12 characters/);
  assert.match(await refusal(auth.signUp("not an email", PASSWORD, true)), /Enter your email address/);
  assert.equal(fake.calls.length, 0);
});

test("sign up signs in at once, with no code: the account is remembered on this device and the terms ticked are accepted", async () => {
  const { auth } = service();
  const signedIn = await auth.signUp(" Sam@Example.com ", PASSWORD, true);
  assert.equal(signedIn.step, null);
  assert.equal(signedIn.email, "sam@example.com");
  assert.equal(signedIn.terms, "accepted");
  assert.equal(signedIn.lastEmail, "sam@example.com");
  assert.equal(auth.signedIn(), true);
  assert.deepEqual(fake.operations(), ["SignUp", "InitiateAuth USER_SRP_AUTH", "Respond PASSWORD_VERIFIER", "ConfirmDevice"]);
  const confirmDevice = fake.calls.find((c) => c.operation === "ConfirmDevice")?.body;
  assert.equal(confirmDevice?.DeviceName, "OneProfile on macOS");
  // The checkbox's agreement, recorded with the backend once signed in.
  assert.deepEqual(fake.apiCalls, ["GET /me", `POST /terms {"version":"${TERMS_VERSION}"}`]);
  assert.equal(fake.users.get("sam@example.com")?.termsAccepted, TERMS_VERSION);
});

test("a friend's referral code typed at sign-up is checked first, and entered once the new account's terms are accepted", async () => {
  const entered: string[] = [];
  const { auth } = service({ referred: async (code) => entered.push(code) });
  assert.match(await refusal(auth.signUp("sam@example.com", PASSWORD, true, "K7Q2M9X0")), /A referral code is 8 letters and numbers/);
  assert.equal(fake.calls.length, 0, "no account made");
  await auth.signUp("sam@example.com", PASSWORD, true, " k7q2-m9xd ");
  assert.deepEqual(fake.apiCalls, ["GET /me", `POST /terms {"version":"${TERMS_VERSION}"}`]);
  assert.deepEqual(entered, ["K7Q2M9XD"]);
  // An account made with none enters none.
  await auth.signOut();
  await auth.signUp("jo@example.com", PASSWORD, true, "");
  assert.deepEqual(entered, ["K7Q2M9XD"]);
});

test("the password is sent nowhere: Cognito gets the SRP proof alone", async () => {
  const { auth } = service();
  await signedUp(auth);
  const signIn = fake.calls.filter((c) => c.operation === "InitiateAuth" || c.operation === "RespondToAuthChallenge");
  assert.ok(signIn.length >= 2);
  assert.ok(!JSON.stringify(signIn).includes(PASSWORD));
  // Only SignUp itself takes the password, as Cognito's API requires.
  assert.deepEqual(fake.calls.filter((c) => JSON.stringify(c.body).includes(PASSWORD)).map((c) => c.operation), ["SignUp"]);
});

test("auth.json holds the sign-in only sealed: no token, device secret or email in the clear", async () => {
  const { auth } = service();
  await signedUp(auth);
  const token = await auth.accessToken();
  const stored = readFileSync(file, "utf8");
  const parsed = JSON.parse(stored) as { format: number; pools: Record<string, string> };
  assert.equal(parsed.format, 1);
  assert.deepEqual(Object.keys(parsed.pools), [POOL_ID]);
  // The access token, the refresh token, the email, the password and the device's key (us-east-1_...): none of them.
  for (const secret of [token ?? "", "refresh-", "sam@example.com", PASSWORD, "us-east-1_"]) assert.ok(!stored.replace(POOL_ID, "").includes(secret), `no ${secret.slice(0, 12)} in auth.json`);
  if (process.platform !== "win32") assert.equal((await import("node:fs")).statSync(file).mode & 0o777, 0o600);
});

test("the access token is kept in memory and refreshed, bound to the device, before it expires", async () => {
  const clock = { now: Date.now() };
  const { auth } = service({ clock });
  await signedUp(auth);
  fake.calls.length = 0;
  const first = await auth.accessToken();
  assert.ok(first);
  assert.equal(await auth.accessToken(), first);
  assert.equal(fake.calls.length, 0, "no refresh while it has long to go");
  clock.now += 56 * 60_000;
  const second = await auth.accessToken();
  assert.notEqual(second, first);
  assert.deepEqual(fake.operations(), ["InitiateAuth REFRESH_TOKEN_AUTH"]);
  assert.match(String((fake.calls[0]?.body.AuthParameters as Record<string, string>).DEVICE_KEY), /^us-east-1_/);
  // Asked at once, it is refreshed once.
  clock.now += 56 * 60_000;
  fake.calls.length = 0;
  const [a, b] = await Promise.all([auth.accessToken(), auth.accessToken()]);
  assert.equal(a, b);
  assert.equal(fake.calls.length, 1);
});

test("another process sharing userData (a spool runner, a command-line run) uses the same sign-in, refreshing its own access token", async () => {
  const { auth } = service();
  await signedUp(auth);
  const runner = service().auth;
  assert.equal(runner.signedIn(), true);
  assert.equal(runner.view().email, "sam@example.com");
  fake.calls.length = 0;
  const token = await runner.accessToken();
  assert.ok(token);
  assert.deepEqual(fake.operations(), ["InitiateAuth REFRESH_TOKEN_AUTH"]);
  // Signed out in the app, the runner's next ask finds no sign-in.
  await auth.signOut();
  assert.equal(await runner.accessToken(), null);
  assert.equal(runner.signedIn(), false);
});

test("sign out revokes the refresh token and forgets the sign-in, keeping the device: the next sign-in proves itself as it", async () => {
  const { auth } = service();
  await signedUp(auth);
  const signedOut = await auth.signOut();
  assert.equal(signedOut.email, null);
  assert.equal(signedOut.notice, null);
  assert.equal(auth.signedIn(), false);
  assert.equal(await auth.accessToken(), null);
  assert.equal(fake.operations().at(-1), "RevokeToken");

  fake.calls.length = 0;
  const again = await auth.signIn("sam@example.com", PASSWORD);
  assert.equal(again.email, "sam@example.com");
  assert.deepEqual(fake.operations(), ["InitiateAuth USER_SRP_AUTH", "Respond PASSWORD_VERIFIER", "Respond DEVICE_SRP_AUTH", "Respond DEVICE_PASSWORD_VERIFIER"]);
  assert.equal(fake.users.get("sam@example.com")?.devices.size, 1, "the same device, not a new one");
});

test("signed out with Cognito out of reach, the sign-in is still forgotten here, and the user told", async () => {
  const { auth } = service();
  await signedUp(auth);
  const offline = service({ endpoint: "http://127.0.0.1:9/" }).auth;
  const view = await offline.signOut();
  assert.equal(view.email, null);
  assert.match(view.notice ?? "", /couldn't be reached to end the sign-in/);
  assert.equal(auth.signedIn(), false);
});

test("a wrong password, an unknown email, or no password: told in words, with nothing kept", async () => {
  const { auth } = service();
  fake.addUser("sam@example.com", PASSWORD);
  for (const [email, password] of [["sam@example.com", "Wrong-Password-1"], ["nobody@example.com", PASSWORD]] as const) {
    const message = await refusal(auth.signIn(email, password));
    assert.equal(message, "That email and password don't match an account.");
    assert.ok(!message.includes(password));
  }
  assert.equal(await refusal(auth.signIn("sam@example.com", "")), "Enter your password.");
  assert.equal(existsSync(file), false);
});

test("an email the backend refuses at sign-up is said in words, by the code its refusal names, and no account is made", async () => {
  const { auth } = service();
  assert.equal(await refusal(auth.signUp("sam@nomail.example", PASSWORD, true)), "That email's domain doesn't take email. Use an address you get email at.");
  assert.equal(fake.users.has("sam@nomail.example"), false);
  assert.equal(auth.signedIn(), false);
  for (const [message, words] of [
    ["PreSignUp failed with error [email_syntax] That isn't a valid email address..", "Enter a valid email address."],
    ["PreSignUp failed with error [email_no_domain] That email's domain doesn't exist..", "That email's domain doesn't exist. Check the address for a typo."],
    ["PreSignUp failed with error [email_unchecked] That email's domain couldn't be checked just now. Try again in a minute..", "That email couldn't be checked just now. Try again in a minute."],
    ["PreSignUp failed with error Task timed out after 5.00 seconds.", "That email can't be used for an account. Check it and try again."],
  ] as const) {
    fake.failNext = { type: "UserLambdaValidationException", message };
    assert.equal(await refusal(auth.signUp("sam@example.com", PASSWORD, true)), words);
  }
});

test("an account left unconfirmed from before sign-ups were confirmed at once is told to contact support", async () => {
  const { auth } = service();
  fake.addUser("old@example.com", PASSWORD, { status: "UNCONFIRMED" });
  assert.equal(await refusal(auth.signIn("old@example.com", PASSWORD)), "This account's sign-up was never finished. Contact support to finish it.");
  assert.equal(auth.view().step, null);
});

test("an account an administrator made chooses its own password at the first sign-in, then accepts the terms", async () => {
  const { auth } = service();
  fake.addUser("alex@example.com", "Temporary-Pass-1", { status: "FORCE_CHANGE_PASSWORD" });
  const asked = await auth.signIn("alex@example.com", "Temporary-Pass-1");
  assert.deepEqual(asked.step, { kind: "new-password", email: "alex@example.com" });
  assert.equal(asked.email, null);
  assert.match(await refusal(auth.setNewPassword("weak")), /at least 12 characters/);
  const signedIn = await auth.setNewPassword(NEW_PASSWORD);
  assert.equal(signedIn.email, "alex@example.com");
  assert.equal(signedIn.terms, "required");
  assert.deepEqual(fake.apiCalls, ["GET /me"]);
  const accepted = await auth.acceptTerms();
  assert.equal(accepted.terms, "accepted");
  assert.equal(fake.apiCalls.at(-1), `POST /terms {"version":"${TERMS_VERSION}"}`);
  await auth.signOut();
  assert.equal((await auth.signIn("alex@example.com", NEW_PASSWORD)).terms, "accepted");
});

test("an account that accepted the policy before site outcomes is told what changed as it is asked again, and agrees to them once it accepts", async () => {
  const { auth } = service();
  fake.addUser("sam@example.com", PASSWORD).termsAccepted = "2026-11";
  const asked = await auth.signIn("sam@example.com", PASSWORD);
  assert.deepEqual([asked.terms, asked.termsChanges], ["required", ["site-outcomes", "hard-pull", "welcome-offers"]], "each change since 2026-11, oldest first");
  assert.equal(auth.acceptedTerms(), null, "nothing is sent until the new version is accepted");
  const accepted = await auth.acceptTerms();
  assert.deepEqual([accepted.terms, accepted.termsChanges], ["accepted", undefined]);
  assert.equal(auth.acceptedTerms(), TERMS_VERSION);
  assert.ok(agreesToOutcomes(auth.acceptedTerms()));
  // A first acceptance says nothing changed: there is nothing it changed from.
  await auth.signOut();
  fake.addUser("alex@example.com", PASSWORD);
  const first = await auth.signIn("alex@example.com", PASSWORD);
  assert.deepEqual([first.terms, first.termsChanges], ["required", undefined]);
  // An account that accepted 2026-12 is told of Hard pull and Welcome offers: it agreed to site outcomes already.
  await auth.signOut();
  fake.addUser("kim@example.com", PASSWORD).termsAccepted = "2026-12";
  const hardPull = await auth.signIn("kim@example.com", PASSWORD);
  assert.deepEqual([hardPull.terms, hardPull.termsChanges], ["required", ["hard-pull", "welcome-offers"]]);
  assert.equal(auth.acceptedTerms(), null, "a version before the current one isn't the accepted terms");
  await auth.signOut();
  assert.equal(auth.acceptedTerms(), null);
});

test("an account with an authenticator app is asked its code on a new device, and not on a remembered one", async () => {
  const { auth } = service();
  fake.addUser("sam@example.com", PASSWORD, { mfa: true });
  const asked = await auth.signIn("sam@example.com", PASSWORD);
  assert.deepEqual(asked.step, { kind: "mfa", email: "sam@example.com" });
  assert.match(await refusal(auth.submitMfaCode("000000")), /That code isn't right/);
  // A wrong code ends Cognito's session: the sign-in starts again.
  const again = await auth.signIn("sam@example.com", PASSWORD);
  assert.equal(again.step?.kind, "mfa");
  assert.equal((await auth.submitMfaCode(MFA_CODE)).email, "sam@example.com");
  await auth.signOut();
  const remembered = await auth.signIn("sam@example.com", PASSWORD);
  assert.equal(remembered.email, "sam@example.com");
  assert.equal(remembered.step, null);
});

test("a forgotten password: a code emailed, then a new password, and signing in with it", async () => {
  const { auth } = service();
  fake.addUser("sam@example.com", PASSWORD);
  const sent = await auth.forgotPassword("sam@example.com");
  assert.deepEqual(sent.step, { kind: "reset-password", email: "sam@example.com", sentTo: "s***@e***" });
  assert.match(await refusal(auth.resetPassword("000000", NEW_PASSWORD)), /That code isn't right/);
  assert.match(await refusal(auth.resetPassword(RESET_CODE, "weak")), /at least 12 characters/);
  const reset = await auth.resetPassword(RESET_CODE, NEW_PASSWORD);
  assert.equal(reset.step, null);
  assert.equal(reset.notice, RESET_NOTICE);
  assert.match(RESET_NOTICE, /every computer signed in to your account is signed out/);
  assert.match(await refusal(auth.signIn("sam@example.com", PASSWORD)), /don't match/);
  assert.equal((await auth.signIn("sam@example.com", NEW_PASSWORD)).email, "sam@example.com");
});

test("a sign-in revoked elsewhere, or expired, ends here at its next refresh, and the sidebar is told", async () => {
  const clock = { now: Date.now() };
  const { auth } = service({ clock });
  await signedUp(auth);
  const told: AuthView[] = [];
  auth.onChange((view) => told.push(view));
  fake.revokeAll();
  clock.now += 2 * 3600_000;
  assert.equal(await auth.accessToken(), null);
  assert.equal(auth.signedIn(), false);
  assert.equal(told.length, 1);
  assert.equal(told[0]?.email, null);
  assert.equal(told[0]?.notice, "Your sign-in has ended. Sign in again.");
  assert.equal(told[0]?.lastEmail, "sam@example.com");
});

test("this computer removed from the account (an answer saying so) ends the sign-in here, saying why, and the sidebar is told", async () => {
  const { auth } = service();
  await signedUp(auth);
  const told: AuthView[] = [];
  auth.onChange((view) => told.push(view));
  auth.removedHere();
  assert.equal(auth.signedIn(), false);
  assert.deepEqual([told.length, told[0]?.email, told[0]?.notice, told[0]?.lastEmail], [1, null, REMOVED_NOTICE, "sam@example.com"]);
  assert.match(REMOVED_NOTICE, /removed from your OneProfile account/);
  // Signed out already, it is nothing more.
  auth.removedHere();
  assert.equal(told.length, 1);
});

test("a password reset elsewhere (an answer of 401 signed_out) ends the sign-in here, saying why", async () => {
  const { auth } = service();
  await signedUp(auth);
  const told: AuthView[] = [];
  auth.onChange((view) => told.push(view));
  auth.signedOutByReset();
  assert.equal(auth.signedIn(), false);
  assert.deepEqual([told.length, told[0]?.email, told[0]?.notice, told[0]?.lastEmail], [1, null, PASSWORD_RESET_NOTICE, "sam@example.com"]);
  auth.signedOutByReset();
  assert.equal(told.length, 1);
});

test("a device Cognito forgot (as removing a device will) can't refresh, and the next sign-in is a new device", async () => {
  const clock = { now: Date.now() };
  const { auth } = service({ clock });
  await signedUp(auth);
  fake.forgetDevices("sam@example.com");
  clock.now += 2 * 3600_000;
  assert.equal(await auth.accessToken(), null);
  fake.calls.length = 0;
  assert.equal((await auth.signIn("sam@example.com", PASSWORD)).email, "sam@example.com");
  assert.deepEqual(fake.operations(), ["InitiateAuth USER_SRP_AUTH", "InitiateAuth USER_SRP_AUTH", "Respond PASSWORD_VERIFIER", "ConfirmDevice"]);
});

test("Cognito out of reach, rate limiting, an expired code: each in words", async () => {
  const offline = service({ endpoint: "http://127.0.0.1:9/" }).auth;
  assert.equal(await refusal(offline.signIn("sam@example.com", PASSWORD)), "Can't reach the sign-in service. Check your internet connection and try again.");
  const { auth } = service();
  fake.failNext = { type: "TooManyRequestsException", message: "Too many requests" };
  assert.equal(await refusal(auth.signIn("sam@example.com", PASSWORD)), "Too many tries. Wait a few minutes, then try again.");
  fake.failNext = { type: "NotAuthorizedException", message: "Password attempts exceeded" };
  assert.equal(await refusal(auth.signIn("sam@example.com", PASSWORD)), "Too many tries. Wait a few minutes, then try again.");
  fake.addUser("sam@example.com", PASSWORD);
  await auth.forgotPassword("sam@example.com");
  fake.failNext = { type: "ExpiredCodeException", message: "Invalid code provided, please request a code again." };
  assert.equal(await refusal(auth.resetPassword(RESET_CODE, "Another-Passw0rd!")), "That code has expired. Send a new one.");
  fake.failNext = { type: "UsernameExistsException", message: "An account with the given email already exists." };
  assert.match(await refusal(auth.signUp("sam@example.com", PASSWORD, true)), /already an account with this email/);
});

test("a step's request without its step under way is refused, and Cancel ends a step", async () => {
  const { auth } = service();
  assert.match(await refusal(auth.resetPassword(RESET_CODE, "Another-Passw0rd!")), /That step is over/);
  assert.match(await refusal(auth.resendCode()), /no code to send again/);
  fake.addUser("sam@example.com", PASSWORD);
  await auth.forgotPassword("sam@example.com");
  assert.equal(auth.cancel().step, null);
  assert.match(await refusal(auth.resetPassword(RESET_CODE, "Another-Passw0rd!")), /That step is over/);
});

test("each build's user pool keeps its own sign-in in auth.json", async () => {
  const dev = service().auth;
  await signedUp(dev);
  const other = service({ pool: "us-east-1_OtherPool9" }).auth;
  assert.equal(other.signedIn(), false);
  assert.equal(other.view().email, null);
  fake.addUser("alex@example.com", PASSWORD);
  // The stand-in's pool name is fixed, so this other pool's sign-in fails its proof; its entry is never written over the dev pool's.
  await refusal(other.signIn("alex@example.com", PASSWORD));
  assert.equal(dev.signedIn(), true);
  assert.deepEqual(Object.keys((JSON.parse(readFileSync(file, "utf8")) as { pools: object }).pools), [POOL_ID]);
});

test("a sign-in sealed with another key, or a damaged auth.json, is no sign-in, and the next one writes it anew", async () => {
  const { auth } = service();
  writeFileSync(file, JSON.stringify({ format: 1, pools: { [POOL_ID]: randomBytes(64).toString("base64") } }));
  assert.equal(auth.signedIn(), false);
  writeFileSync(file, "{ not json");
  assert.equal(service().auth.signedIn(), false);
  await signedUp(service().auth);
  assert.equal(service().auth.signedIn(), true);
});

test("a build with no backend has no account to sign in to, and sends nothing", async () => {
  const auth = new AuthService({ config: { state: "unconfigured", environment: "prod", reason: "no prod backend is deployed yet" }, file, vault });
  assert.deepEqual(auth.view(), { available: false, email: null, step: null, terms: null, lastEmail: null, notice: null, emailChange: null });
  assert.equal(await auth.accessToken(), null);
  assert.match(await refusal(auth.signIn("sam@example.com", PASSWORD)), /no account service/);
  assert.equal(fake.calls.length, 0);
});

/** The next view `auth` tells its listeners of. */
const nextChange = (auth: AuthService) => new Promise<AuthView>((resolve) => auth.onChange(resolve));

test("signed in, the account is shown at once, and whether the terms are accepted told once the backend answers", async () => {
  const { auth } = service();
  await signedUp(auth);
  const app = service().auth;
  const told = nextChange(app);
  assert.equal(app.current().terms, "unknown");
  assert.equal((await told).terms, "accepted");
  assert.equal(app.current().terms, "accepted");
  // Asked once a sign-in: shown again, the card asks nothing more.
  const asked = fake.apiCalls.length;
  app.current();
  assert.equal(fake.apiCalls.length, asked);
});

test("a request refused for the terms (403 terms_required) asks for them again, and the sidebar is told what the backend says", async () => {
  const { auth } = service();
  await signedUp(auth);
  assert.equal(auth.current().terms, "accepted");
  // Newer terms came out since: the backend says this account accepted another version.
  const user = fake.users.get("sam@example.com");
  if (user) user.termsAccepted = "2026-01";
  const asked = fake.apiCalls.length;
  const told = nextChange(auth);
  auth.termsRefused();
  assert.equal((await told).terms, "required");
  assert.deepEqual(fake.apiCalls.slice(asked), ["GET /me"]);
});

test("with the backend out of reach the terms aren't known, and are asked again the next time", async () => {
  const { auth } = service();
  await signedUp(auth);
  const offline = "http://127.0.0.1:9";
  const config: BackendConfig = { state: "configured", environment: "dev", apiUrl: offline, region: "us-east-1", userPoolId: POOL_ID, userPoolClientId: "testclient" };
  const runner: AuthService = new AuthService({ config, file, vault, api: () => new ApiClient({ baseUrl: offline, token: () => runner.accessToken(), retries: 0 }), cognito: new Cognito({ region: "us-east-1", clientId: "testclient", endpoint: `${fake.url}/` }) });
  const told = nextChange(runner);
  runner.current();
  assert.equal((await told).terms, "unknown");
  const again = nextChange(runner);
  runner.current();
  assert.equal((await again).terms, "unknown");
});

test("the password typed again is proved by a sign-in of its own, as this computer's remembered device: its tokens aren't kept, and the sign-in here goes on", async () => {
  const { auth } = service();
  await signedUp(auth);
  const kept = await auth.accessToken();
  fake.calls.length = 0;
  const proof = await auth.confirmPassword(PASSWORD);
  assert.ok(proof !== "code");
  assert.notEqual(proof.accessToken, kept);
  assert.deepEqual(fake.operations(), ["InitiateAuth USER_SRP_AUTH", "Respond PASSWORD_VERIFIER", "Respond DEVICE_SRP_AUTH", "Respond DEVICE_PASSWORD_VERIFIER"]);
  assert.equal(fake.users.get("sam@example.com")?.devices.size, 1, "no new device");
  assert.equal(await auth.accessToken(), kept);
  assert.match(await refusal(auth.confirmPassword("Wrong-Horse-9-Battery")), /That password isn't right/);
  assert.match(await refusal(auth.confirmPassword("")), /Enter your password/);
  assert.equal(auth.signedIn(), true);
  await auth.signOut();
  assert.match(await refusal(auth.confirmPassword(PASSWORD)), /Sign in first/);
});

test("deleting the account: asked with the proof's token alone, then signed out here saying so, this computer's device of it forgotten", async () => {
  const { auth, api } = service();
  await signedUp(auth);
  const data = new AccountDataService(api, auth);
  assert.deepEqual(await data.download(), { userId: fake.users.get("sam@example.com")?.username, signIn: { email: "sam@example.com" } });
  fake.apiCalls.length = 0;
  assert.equal(await data.deleteAccount(PASSWORD), "deleted");
  assert.deepEqual(fake.apiCalls, ["DELETE /account"]);
  assert.equal(auth.signedIn(), false);
  assert.equal(auth.view().notice, DELETED_NOTICE);
  assert.equal(auth.view().lastEmail, null);
  // A new account of the same email signs in as a new device: the old one went with the account.
  await signedUp(auth);
  assert.ok(!fake.operations().slice(-4).includes("Respond DEVICE_SRP_AUTH"));
});

test("a deletion the backend refused: its proof's sign-in ended, the sign-in here goes on, and why is said", async () => {
  const { auth, api } = service();
  await signedUp(auth);
  const data = new AccountDataService(api, auth);
  fake.deleteFails = { status: 500, error: "internal_error" };
  assert.match(await refusal(data.deleteAccount(PASSWORD)), /Your account couldn't be deleted: the server had a problem/);
  assert.equal(fake.operations().at(-1), "RevokeToken");
  assert.equal(auth.signedIn(), true);
  fake.deleteFails = { status: 403, error: "owner_cannot_delete" };
  assert.match(await refusal(data.deleteAccount(PASSWORD)), /The owner's account can't be deleted from the app/);
  assert.match(await refusal(data.deleteAccount("Wrong-Horse-9-Battery")), /That password isn't right/);
  assert.equal(fake.users.has("sam@example.com"), true);
});

test("an account deleted on another computer (an answer of 401 account_deleted) ends the sign-in here, saying so", async () => {
  const { auth } = service();
  await signedUp(auth);
  const told: AuthView[] = [];
  auth.onChange((view) => told.push(view));
  auth.accountDeleted();
  assert.equal(auth.signedIn(), false);
  assert.deepEqual([told.length, told[0]?.email, told[0]?.notice], [1, null, DELETED_ELSEWHERE_NOTICE]);
});

test("changing the email: the password proved by a sign-in of its own, the code emailed to the new address alone, and once entered the sign-in goes on with the new email", async () => {
  const clock = { now: Date.now() };
  const { auth } = service({ clock });
  await signedUp(auth);
  fake.calls.length = 0;
  fake.apiCalls.length = 0;
  const sent = await auth.startEmailChange(" New@Example.com ", PASSWORD);
  assert.deepEqual(sent.emailChange, { kind: "code", email: "new@example.com", sentTo: "n***@e***" });
  assert.equal(sent.email, "sam@example.com", "the email is as it was until the code is entered");
  assert.deepEqual(fake.operations(), ["InitiateAuth USER_SRP_AUTH", "Respond PASSWORD_VERIFIER", "Respond DEVICE_SRP_AUTH", "Respond DEVICE_PASSWORD_VERIFIER"], "the password proved as this computer's remembered device");
  assert.deepEqual(fake.apiCalls, ['POST /account/email {"email":"new@example.com"}']);
  assert.deepEqual(fake.emailed.map((e) => e.to), ["new@example.com"], "nothing to the old address");

  const changed = await auth.confirmEmailChange(` ${fake.emailed[0]!.code.slice(0, 3)} ${fake.emailed[0]!.code.slice(3)} `);
  assert.equal(changed.email, "new@example.com");
  assert.equal(changed.emailChange, null);
  assert.equal(changed.lastEmail, "new@example.com");
  assert.equal(changed.notice, "Your email is now new@example.com. Sign in with it from now on.");
  assert.deepEqual(fake.billingEmails, ["new@example.com"]);
  assert.equal(fake.operations().at(-1), "RevokeToken", "the proof's sign-in ended");
  assert.equal(auth.signedIn(), true);
  // Still signed in: the refresh is bound to this computer's device, kept under the new email.
  clock.now += 56 * 60_000;
  fake.calls.length = 0;
  assert.ok(await auth.accessToken());
  assert.deepEqual(fake.operations(), ["InitiateAuth REFRESH_TOKEN_AUTH"]);
  assert.match(String((fake.calls[0]?.body.AuthParameters as Record<string, string>).DEVICE_KEY), /^us-east-1_/);
  // Signed out and in again with the new email, as the remembered device; the old email is no account's.
  await auth.signOut();
  fake.calls.length = 0;
  await auth.signIn("new@example.com", PASSWORD);
  assert.deepEqual(fake.operations(), ["InitiateAuth USER_SRP_AUTH", "Respond PASSWORD_VERIFIER", "Respond DEVICE_SRP_AUTH", "Respond DEVICE_PASSWORD_VERIFIER"]);
  await auth.signOut();
  assert.match(await refusal(auth.signIn("sam@example.com", PASSWORD)), /That email and password don't match an account/);
});

test("changing the email: a wrong password, the same address, another account's, or no address are refused in words, and nothing is emailed", async () => {
  const { auth } = service();
  fake.addUser("taken@example.com", PASSWORD);
  await signedUp(auth);
  assert.match(await refusal(auth.startEmailChange("new@example.com", "Wrong-Horse-9-Battery")), /That password isn't right/);
  assert.match(await refusal(auth.startEmailChange("Sam@Example.com", PASSWORD)), /That's your email already/);
  assert.match(await refusal(auth.startEmailChange("taken@example.com", PASSWORD)), /Another OneProfile account has that email/);
  assert.match(await refusal(auth.startEmailChange("not an email", PASSWORD)), /Enter your email address/);
  assert.match(await refusal(auth.confirmEmailChange("123456")), /There's no change of email waiting for a code/);
  assert.deepEqual(fake.emailed, []);
  assert.equal(auth.view().emailChange, null);
  assert.equal(auth.view().email, "sam@example.com");
  // Each refused proof's sign-in ended.
  assert.equal(fake.operations().filter((op) => op === "RevokeToken").length, 1);
});

test("changing the email: a code sent again replaces the last, with the proof while it's fresh and the password again once it isn't; a wrong code is said; Cancel keeps the email", async () => {
  const clock = { now: Date.now() };
  const { auth } = service({ clock });
  await signedUp(auth);
  await auth.startEmailChange("new@example.com", PASSWORD);
  const again = await auth.resendEmailCode();
  assert.equal(again.emailChange?.kind, "code");
  assert.deepEqual(fake.emailed.map((e) => e.to), ["new@example.com", "new@example.com"]);
  assert.match(await refusal(auth.confirmEmailChange(fake.emailed[0]!.code)), /That code isn't right. Check the latest email we sent/);
  assert.match(await refusal(auth.confirmEmailChange("12")), /Enter the 6-digit code/);
  // Minutes later the proof is too old to send another: the password is asked again, the address kept.
  clock.now += 5 * 60_000;
  const stale = await auth.resendEmailCode();
  assert.deepEqual(stale.emailChange, { kind: "password", email: "new@example.com" });
  assert.equal(fake.emailed.length, 2);
  // The code already emailed still works meanwhile.
  const changed = await auth.confirmEmailChange(fake.emailed[1]!.code);
  assert.equal(changed.email, "new@example.com");

  await auth.startEmailChange("third@example.com", PASSWORD);
  const cancelled = await auth.cancelEmailChange();
  assert.equal(cancelled.emailChange, null);
  assert.equal(cancelled.email, "new@example.com");
  assert.equal(fake.users.get("new@example.com")?.email, "new@example.com", "the account's email as it was");
  assert.equal(fake.operations().at(-1), "RevokeToken", "the change's proof ended");
  assert.match(await refusal(auth.resendEmailCode()), /There's no code to send again/);
});

test("changing the email: a sign-in proved too long ago is asked again with the password", async () => {
  const { auth } = service();
  await signedUp(auth);
  await auth.startEmailChange("new@example.com", PASSWORD);
  fake.recentSignInMs = -1;
  const asked = await auth.resendEmailCode();
  assert.deepEqual(asked.emailChange, { kind: "password", email: "new@example.com" });
  assert.equal(fake.emailed.length, 1);
});

test("changing the email with Stripe not answering: the change is made, and the Stripe customer's email set at the next sign-in check", async () => {
  const { auth } = service();
  await signedUp(auth);
  await auth.startEmailChange("new@example.com", PASSWORD);
  fake.billingDown = true;
  await auth.confirmEmailChange(fake.emailed[0]!.code);
  assert.equal(auth.view().email, "new@example.com");
  assert.deepEqual(fake.billingEmails, []);
  fake.billingDown = false;
  /** Waits for `done`, as a request the service makes on its own finishes. */
  const until = async (done: () => boolean) => {
    for (let waited = 0; !done(); waited += 10) {
      if (waited > 5000) assert.fail("it never happened");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  };
  // The app started again: its first sign-in check asks once.
  const restarted = service().auth;
  restarted.current();
  await until(() => fake.billingEmails.length === 1);
  assert.deepEqual(fake.billingEmails, ["new@example.com"]);
  await until(() => !restarted.view().emailChange && restarted.view().terms !== "unknown");
  // Done, never asked again.
  fake.apiCalls.length = 0;
  const later = service().auth;
  later.current();
  await until(() => later.view().terms !== "unknown");
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(fake.apiCalls, ["GET /me"]);
  assert.deepEqual(fake.billingEmails, ["new@example.com"]);
});

test("the email changed on another computer is learned at the next refresh, from the ID token, and this computer's device kept under it", async () => {
  const clock = { now: Date.now() };
  const { auth } = service({ clock });
  await signedUp(auth);
  // Another computer: its own userData, the same account.
  const other = service({ file: path.join(dir, "other-auth.json") }).auth;
  await other.signIn("sam@example.com", PASSWORD);
  await other.startEmailChange("new@example.com", PASSWORD);
  await other.confirmEmailChange(fake.emailed[0]!.code);
  const told: AuthView[] = [];
  auth.onChange((view) => told.push(view));
  clock.now += 56 * 60_000;
  assert.ok(await auth.accessToken());
  assert.equal(auth.view().email, "new@example.com");
  assert.equal(told.at(-1)?.email, "new@example.com");
  await auth.signOut();
  fake.calls.length = 0;
  await auth.signIn("new@example.com", PASSWORD);
  assert.ok(fake.operations().includes("Respond DEVICE_SRP_AUTH"), "the remembered device, under the new email");
});

test("the email changed while signed out here (an administrator's change, or on another computer): signing in with the new one is this computer's remembered device still, found by the account's user id, and kept under the new email", async () => {
  const { auth } = service();
  await signedUp(auth);
  await auth.signOut();
  // As an administrator's change does: the account's email is another, verified, at once.
  const user = fake.users.get("sam@example.com")!;
  fake.users.delete("sam@example.com");
  user.email = "new@example.com";
  fake.users.set("new@example.com", user);
  assert.equal(auth.view().lastEmail, "sam@example.com");
  fake.calls.length = 0;
  const signedIn = await auth.signIn("new@example.com", PASSWORD);
  assert.equal(signedIn.email, "new@example.com");
  assert.deepEqual(fake.operations(), ["InitiateAuth USER_SRP_AUTH", "Respond PASSWORD_VERIFIER", "Respond DEVICE_SRP_AUTH", "Respond DEVICE_PASSWORD_VERIFIER"], "no new device");
  assert.equal(user.devices.size, 1);
  // The old email is no account's now, and says so as any unknown one does.
  await auth.signOut();
  assert.match(await refusal(auth.signIn("sam@example.com", PASSWORD)), /That email and password don't match an account/);
  fake.calls.length = 0;
  await auth.signIn("new@example.com", PASSWORD);
  assert.ok(!fake.operations().includes("ConfirmDevice"));
});
