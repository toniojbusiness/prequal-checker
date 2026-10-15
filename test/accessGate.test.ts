// The gate the app opens through (src/main/api/accessGate.ts): shut signed out; open once GET /me
// lets the account in, and for a day after on that answer, kept on disk for every process of the
// installation; shut at once by an answer that doesn't; past the day, asked again, and shut while
// the backend can't be reached; a new account's trial shown once first; a trial whose sign-ups are
// used shut once nothing runs; another account's answer never opens it.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { AccessGate, OFFLINE_GRACE_MS, UNREACHABLE } from "../src/main/api/accessGate";
import type { BackendConfig } from "../src/main/api/config";
import { UNKNOWN_PLAN } from "../src/main/api/subscriptionService";
import type { AuthView, GateView, PlanView } from "../src/shared/types";

const vault = { encrypt: (text: string) => Buffer.from(`enc:${text}`), decrypt: (data: Buffer) => data.toString().replace(/^enc:/, "") };
const config: BackendConfig = { state: "configured", environment: "dev", apiUrl: "https://api.example.com", region: "us-east-1", userPoolId: "us-east-1_Pool1", userPoolClientId: "client" };

const TRIAL: PlanView = { ...UNKNOWN_PLAN, state: "TRIAL", plan: "pro", allowed: true, reason: "trial" };
const ENDED: PlanView = { ...UNKNOWN_PLAN, state: "EXPIRED", allowed: false, reason: "trial_ended" };
const TERMS: PlanView = { ...UNKNOWN_PLAN, state: "TRIAL", allowed: false, reason: "terms_required" };

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A process of the installation: its sign-in, its GET /me (answering `answers`, or failing), and its clock. */
function processOf(file: string, shared: { userId: string | null; madeHere?: boolean; busy?: boolean; clock: { now: number }; answer: PlanView | "offline"; asked: number }) {
  const authListeners: Array<(view: AuthView) => void> = [];
  const answerListeners: Array<(view: PlanView, userId: string) => void> = [];
  const gate = new AccessGate({
    auth: { signedIn: () => !!shared.userId, userId: () => shared.userId, signedUpHere: () => !!shared.madeHere, onChange: (listener) => authListeners.push(listener) },
    subscription: {
      current: async () => {
        shared.asked++;
        if (shared.answer === "offline") throw new Error("offline");
        for (const listener of answerListeners) listener(shared.answer, shared.userId ?? "");
        return shared.answer;
      },
      onAnswer: (listener) => answerListeners.push(listener),
    },
    config,
    file,
    vault,
    now: () => shared.clock.now,
    busy: () => !!shared.busy,
    schedule: () => ({ cancel: () => undefined }),
  });
  const seen: GateView[] = [];
  gate.onChange((view) => seen.push(view));
  return { gate, seen, signedInOrOut: () => gate.authChanged() };
}

function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), "pq-gate-test-"));
  dirs.push(dir);
  const file = path.join(dir, "access-check.bin");
  const shared = { userId: null as string | null, madeHere: false, busy: false, clock: { now: Date.parse("2026-10-14T12:00:00Z") }, answer: TRIAL as PlanView | "offline", asked: 0 };
  return { file, shared, open: () => processOf(file, shared) };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

test("signed out, it is shut, and nothing is asked", async () => {
  const { shared, open } = setup();
  const { gate } = open();
  assert.equal(gate.view().state, "signed-out");
  assert.equal(gate.isOpen(), false);
  assert.equal(gate.account(), null);
  assert.equal((await gate.check()).state, "signed-out");
  assert.equal(shared.asked, 0);
});

test("signed in, it opens once GET /me lets the account in, and every process of the installation opens on that answer for a day", async () => {
  const { file, shared, open } = setup();
  shared.userId = "user-a";
  const app = open();
  assert.equal(app.gate.view().state, "checking");
  assert.equal(app.gate.view().problem, null);
  assert.equal((await app.gate.check()).state, "open");
  assert.equal(app.gate.account(), "user-a");
  assert.ok(existsSync(file), "the answer kept for the installation");
  // A command-line run, offline: it opens on the app's answer without asking.
  shared.answer = "offline";
  const cli = open();
  assert.equal(cli.gate.view().state, "open");
  assert.equal((await cli.gate.check(true)).state, "open");
  assert.equal(shared.asked, 1, "nothing asked within the day");
  // Asked anyway (the app's own check), offline: still open, saying so.
  const view = await cli.gate.check();
  assert.deepEqual(view, { state: "open", offline: true, problem: null });
  // Past the day, offline: shut, saying why.
  shared.clock.now += OFFLINE_GRACE_MS + 1000;
  assert.equal(cli.gate.view().state, "checking");
  assert.deepEqual(await cli.gate.check(true), { state: "checking", offline: false, problem: UNREACHABLE });
  // Back online: open again, for another day.
  shared.answer = TRIAL;
  assert.equal((await cli.gate.check(true)).state, "open");
  assert.equal(open().gate.view().state, "open");
});

test("the plan's limit on profiles is the last answer's, kept with the day for a restart offline, and none once the day is over or signed out", async () => {
  const { shared, open } = setup();
  shared.userId = "user-a";
  shared.answer = { ...TRIAL, state: "TESTER", role: "tester", reason: "tester", maxProfiles: 2 };
  const app = open();
  assert.deepEqual(app.gate.profileLimit(), { max: null, trial: false, run: false }, "nothing known yet");
  await app.gate.check();
  assert.deepEqual(app.gate.profileLimit(), { max: 2, trial: false, run: false });
  // A restart offline, within the day: the limit kept with the answer.
  shared.answer = "offline";
  const restarted = open();
  assert.deepEqual(restarted.gate.profileLimit(), { max: 2, trial: false, run: false });
  shared.clock.now += OFFLINE_GRACE_MS + 1000;
  assert.deepEqual(restarted.gate.profileLimit(), { max: null, trial: false, run: false }, "past the day, the gate is shut: nothing kept counts");
  // The trial's one person, and Run's any number.
  shared.answer = { ...TRIAL, maxProfiles: 1 };
  await app.gate.check();
  assert.deepEqual(app.gate.profileLimit(), { max: 1, trial: true, run: false });
  shared.answer = { ...TRIAL, state: "ACTIVE", plan: "run", reason: "subscription_active", maxProfiles: null };
  await app.gate.check();
  assert.deepEqual(app.gate.profileLimit(), { max: null, trial: false, run: true });
  shared.userId = null;
  app.signedInOrOut();
  assert.deepEqual(app.gate.profileLimit(), { max: null, trial: false, run: false });
});

test("an answer that doesn't let the account in shuts it at once, and forgets the day kept", async () => {
  const { file, shared, open } = setup();
  shared.userId = "user-a";
  const app = open();
  await app.gate.check();
  assert.equal(app.gate.view().state, "open");
  shared.answer = ENDED;
  assert.equal((await app.gate.check()).state, "plan");
  assert.ok(!existsSync(file));
  assert.equal(open().gate.view().state, "checking", "a restart offline doesn't open on the day before");
  shared.answer = TERMS;
  assert.equal((await app.gate.check()).state, "terms");
  assert.ok(app.seen.some((view) => view.state === "plan"), "told of each change");
});

test("another account's answer never opens it, kept or answered", async () => {
  const { shared, open } = setup();
  shared.userId = "user-a";
  const app = open();
  await app.gate.check();
  shared.answer = "offline";
  shared.userId = "user-b";
  app.signedInOrOut();
  assert.equal(app.gate.view().state, "checking");
  assert.equal(open().gate.view().state, "checking", "the day kept was user-a's");
  await tick();
  assert.deepEqual(app.gate.view(), { state: "checking", offline: false, problem: UNREACHABLE });
  shared.userId = null;
  app.signedInOrOut();
  assert.equal(app.gate.view().state, "signed-out");
});

test("a new account made here sees its trial once first; going on opens the app", async () => {
  const { shared, open } = setup();
  shared.userId = "user-a";
  shared.madeHere = true;
  const app = open();
  assert.equal((await app.gate.check()).state, "welcome");
  assert.equal(app.gate.isOpen(), false);
  assert.equal(app.gate.continue().state, "open");
  assert.equal((await app.gate.check()).state, "open");
});

test("a trial whose sign-ups are all used shows the plan choice, but not while a site runs: its last sign-ups finish first", async () => {
  const { shared, open } = setup();
  shared.userId = "user-a";
  shared.answer = { ...TRIAL, trialSignupsLeft: 1, trialSignups: 30 };
  const app = open();
  assert.equal((await app.gate.check()).state, "open");
  shared.busy = true;
  shared.answer = { ...TRIAL, trialSignupsLeft: 0, trialSignups: 30 };
  assert.equal((await app.gate.check()).state, "open", "the 30th sign-up is running");
  shared.busy = false;
  assert.equal((await app.gate.check()).state, "plan");
  assert.equal(app.gate.isOpen(), false);
});

test("a clock set back past the answer kept doesn't stretch the day", async () => {
  const { shared, open } = setup();
  shared.userId = "user-a";
  await open().gate.check();
  shared.clock.now -= 60 * 60_000;
  assert.equal(open().gate.view().state, "checking");
});
