import { msg, msgn } from "../../shared/i18n";
import { boxKey, type BoxKey, codeKey, computerProofOf, newMessageId, newPairId, newPairingCode, newPairingKeys, open, PAIRING_MS, pairKeysOf, phoneProofOf, proofHolds, proofOf, Received, seal, shownCode } from "../../shared/phoneCrypto";
import { commandOf, type ComputerMessage, type PhoneCommand, type PhoneShare, type PromptView, type QuestionAsked, type StateMessage, type YoloPlanView } from "../../shared/phoneProtocol";
import { RelayClient, type RelayFrame, type RelayOptions } from "../../shared/relayClient";
import type { PairedPhoneView, PhonePairingView, PhoneView, YoloScope } from "../../shared/types";
import { ApiError } from "../api/apiClient";
import type { PhoneService } from "../api/phoneService";
import { qrCode, qrPath } from "./qr";
import { type KeptPair, type KeptPhones, NO_PHONES, type PhoneStore } from "./store";
import { newVapidKeys, push as webPush, type PushOutcome, type Subscription, type VapidKeys } from "./webPush";

/**
 * Remote control from a paired phone (docs/aws-architecture.md, "The phone companion, as built"):
 * this computer's side. It pairs a phone (the Phone card's code and QR code), listens on the relay
 * while the account has phones paired, tells each phone that is watching what runs here and what
 * a run waits on, and acts on what the phone asks: a run started (as the sidebar starts one, every
 * rule of a start met: main.ts's), stopped, a code typed, a question answered, a step set aside.
 * Every message each way is sealed with the pair's keys (phoneCrypto.ts), which only this computer
 * and the phone have; a message that doesn't open, is old, or was seen before is dropped. It tells
 * the phones only that remote control is off while it is, and acts on nothing. As a YOLO run
 * finishes, each phone that asked is notified, straight from here (webPush.ts).
 */

/** What the state the phone is told holds of the app (main.ts gives it): what runs, what it can start, and its outcomes. */
export type HostSnapshot = Pick<StateMessage, "blocked" | "profiles" | "profile" | "choices" | "maxParallel" | "together" | "running" | "schedule" | "lastRun" | "results" | "questions">;

/** What remote control needs of the app (main.ts): its account, what it runs, and what a phone asks of it, each with the rules a start from the sidebar meets. */
export interface RemoteHost {
  /** The signed-in account's id, while the app is open for it; null otherwise (signed out, the app shut). */
  account(): string | null;
  /** The phone app's address (the environment's downloadsUrl + /phone/), or null in a build with no backend. */
  phoneUrl(): string | null;
  /** This computer's name and platform, as the account's computers list it. */
  computer(): Promise<{ label: string; platform: string }>;
  snapshot(): Promise<HostSnapshot>;
  plan(profileId: string, scope: YoloScope): Promise<YoloPlanView>;
  /**
   * Starts a YOLO run of `scope` for profile `profileId` (switching to it first), or for each of
   * `profiles` at once, as the sidebar's YOLO does: throws why it can't, in the user's words.
   */
  start(start: { profileId: string; scope: YoloScope; count: number; parallel: number; profiles?: PhoneShare[] }): Promise<void>;
  /** Starts the scheduled run now: throws why it can't. */
  scheduleNow(): Promise<void>;
  /** Stops what runs after the sites running: throws where nothing runs. */
  stop(): void;
  /** Saves an answer to a site question of the profile in use, for its next run. */
  question(site: string, question: string, answer: string): Promise<void>;
  /** The Phone card is to show `view`. */
  show(view: PhoneView): void;
  log(line: string): void;
}

/** What a prompt was answered with: a code typed, questions answered, or the site set aside (Skip). */
export type PromptAnswer = { code: string } | { answers: Array<{ question: string; answer: string }> } | { skip: true };

/** A prompt shown to the phones while a run waits on it: `answer` resolves with the phone's answer, or null once it is ended. */
export interface PromptHandle {
  id: string;
  answer: Promise<PromptAnswer | null>;
  end(): void;
}

/** The parts remote control is given: the backend's routes, the store, the relay, the clock and the push sender. Tests give their own. */
export interface RemoteDeps {
  phone: () => PhoneService | null;
  store: PhoneStore;
  host: RemoteHost;
  relay?: (options: RelayOptions) => Pick<RelayClient, "start" | "stop" | "restart" | "connected">;
  push?: (subscription: Subscription, message: Record<string, unknown>, keys: VapidKeys, subject: string) => Promise<PushOutcome>;
  now?: () => number;
  /** How often a pairing asks whether the phone answered, ms. */
  pollMs?: number;
  /** How long a change waits for others before the phones are told, ms. */
  settleMs?: number;
}

/** Why a phone's command isn't acted on, while remote control is off. */
export const REMOTE_OFF = msg("Remote control is off on this computer. Turn it on in OneProfile's Phone card to start or stop runs from your phone.");

/** A backend error, in the user's words, for the Phone card: null for one that passes by itself (this computer not registered yet, as it signs in). */
function problemOf(err: unknown): string | null {
  if (err instanceof ApiError && err.code === "device_unregistered") return null;
  if (err instanceof ApiError && (err.kind === "network" || err.kind === "timeout")) return msg("OneProfile's servers couldn't be reached, so your phones can't be listed now. It tries again in a moment.");
  return msg("Your phones couldn't be listed just now ({problem}). It tries again in a moment.", { problem: err instanceof ApiError && err.code ? err.code : err instanceof Error ? err.message : String(err) });
}

/** How soon the paired phones are asked for again after the backend couldn't say. */
const SYNC_RETRY_MS = 30_000;

export class RemoteControl {
  private account: string | null = null;
  private kept: KeptPhones = structuredClone(NO_PHONES);
  /** The phones connected now, by pair. */
  private readonly watching = new Set<string>();
  private readonly received = new Map<string, Received>();
  private readonly keys = new Map<string, { c2p: BoxKey; p2c: BoxKey }>();
  private readonly prompts = new Map<string, { view: PromptView; resolve: (answer: PromptAnswer | null) => void }>();
  private pairing: (PhonePairingView & { pairId: string; cancelled: boolean }) | null = null;
  private max = 5;
  private problem: string | null = null;
  private readonly relay: Pick<RelayClient, "start" | "stop" | "restart" | "connected">;
  private flush: ReturnType<typeof setTimeout> | null = null;
  private flushDue = 0;

  constructor(private readonly deps: RemoteDeps) {
    const options: RelayOptions = {
      ticket: async () => (this.account && this.kept.pairs.length ? (this.deps.phone()?.ticket() ?? null) : null),
      onFrame: (frame) => void this.frame(frame),
      onOnline: (online) => {
        if (online) void this.sync();
        this.show();
      },
    };
    this.relay = deps.relay ? deps.relay(options) : new RelayClient(options);
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /** The Phone card's view. */
  view(): PhoneView {
    const phone = this.deps.phone();
    if (!phone || !this.deps.host.phoneUrl()) return { state: "unavailable", remote: false, pairs: [], max: this.max, pairing: null, connected: false, problem: null };
    if (!this.account) return { state: "signed-out", remote: false, pairs: [], max: this.max, pairing: null, connected: false, problem: null };
    const pairs: PairedPhoneView[] = this.kept.pairs.map((p) => ({ pairId: p.pairId, label: p.phone.label, platform: p.phone.platform, pairedAt: p.pairedAt, online: this.watching.has(p.pairId), notifications: !!p.push }));
    const pairing = this.pairing ? (({ pairId: _id, cancelled: _cancelled, ...shown }) => shown)(this.pairing) : null;
    return { state: "ready", remote: this.kept.remote, pairs, max: this.max, pairing, connected: this.relay.connected(), problem: this.problem };
  }

  private show(): void {
    this.deps.host.show(this.view());
  }

  /**
   * Follows the app: the account signed in and the app open, its pairs are loaded and the relay
   * listened on while it has any; signed out or shut, the relay is let go and nothing is told.
   * Called as the gate or the account changes.
   */
  follow(): void {
    const account = this.deps.host.account();
    if (account === this.account) return this.show();
    this.relay.stop();
    this.watching.clear();
    this.received.clear();
    this.keys.clear();
    for (const prompt of this.prompts.values()) prompt.resolve(null);
    this.prompts.clear();
    if (this.pairing) this.pairing.cancelled = true;
    this.pairing = null;
    this.account = account;
    this.kept = account ? this.deps.store.load(account) : structuredClone(NO_PHONES);
    this.problem = null;
    if (account && this.deps.phone()) {
      void this.sync();
      if (this.kept.pairs.length) this.relay.start();
    }
    this.show();
  }

  /** Forgets what this computer kept of an account's phones: the account was deleted. */
  forget(account: string): void {
    this.deps.store.forget(account);
    if (account === this.account) {
      this.relay.stop();
      this.kept = structuredClone(NO_PHONES);
      this.watching.clear();
      this.show();
    }
  }

  private save(): void {
    if (this.account) this.deps.store.save(this.account, this.kept);
  }

  /**
   * The pairs as the backend has them, made the same as this computer's: one this computer has but
   * the backend doesn't (unpaired from the phone while this computer was off) is forgotten; one the
   * backend has but this computer doesn't (its keys lost here) is unpaired, as it can carry nothing.
   * And which phones are connected now.
   */
  private async sync(): Promise<void> {
    const phone = this.deps.phone();
    const account = this.account;
    if (!phone || !account) return;
    try {
      const { pairs, max } = await phone.pairs();
      if (account !== this.account) return;
      this.max = max;
      const there = new Set(pairs.map((p) => p.pairId));
      const kept = this.kept.pairs.filter((p) => there.has(p.pairId) || p.pairId === this.pairing?.pairId);
      if (kept.length !== this.kept.pairs.length) {
        this.kept.pairs = kept;
        this.save();
      }
      for (const lost of pairs.filter((p) => !kept.some((k) => k.pairId === p.pairId))) await phone.unpair(lost.pairId);
      this.watching.clear();
      for (const p of pairs) if (p.online && kept.some((k) => k.pairId === p.pairId)) this.watching.add(p.pairId);
      this.problem = null;
      if (!this.kept.pairs.length) this.relay.stop();
      this.changed();
    } catch (err) {
      this.problem = problemOf(err);
      if (this.problem) setTimeout(() => void (account === this.account && this.problem && this.sync()), SYNC_RETRY_MS);
    }
    this.show();
  }

  /** Asks the backend for the paired phones again, and listens for them: as this computer becomes one of the account's (it signed in). */
  refresh(): void {
    if (!this.account || !this.deps.phone()) return;
    void this.sync();
    if (this.kept.pairs.length) this.relay.start();
  }

  /** Turns remote control on or off; the phones watching are told. */
  setRemote(on: boolean): PhoneView {
    if (!this.account) throw new Error(msg("Sign in to use your phone with OneProfile."));
    this.kept.remote = on;
    this.save();
    this.changed(0);
    return this.view();
  }

  /**
   * Starts pairing a phone: a code, shown with the QR code of the phone app's address, and this
   * computer's half put as the account's offer. The phone's answer is waited for (asked every
   * pollMs) for PAIRING_MS, its proof of the code checked, and the pair made.
   */
  async pair(): Promise<PhoneView> {
    const phone = this.deps.phone();
    const base = this.deps.host.phoneUrl();
    if (!phone || !base) throw new Error(msg("This build of OneProfile has no backend to pair a phone with."));
    if (!this.account) throw new Error(msg("Sign in to pair a phone."));
    if (this.kept.pairs.length >= this.max) throw new Error(msgn(this.max, "This computer has {n} phone paired. Unpair it to pair another.", "This computer has {n} phones paired. Unpair one to pair another."));
    if (this.pairing) this.pairing.cancelled = true;
    const code = newPairingCode();
    const pairId = newPairId();
    const mine = await newPairingKeys();
    const key = await codeKey(code, pairId);
    const offered = await phone.offer({ pairId, key: mine.publicKey, proof: await proofOf(key, computerProofOf(pairId, mine.publicKey)) });
    const url = `${base}#pair=${code}`;
    const pairing = { pairId, code: shownCode(code), url, qr: qrPath(qrCode(url)), expiresAt: offered.expiresAt, phase: "waiting" as PhonePairingView["phase"], cancelled: false };
    this.pairing = pairing;
    void this.await(pairing, mine, key);
    this.show();
    return this.view();
  }

  /** Ends the pairing under way, its offer withdrawn. */
  async cancelPairing(): Promise<PhoneView> {
    const pairing = this.pairing;
    this.pairing = null;
    if (pairing) {
      pairing.cancelled = true;
      if (pairing.phase !== "paired") await this.deps.phone()?.cancel().catch(() => undefined);
    }
    this.show();
    return this.view();
  }

  private async await(pairing: NonNullable<RemoteControl["pairing"]>, mine: Awaited<ReturnType<typeof newPairingKeys>>, key: Awaited<ReturnType<typeof codeKey>>): Promise<void> {
    const phone = this.deps.phone()!;
    const account = this.account!;
    const until = this.now() + PAIRING_MS;
    const fail = (message: string) => {
      Object.assign(pairing, { phase: "failed", message });
      this.show();
    };
    while (!pairing.cancelled) {
      await new Promise((resolve) => setTimeout(resolve, this.deps.pollMs ?? 2000));
      if (pairing.cancelled) return;
      if (this.now() > until) return fail(msg("The code expired before a phone used it. Pair again for a new one."));
      let offer: Awaited<ReturnType<PhoneService["pairing"]>>;
      try {
        offer = await phone.pairing();
      } catch {
        continue;
      }
      if (pairing.cancelled) return;
      if (!offer || offer.pairId !== pairing.pairId) return fail(msg("The pairing was cancelled, or another computer started one. Pair again."));
      if (!offer.phone) continue;
      Object.assign(pairing, { phase: "checking" });
      this.show();
      const theirs = offer.phone;
      if (!(await proofHolds(key, phoneProofOf(pairing.pairId, mine.publicKey, theirs.key), theirs.proof))) {
        await phone.cancel().catch(() => undefined);
        return fail(msg("The phone's code didn't match this computer's, so it wasn't paired. Pair again, and type the code exactly as shown."));
      }
      try {
        const keys = await pairKeysOf(mine, theirs.key, pairing.pairId, key, mine.publicKey, theirs.key);
        if (account !== this.account || pairing.cancelled) return;
        const pair: KeptPair = { pairId: pairing.pairId, keys, phone: { label: theirs.label, platform: theirs.platform }, pairedAt: new Date(this.now()).toISOString(), vapid: newVapidKeys(), push: null };
        this.kept.pairs.push(pair);
        this.save();
        await phone.finish(pairing.pairId);
      } catch (err) {
        this.kept.pairs = this.kept.pairs.filter((p) => p.pairId !== pairing.pairId);
        this.save();
        return fail(msg("The phone couldn't be paired: {problem}", { problem: err instanceof Error ? err.message : String(err) }));
      }
      Object.assign(pairing, { phase: "paired", message: msg("{phone} is paired. Open OneProfile on it to watch and start runs.", { phone: theirs.label }) });
      this.deps.host.log(`PHONE paired ${theirs.label}`);
      this.relay.restart();
      this.show();
      return;
    }
  }

  /** Unpairs a phone: on the backend (which tells it), and here, its keys forgotten. */
  async unpair(pairId: string): Promise<PhoneView> {
    const phone = this.deps.phone();
    if (!phone) throw new Error(msg("This build of OneProfile has no backend."));
    await phone.unpair(pairId);
    this.dropPair(pairId);
    return this.view();
  }

  private dropPair(pairId: string): void {
    // The pairing that made it, still shown as paired, goes with it.
    if (this.pairing?.pairId === pairId) this.pairing = null;
    this.kept.pairs = this.kept.pairs.filter((p) => p.pairId !== pairId);
    this.save();
    this.watching.delete(pairId);
    this.keys.delete(pairId);
    this.received.delete(pairId);
    if (!this.kept.pairs.length) this.relay.stop();
    this.show();
  }

  /** Whether a phone with remote control is watching now: a run's code may then come from it. */
  phoneWatching(): boolean {
    return this.kept.remote && this.watching.size > 0;
  }

  /** Something the phones show changed (a run's progress, the profile, the schedule): they are told, once it settles. */
  changed(settle = this.deps.settleMs ?? 1000): void {
    if (!this.watching.size) return;
    const due = this.now() + settle;
    // A telling already due as soon is enough; a sooner one (a prompt's) takes its place.
    if (this.flush && this.flushDue <= due) return;
    if (this.flush) clearTimeout(this.flush);
    this.flushDue = due;
    this.flush = setTimeout(() => {
      this.flush = null;
      void this.tellAll();
    }, settle);
  }

  private async tellAll(): Promise<void> {
    const pairs = this.kept.pairs.filter((p) => this.watching.has(p.pairId));
    if (!pairs.length) return;
    const state = await this.state().catch((err: unknown) => {
      this.deps.host.log(`PHONE state not built: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    });
    if (state) for (const pair of pairs) await this.send(pair, { ...state, push: { on: !!pair.push, key: pair.vapid.publicKey } });
  }

  /** The state every watching phone is told, but its own notifications'. */
  private async state(): Promise<Omit<StateMessage, "push">> {
    const computer = await this.deps.host.computer();
    if (!this.kept.remote) {
      return { t: "state", computer, remote: false, blocked: REMOTE_OFF, profiles: [], profile: null, choices: [], maxParallel: 1, running: null, prompts: [], schedule: null, lastRun: null, results: [], questions: [] };
    }
    const snapshot = await this.deps.host.snapshot();
    return { t: "state", computer, remote: true, ...snapshot, prompts: [...this.prompts.values()].map((p) => p.view) };
  }

  private async keysOf(pair: KeptPair): Promise<{ c2p: BoxKey; p2c: BoxKey }> {
    let keys = this.keys.get(pair.pairId);
    if (!keys) {
      keys = { c2p: await boxKey(pair.keys.c2p), p2c: await boxKey(pair.keys.p2c) };
      this.keys.set(pair.pairId, keys);
    }
    return keys;
  }

  private async send(pair: KeptPair, message: ComputerMessage): Promise<void> {
    try {
      const box = await seal((await this.keysOf(pair)).c2p, pair.pairId, "c2p", message as unknown as { t: string } & Record<string, unknown>, this.now());
      await this.deps.phone()?.send(pair.pairId, box);
    } catch (err) {
      this.deps.host.log(`PHONE message not sent: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async frame(frame: RelayFrame): Promise<void> {
    // The account deleted: this computer learns it from its own next call, which signs it out.
    if (frame.type === "ended") return;
    const pair = this.kept.pairs.find((p) => p.pairId === frame.pairId);
    if (frame.type === "unpaired") {
      if (pair) {
        this.deps.host.log(`PHONE unpaired ${pair.phone.label}, from the phone`);
        this.dropPair(pair.pairId);
      }
      return;
    }
    if (!pair) return;
    if (frame.type === "presence") {
      if (frame.side !== "phone") return;
      if (frame.online) this.watching.add(pair.pairId);
      else this.watching.delete(pair.pairId);
      this.show();
      return;
    }
    const message = await open((await this.keysOf(pair)).p2c, pair.pairId, "p2c", frame.box);
    let received = this.received.get(pair.pairId);
    if (!received) this.received.set(pair.pairId, (received = new Received(() => this.now(), pair.taken ?? {})));
    if (!message || !received.fresh(message)) return;
    // Kept before it is acted on: the relay can't have it acted on again after the app restarts.
    pair.taken = received.taken();
    this.save();
    // A phone that speaks is watching, whatever the presence said.
    if (!this.watching.has(pair.pairId)) {
      this.watching.add(pair.pairId);
      this.show();
    }
    const command = commandOf(message);
    if (!command) return this.send(pair, { t: "done", re: message.id, ok: false, error: msg("This computer's OneProfile didn't understand that. Update OneProfile on the computer.") });
    await this.handle(pair, command, message.id);
  }

  private async handle(pair: KeptPair, command: PhoneCommand, re: string): Promise<void> {
    const done = (error?: string) => this.send(pair, { t: "done", re, ok: !error, ...(error ? { error } : {}) });
    const tell = async () => {
      const state = await this.state();
      await this.send(pair, { ...state, push: { on: !!pair.push, key: pair.vapid.publicKey } });
    };
    if (command.t === "hello") return tell();
    if (command.t === "push") {
      pair.push = command.subscription;
      this.save();
      this.show();
      await done();
      return tell();
    }
    if (!this.kept.remote) return done(REMOTE_OFF);
    try {
      switch (command.t) {
        case "plan": {
          const plan = await this.deps.host.plan(command.profileId, command.scope);
          return this.send(pair, { t: "plan", re, plan });
        }
        case "start":
          await this.deps.host.start(command);
          this.deps.host.log(`PHONE started a YOLO run from ${pair.phone.label}`);
          break;
        case "scheduleNow":
          await this.deps.host.scheduleNow();
          break;
        case "stop":
          this.deps.host.stop();
          break;
        case "answer":
        case "skip": {
          const prompt = this.prompts.get(command.prompt);
          if (!prompt) throw new Error(msg("The run isn't waiting on that any more."));
          if (command.t === "skip") {
            if (!prompt.view.canSkip) throw new Error(msg("That can't be set aside from the phone."));
            prompt.resolve({ skip: true });
          } else if (command.code !== undefined) {
            if (prompt.view.kind !== "code") throw new Error(msg("The run isn't waiting on a code."));
            prompt.resolve({ code: command.code });
          } else if (command.answers) {
            if (prompt.view.kind !== "question") throw new Error(msg("The run isn't waiting on questions."));
            prompt.resolve({ answers: command.answers });
          }
          this.prompts.delete(command.prompt);
          this.changed(0);
          break;
        }
        case "question":
          await this.deps.host.question(command.site, command.question, command.answer);
          this.changed(0);
          break;
      }
    } catch (err) {
      if (command.t === "plan") return this.send(pair, { t: "plan", re, plan: null, error: err instanceof Error ? err.message : String(err) });
      return done(err instanceof Error ? err.message : String(err));
    }
    await done();
  }

  /**
   * Shows the phones that a run waits on something: a code (which they can type), questions (which
   * they can answer), or a step only the computer's panel can take. `canSkip`: the run waits on the
   * user, who may set the site aside from the phone. Shown while remote control is on.
   */
  prompt(view: { site: string; kind: PromptView["kind"]; reason: string; until?: number; questions?: QuestionAsked[]; canSkip: boolean }): PromptHandle {
    // Random, not counted: a prompt's id never names another's, before or after the app restarts.
    const id = newMessageId();
    let resolve!: (answer: PromptAnswer | null) => void;
    const answer = new Promise<PromptAnswer | null>((r) => (resolve = r));
    const { until, ...rest } = view;
    this.prompts.set(id, { view: { id, ...rest, ...(until ? { until: new Date(until).toISOString() } : {}) }, resolve });
    this.changed(200);
    return {
      id,
      answer,
      end: () => {
        if (!this.prompts.delete(id)) return;
        resolve(null);
        this.changed(200);
      },
    };
  }

  /** Notifies each phone that asked for it that a YOLO run finished, with `title` and `body`: straight to its push service, from here. */
  async notify(title: string, body: string): Promise<void> {
    const subject = this.deps.host.phoneUrl();
    if (!subject) return;
    for (const pair of this.kept.pairs.filter((p) => p.push)) {
      try {
        const outcome = await (this.deps.push ?? webPush)(pair.push!, { title, body, tag: "yolo-finished" }, pair.vapid, subject);
        if (outcome === "gone") {
          pair.push = null;
          this.save();
          this.show();
        }
      } catch (err) {
        this.deps.host.log(`PHONE notification not sent to ${pair.phone.label}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
}
