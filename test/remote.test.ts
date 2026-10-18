// Remote control from a paired phone (src/main/phone/remote.ts), with the backend, the relay and the
// app stood in for, and the phone's side played with the same crypto the phone app uses: a pairing
// whose proofs hold or don't; the state a watching phone is told, sealed; its commands acted on
// once, each as the app's own; remote control off; what a run waits on, answered from the phone;
// notifications; and pairs undone from either side.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { PhoneService } from "../src/main/api/phoneService";
import { type HostSnapshot, REMOTE_OFF, RemoteControl, type RemoteHost } from "../src/main/phone/remote";
import { PhoneStore } from "../src/main/phone/store";
import { boxKey, codeKey, computerProofOf, newPairingKeys, open, pairKeysOf, phoneProofOf, proofHolds, proofOf, readPairingCode, seal } from "../src/shared/phoneCrypto";
import type { RelayFrame, RelayOptions } from "../src/shared/relayClient";
import type { PhoneView } from "../src/shared/types";

const vault = { encrypt: (text: string) => Buffer.from(`sealed:${text}`), decrypt: (data: Buffer) => data.toString().replace(/^sealed:/, "") };
const ACCOUNT = "0c000000-0000-4000-8000-00000000000c";
const until = async (check: () => boolean, what: string) => {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(check(), what);
};

const SNAPSHOT: HostSnapshot = {
  blocked: null,
  profiles: [{ id: "p1", name: "Sam" }],
  profile: "p1",
  choices: [{ scope: "everything", title: "Everything" }, { scope: "signup", title: "Sign-ups" }],
  maxParallel: 6,
  running: null,
  schedule: null,
  lastRun: { summary: "Sign-ups: 1 done of 1.", endedAt: "2026-10-18T12:00:00Z" },
  results: [{ site: "Acme", kind: "signup", outcome: "Account created", tone: "good", at: "2026-10-18T12:00:00Z" }],
  questions: [],
};

/** The backend in memory: the offer, the pairs, and what was sent each pair. */
function backend() {
  let offer: { pairId: string; key: string; proof: string; phone: null | { key: string; proof: string; label: string; platform: string; answeredAt: string } } | null = null;
  const pairs = new Map<string, { online: boolean }>();
  const sent: Array<{ pairId: string; box: string }> = [];
  const calls: string[] = [];
  const service = {
    async offer(start: { pairId: string; key: string; proof: string }) {
      calls.push("offer");
      offer = { ...start, phone: null };
      return { pairId: start.pairId, expiresAt: "2026-10-18T12:10:00Z" };
    },
    async pairing() {
      return offer ? { pairId: offer.pairId, expiresAt: "2026-10-18T12:10:00Z", phone: offer.phone } : null;
    },
    async cancel() {
      calls.push("cancel");
      offer = null;
    },
    async finish(pairId: string) {
      calls.push(`finish ${pairId}`);
      offer = null;
      pairs.set(pairId, { online: false });
    },
    async pairs() {
      return { pairs: [...pairs].map(([pairId, p]) => ({ pairId, phone: { label: "iPhone", platform: "ios" }, pairedAt: "2026-10-18T12:00:00Z", online: p.online })), max: 5 };
    },
    async unpair(pairId: string) {
      calls.push(`unpair ${pairId}`);
      pairs.delete(pairId);
    },
    async ticket() {
      return pairs.size ? "wss://relay.example/live?ticket=t" : null;
    },
    async send(pairId: string, box: string) {
      sent.push({ pairId, box });
      return 1;
    },
  };
  return { service: service as unknown as PhoneService, pairs, sent, calls, offer: () => offer, answer: (phone: NonNullable<NonNullable<typeof offer>["phone"]>) => void (offer!.phone = phone) };
}

function setUp(snapshot: HostSnapshot = SNAPSHOT) {
  const b = backend();
  const store = new PhoneStore(mkdtempSync(path.join(tmpdir(), "pq-phone-")), vault);
  let relayOptions!: RelayOptions;
  const relay = { started: 0, stopped: 0, start: () => void relay.started++, stop: () => void relay.stopped++, restart: () => void relay.started++, connected: () => true };
  const asked: string[] = [];
  const views: PhoneView[] = [];
  const pushes: Array<{ endpoint: string; message: Record<string, unknown> }> = [];
  let pushAnswer: "sent" | "gone" = "sent";
  const host: RemoteHost = {
    account: () => ACCOUNT,
    phoneUrl: () => "https://d.example.net/phone/",
    computer: async () => ({ label: "SAMS-MAC", platform: "darwin" }),
    snapshot: async () => snapshot,
    plan: async (profileId, scope) => ({ scope, profileId, count: 12, done: 3, test: false }),
    start: async (start) => {
      asked.push(`start ${JSON.stringify(start)}`);
      if (start.count === 999) throw new Error("The list of sites changed. Click YOLO again.");
    },
    scheduleNow: async () => void asked.push("scheduleNow"),
    stop: () => void asked.push("stop"),
    question: async (site, question, answer) => void asked.push(`question ${site} ${question} ${answer}`),
    show: (view) => void views.push(view),
    log: () => undefined,
  };
  const make = () =>
    new RemoteControl({
      phone: () => b.service,
      store,
      host,
      relay: (options) => ((relayOptions = options), relay),
      push: async (subscription, message) => {
        pushes.push({ endpoint: subscription.endpoint, message });
        return pushAnswer;
      },
      pollMs: 1,
      settleMs: 1,
    });
  const remote = make();
  remote.follow();
  /** The app quit and opened again: a new RemoteControl over what this computer kept, listening in the old one's place. */
  const restart = () => {
    const again = make();
    again.follow();
    return again;
  };
  return { b, store, remote, relay, asked, views, pushes, restart, gone: () => (pushAnswer = "gone"), frame: (frame: RelayFrame) => relayOptions.onFrame(frame) };
}

/** The phone's side of a pairing: reads the offer, checks its proof with the code `typed`, answers; its keys once the computer finished. */
async function phoneAnswers(b: ReturnType<typeof backend>, typed: string) {
  const offer = b.offer()!;
  const code = readPairingCode(typed)!;
  const key = await codeKey(code, offer.pairId);
  const holds = await proofHolds(key, computerProofOf(offer.pairId, offer.key), offer.proof);
  const mine = await newPairingKeys();
  b.answer({ key: mine.publicKey, proof: await proofOf(key, phoneProofOf(offer.pairId, offer.key, mine.publicKey)), label: "iPhone", platform: "ios", answeredAt: "2026-10-18T12:00:00Z" });
  const keys = await pairKeysOf(mine, offer.key, offer.pairId, key, offer.key, mine.publicKey);
  return { holds, pairId: offer.pairId, keys: { c2p: await boxKey(keys.c2p), p2c: await boxKey(keys.p2c) } };
}

/** A computer and a phone paired, and the phone watching. */
async function paired(snapshot?: HostSnapshot) {
  const t = setUp(snapshot);
  const view = await t.remote.pair();
  const phone = await phoneAnswers(t.b, view.pairing!.code);
  await until(() => t.remote.view().pairing?.phase === "paired", "paired");
  t.frame({ type: "presence", pairId: phone.pairId, side: "phone", online: true });
  /** The phone sends `command`; resolves once the computer answered it. */
  /** The phone sends `command`: resolves with the computer's answer to it (the state, to a hello; the plan, to a plan; else its done). */
  const say = async (command: Record<string, unknown> & { t: string }, at = Date.now()) => {
    const before = t.b.sent.length;
    const box = await seal(phone.keys.p2c, phone.pairId, "p2c", command, at);
    t.frame({ type: "box", pairId: phone.pairId, box });
    const wanted = command.t === "hello" ? "state" : command.t === "plan" ? "plan" : "done";
    for (let i = 0; i < 200; i++) {
      for (const { box: sent } of t.b.sent.slice(before)) {
        const message = await open(phone.keys.c2p, phone.pairId, "c2p", sent);
        if (message?.t === wanted) return message;
      }
      await new Promise((r) => setTimeout(r, 5));
    }
    assert.fail(`no ${wanted} for ${command.t}`);
  };
  return { ...t, phone, say };
}

test("a pairing: the code and the phone app's address as a QR code, the phone's proof checked, and the pair kept with the same keys", async () => {
  const t = setUp();
  const view = await t.remote.pair();
  assert.match(view.pairing!.code, /^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
  assert.equal(view.pairing!.url, `https://d.example.net/phone/#pair=${view.pairing!.code.replace("-", "")}`);
  assert.ok(view.pairing!.qr.path.startsWith("M") && view.pairing!.qr.size > 21);
  assert.equal(view.pairing!.phase, "waiting");
  const phone = await phoneAnswers(t.b, view.pairing!.code.toLowerCase());
  assert.ok(phone.holds, "the computer's proof holds for the code shown");
  await until(() => t.remote.view().pairing?.phase === "paired", "paired");
  assert.deepEqual(t.b.calls, ["offer", `finish ${phone.pairId}`]);
  const kept = t.store.load(ACCOUNT);
  assert.equal(kept.pairs.length, 1);
  assert.equal(kept.pairs[0]!.phone.label, "iPhone");
  // The computer's c2p key is the phone's: what it seals, the phone opens.
  const box = await seal(await boxKey(kept.pairs[0]!.keys.c2p), phone.pairId, "c2p", { t: "x" });
  assert.equal((await open(phone.keys.c2p, phone.pairId, "c2p", box))?.t, "x");
  assert.equal(t.relay.started, 1, "it listens once a phone is paired");
});

test("a phone that typed another code isn't paired, and the offer is withdrawn", async () => {
  const t = setUp();
  await t.remote.pair();
  const phone = await phoneAnswers(t.b, "00000000");
  assert.equal(phone.holds, false, "the phone sees the code is wrong itself");
  await until(() => t.remote.view().pairing?.phase === "failed", "failed");
  assert.match(t.remote.view().pairing!.message!, /didn't match/);
  assert.deepEqual(t.b.calls, ["offer", "cancel"]);
  assert.equal(t.store.load(ACCOUNT).pairs.length, 0);
});

test("a watching phone's hello is answered with the state, sealed, with its notifications' key", async () => {
  const t = await paired();
  const state = await t.say({ t: "hello" });
  assert.equal(state?.t, "state");
  assert.deepEqual((state as Record<string, unknown>).computer, { label: "SAMS-MAC", platform: "darwin" });
  assert.equal((state as Record<string, unknown>).remote, true);
  assert.deepEqual((state as Record<string, unknown>).results, SNAPSHOT.results);
  const push = (state as Record<string, unknown>).push as { on: boolean; key: string };
  assert.equal(push.on, false);
  assert.match(push.key, /^[A-Za-z0-9_-]{87}$/);
  // The relay carried a box: nothing of it readable without the pair's key.
  assert.ok(!t.b.sent.at(-1)!.box.includes("SAMS-MAC"));
});

test("its commands are the app's: a plan, a start (an error said in words), the schedule now, a stop", async () => {
  const t = await paired();
  const plan = await t.say({ t: "plan", profileId: "p1", scope: "everything" });
  assert.deepEqual(plan?.plan, { scope: "everything", profileId: "p1", count: 12, done: 3, test: false });
  const started = await t.say({ t: "start", profileId: "p1", scope: "everything", count: 12, parallel: 2 });
  assert.deepEqual([started?.t, started?.ok], ["done", true]);
  const refused = await t.say({ t: "start", profileId: "p1", scope: "signup", count: 999, parallel: 1 });
  assert.deepEqual([refused?.ok, refused?.error], [false, "The list of sites changed. Click YOLO again."]);
  await t.say({ t: "scheduleNow" });
  await t.say({ t: "stop" });
  assert.deepEqual(t.asked, [`start {"t":"start","profileId":"p1","scope":"everything","count":12,"parallel":2}`, `start {"t":"start","profileId":"p1","scope":"signup","count":999,"parallel":1}`, "scheduleNow", "stop"]);
  // Not a command: told so, nothing done.
  const odd = await t.say({ t: "format-disk" });
  assert.equal(odd?.ok, false);
  const bad = await t.say({ t: "start", profileId: "p1", scope: "everything", count: -1, parallel: 2 });
  assert.equal(bad?.ok, false);
  assert.equal(t.asked.length, 4);
});

test("a command is acted on once, and an old one not at all", async () => {
  const t = await paired();
  const box = await seal(t.phone.keys.p2c, t.phone.pairId, "p2c", { t: "stop" });
  t.frame({ type: "box", pairId: t.phone.pairId, box });
  await until(() => t.asked.length === 1, "stopped once");
  t.frame({ type: "box", pairId: t.phone.pairId, box });
  const old = await seal(t.phone.keys.p2c, t.phone.pairId, "p2c", { t: "stop" }, Date.now() - 11 * 60_000);
  t.frame({ type: "box", pairId: t.phone.pairId, box: old });
  // Sealed with the other direction's key: what the computer sent, sent back.
  const back = await seal(t.phone.keys.c2p, t.phone.pairId, "c2p", { t: "stop" });
  t.frame({ type: "box", pairId: t.phone.pairId, box: back });
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(t.asked, ["stop"]);
});

test("a command relayed again after the app restarts is refused too, and a new one taken", async () => {
  const t = await paired();
  const box = await seal(t.phone.keys.p2c, t.phone.pairId, "p2c", { t: "scheduleNow" });
  t.frame({ type: "box", pairId: t.phone.pairId, box });
  await until(() => t.asked.length === 1, "run once");
  t.restart();
  t.frame({ type: "box", pairId: t.phone.pairId, box });
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(t.asked, ["scheduleNow"], "the same box, after a restart: refused");
  t.frame({ type: "box", pairId: t.phone.pairId, box: await seal(t.phone.keys.p2c, t.phone.pairId, "p2c", { t: "stop" }) });
  await until(() => t.asked.length === 2, "a new command taken");
  assert.deepEqual(t.asked, ["scheduleNow", "stop"]);
});

test("remote control off: the phone is told only that, and its commands are refused", async () => {
  const t = await paired();
  t.remote.setRemote(false);
  const state = (await t.say({ t: "hello" })) as Record<string, unknown>;
  assert.equal(state.remote, false);
  assert.equal(state.blocked, REMOTE_OFF);
  assert.deepEqual([state.profiles, state.results, state.running], [[], [], null]);
  const refused = await t.say({ t: "start", profileId: "p1", scope: "signup", count: 3, parallel: 1 });
  assert.deepEqual([refused?.ok, refused?.error], [false, REMOTE_OFF]);
  assert.deepEqual(t.asked, []);
  assert.equal(t.store.load(ACCOUNT).remote, false, "kept across restarts");
  t.remote.setRemote(true);
  assert.equal(((await t.say({ t: "hello" })) as Record<string, unknown>).remote, true);
});

test("what a run waits on: a code typed on the phone, questions answered, and a step set aside where it may be", async () => {
  const t = await paired();
  const code = t.remote.prompt({ site: "Acme", kind: "code", reason: "Acme emailed a code", until: Date.now() + 45_000, canSkip: false });
  const state = (await t.say({ t: "hello" })) as unknown as { prompts: Array<{ id: string; kind: string; until?: string; canSkip: boolean }> };
  assert.deepEqual(state.prompts.map((p) => [p.id, p.kind, p.canSkip, !!p.until]), [[code.id, "code", false, true]]);
  assert.equal((await t.say({ t: "skip", prompt: code.id }))?.ok, false, "a code's own wait can't be set aside");
  assert.equal((await t.say({ t: "answer", prompt: code.id, code: "48213" }))?.ok, true);
  assert.deepEqual(await code.answer, { code: "48213" });
  assert.equal((await t.say({ t: "answer", prompt: code.id, code: "48213" }))?.ok, false, "answered already");
  const asked = t.remote.prompt({ site: "Six Flags", kind: "question", reason: "It needs Home Park filled in.", questions: [{ question: "Home Park", control: "choice", options: ["Magic Mountain", "Great Adventure"] }], canSkip: true });
  assert.equal((await t.say({ t: "answer", prompt: asked.id, code: "12345" }))?.ok, false, "not a code's");
  await t.say({ t: "answer", prompt: asked.id, answers: [{ question: "Home Park", answer: "Magic Mountain" }] });
  assert.deepEqual(await asked.answer, { answers: [{ question: "Home Park", answer: "Magic Mountain" }] });
  const step = t.remote.prompt({ site: "Bank", kind: "step", reason: "A bot check", canSkip: true });
  await t.say({ t: "skip", prompt: step.id });
  assert.deepEqual(await step.answer, { skip: true });
  // Ended by the run (its code came from Gmail): the phone's answer is too late.
  const ended = t.remote.prompt({ site: "Acme", kind: "code", reason: "x", canSkip: false });
  ended.end();
  assert.equal(await ended.answer, null);
  // A site question listed for next time.
  await t.say({ t: "question", site: "sixflags", question: "Home Park", answer: "Magic Mountain" });
  assert.deepEqual(t.asked, ["question sixflags Home Park Magic Mountain"]);
});

test("notifications: the phone's subscription kept, a YOLO run's end pushed to it, and one gone forgotten", async () => {
  const t = await paired();
  const subscription = { endpoint: "https://web.push.apple.com/abc", keys: { p256dh: Buffer.alloc(65, 4).toString("base64url"), auth: Buffer.alloc(16, 1).toString("base64url") } };
  const state = (await t.say({ t: "push", subscription })) as Record<string, unknown>;
  assert.equal(state.t, "done");
  await until(() => t.store.load(ACCOUNT).pairs[0]!.push !== null, "kept");
  assert.equal(t.remote.view().pairs[0]!.notifications, true);
  await t.remote.notify("YOLO run finished", "Sign-ups: 42 done, 3 need you");
  assert.deepEqual(t.pushes, [{ endpoint: subscription.endpoint, message: { title: "YOLO run finished", body: "Sign-ups: 42 done, 3 need you", tag: "yolo-finished" } }]);
  t.gone();
  await t.remote.notify("YOLO run finished", "again");
  assert.equal(t.store.load(ACCOUNT).pairs[0]!.push, null);
  await t.remote.notify("YOLO run finished", "none now");
  assert.equal(t.pushes.length, 2);
  // Turned off from the phone.
  await t.say({ t: "push", subscription });
  await t.say({ t: "push", subscription: null });
  assert.equal(t.store.load(ACCOUNT).pairs[0]!.push, null);
});

test("unpaired from the phone, from the computer, or lost on either side: the pair goes on both", async () => {
  const t = await paired();
  t.frame({ type: "unpaired", pairId: t.phone.pairId });
  assert.deepEqual(t.store.load(ACCOUNT).pairs, []);
  assert.ok(t.relay.stopped >= 1, "nothing left to listen for");

  const u = await paired();
  await u.remote.unpair(u.phone.pairId);
  assert.ok(u.b.calls.includes(`unpair ${u.phone.pairId}`));
  assert.deepEqual(u.store.load(ACCOUNT).pairs, []);

  // The backend lost a pair this computer kept (undone while it was off), and has one it doesn't.
  const v = await paired();
  v.b.pairs.delete(v.phone.pairId);
  v.b.pairs.set("x".repeat(22), { online: true });
  v.remote.follow();
  const fresh = new RemoteControl({ phone: () => v.b.service, store: v.store, host: { ...({} as RemoteHost), account: () => ACCOUNT, phoneUrl: () => "https://d.example.net/phone/", show: () => undefined, log: () => undefined } as RemoteHost, relay: () => ({ start: () => undefined, stop: () => undefined, restart: () => undefined, connected: () => false }) });
  fresh.follow();
  await until(() => v.b.calls.includes(`unpair ${"x".repeat(22)}`), "the backend's pair with no keys here undone");
  await until(() => v.store.load(ACCOUNT).pairs.length === 0, "the one the backend lost forgotten");
});
