import { mark, msg } from "../shared/i18n";
import { boxKey, type BoxKey, codeKey, computerProofOf, newMessageId, newPairingKeys, open, type PairKeys, pairKeysOf, phoneProofOf, proofHolds, proofOf, readPairingCode, Received, seal } from "../shared/phoneCrypto";
import type { DoneMessage, PhoneCommand, PlanMessage, StateMessage } from "../shared/phoneProtocol";
import { RelayClient, type RelayFrame } from "../shared/relayClient";
import { call, PhoneApiError } from "./api";
import { type PhoneAuth, phoneKind, phonePlatform } from "./auth";
import type { Kept } from "./storage";

/**
 * The phone's link to its computer (docs/aws-architecture.md, "The phone companion, as built"):
 * pairing with the code the computer shows, then listening on the relay for what the computer says
 * and sending it commands, each sealed with the pair's keys, which only the two have. A pair is the
 * signed-in account's and this phone's alone; signed in to another account, the phone pairs anew.
 */

/** The pair, as the phone keeps it. */
export interface PhonePair {
  pairId: string;
  keys: PairKeys;
  computer: { label?: string; platform?: string };
  pairedAt: string;
}

/** The backend's view of the pair, as a ticket's answer says it. */
interface TicketAnswer {
  pair: { pairId: string; computer: { label?: string; platform?: string }; pairedAt: string; online: boolean };
  relay: { url: string };
}

/** What the link tells the app as it happens. */
export interface LinkEvents {
  state(state: StateMessage): void;
  /** Connected to the relay, or not; and whether the computer is. */
  online(relay: boolean, computer: boolean): void;
  /** The pair was undone (from the computer, or found gone). */
  unpaired(): void;
  /** The sign-in ended, as the backend said why (the password reset, the account deleted). */
  signedOut(message: string): void;
}

/** A refusal that ends the sign-in on the phone, and what it says. */
const ENDS: Record<string, string> = {
  signed_out: mark("Your OneProfile password was reset, which signed out every computer and phone. Sign in again."),
  account_deleted: mark("This OneProfile account was deleted."),
};

/** The sign-in ended on the phone: the service refused its refresh (it expired, or was revoked). */
const ENDED_HERE = msg("Your sign-in on this phone ended. Sign in again.");

/** How long a command waits for the computer's answer. */
const ANSWER_MS = 30_000;

export class Link {
  private pair: PhonePair | null = null;
  private keys: { c2p: BoxKey; p2c: BoxKey } | null = null;
  private readonly received = new Received();
  private readonly waiting = new Map<string, (message: DoneMessage | PlanMessage) => void>();
  private computerOnline = false;
  private readonly relay: RelayClient;

  constructor(
    private readonly auth: PhoneAuth,
    private readonly kept: Kept,
    private readonly events: LinkEvents,
  ) {
    this.relay = new RelayClient({
      ticket: () => this.ticket(),
      onFrame: (frame) => void this.frame(frame),
      onOnline: (online) => {
        this.events.online(online, this.computerOnline);
        if (online) void this.send({ t: "hello" }).catch(() => undefined);
      },
    });
  }

  private key(): string {
    return `pair:${this.auth.userId()}`;
  }

  /** The signed-in account's pair, as kept. */
  async load(): Promise<PhonePair | null> {
    this.pair = this.auth.userId() ? await this.kept.get<PhonePair>(this.key()) : null;
    this.keys = null;
    return this.pair;
  }

  current(): PhonePair | null {
    return this.pair;
  }

  computerConnected(): boolean {
    return this.computerOnline;
  }

  /** The backend's call, with the access token; a refusal that ends the sign-in ends it here too. */
  private async call<T>(method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<T> {
    const token = await this.auth.token();
    if (!token) {
      this.stop();
      this.events.signedOut(ENDED_HERE);
      throw new PhoneApiError(401, "signed_out_here", ENDED_HERE);
    }
    try {
      return await call<T>(method, path, token, body);
    } catch (err) {
      if (err instanceof PhoneApiError && ENDS[err.code]) {
        // Its pair goes with a deleted account, before the sign-in it is kept under.
        if (err.code === "account_deleted") await this.forget();
        this.stop();
        await this.auth.end(err.code === "account_deleted");
        this.events.signedOut(ENDS[err.code]!);
      }
      throw err;
    }
  }

  /**
   * Pairs with the computer showing `typed`: the account's offer read, the computer's proof of the
   * code checked (a code that isn't the one shown fails here, before anything is sent), the phone's
   * half answered, and the computer's check of it waited for. Throws why not, in the user's words.
   */
  async pairWith(typed: string): Promise<PhonePair> {
    const code = readPairingCode(typed);
    if (!code) throw new Error(msg("The code is the 8 letters and numbers your computer shows, like K7QM-3XRD."));
    let offer: { pairing: { pairId: string; key: string; proof: string; computer: { label?: string; platform?: string } } };
    try {
      offer = await this.call("GET", "/phone/app/pairing");
    } catch (err) {
      if (err instanceof PhoneApiError && err.code === "no_pairing") throw new Error(msg("Your computer isn't showing a code now. In OneProfile on your computer, open the Phone card and choose Pair a phone."));
      throw err;
    }
    const { pairId, key: computerKey, proof, computer } = offer.pairing;
    const secret = await codeKey(code, pairId);
    if (!(await proofHolds(secret, computerProofOf(pairId, computerKey), proof))) throw new Error(msg("That code doesn't match the one your computer shows. Check it and try again."));
    const mine = await newPairingKeys();
    const keys = await pairKeysOf(mine, computerKey, pairId, secret, computerKey, mine.publicKey);
    await this.call("POST", "/phone/app/pairing", { pairId, key: mine.publicKey, proof: await proofOf(secret, phoneProofOf(pairId, computerKey, mine.publicKey)), label: phoneKind(), platform: phonePlatform() });
    // The computer checks the phone's proof and finishes: its pair is then there to connect with.
    for (let tries = 0; tries < 60; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      try {
        const answer = await this.call<TicketAnswer>("POST", "/phone/app/ticket", {});
        if (answer.pair.pairId !== pairId) continue;
        const pair: PhonePair = { pairId, keys, computer: answer.pair.computer.label ? answer.pair.computer : computer, pairedAt: answer.pair.pairedAt };
        this.pair = pair;
        this.keys = null;
        await this.kept.set(this.key(), pair);
        this.start();
        return pair;
      } catch (err) {
        if (!(err instanceof PhoneApiError && err.code === "not_paired")) throw err;
      }
    }
    throw new Error(msg("Your computer didn't finish pairing. Check its Phone card, and pair again."));
  }

  /** Listens on the relay, while paired. */
  start(): void {
    if (this.pair) this.relay.start();
  }

  stop(): void {
    this.relay.stop();
  }

  private async ticket(): Promise<string | null> {
    if (!this.pair) return null;
    try {
      const answer = await this.call<TicketAnswer>("POST", "/phone/app/ticket", {});
      if (answer.pair.pairId !== this.pair.pairId) {
        await this.unpaired();
        return null;
      }
      this.computerOnline = answer.pair.online;
      return answer.relay.url;
    } catch (err) {
      if (err instanceof PhoneApiError && err.code === "not_paired") {
        await this.unpaired();
        return null;
      }
      throw err;
    }
  }

  private async boxKeys(): Promise<{ c2p: BoxKey; p2c: BoxKey }> {
    if (!this.pair) throw new Error("Not paired");
    this.keys ??= { c2p: await boxKey(this.pair.keys.c2p), p2c: await boxKey(this.pair.keys.p2c) };
    return this.keys;
  }

  private async frame(frame: RelayFrame): Promise<void> {
    if (frame.type === "ended") return this.accountDeleted();
    if (!this.pair || frame.pairId !== this.pair.pairId) return;
    if (frame.type === "unpaired") return this.unpaired();
    if (frame.type === "presence") {
      if (frame.side !== "computer") return;
      this.computerOnline = frame.online;
      this.events.online(this.relay.connected(), frame.online);
      if (frame.online) void this.send({ t: "hello" }).catch(() => undefined);
      return;
    }
    const message = await open((await this.boxKeys()).c2p, this.pair.pairId, "c2p", frame.box);
    if (!message || !this.received.fresh(message)) return;
    if (!this.computerOnline) {
      this.computerOnline = true;
      this.events.online(this.relay.connected(), true);
    }
    if (message.t === "state") this.events.state(message as unknown as StateMessage);
    else if ((message.t === "done" || message.t === "plan") && typeof message.re === "string") {
      this.waiting.get(message.re)?.(message as unknown as DoneMessage | PlanMessage);
      this.waiting.delete(message.re);
    }
  }

  /** Sends `command` to the computer: how many of its connections it reached (none: it isn't connected). */
  async send(command: PhoneCommand, id = newMessageId()): Promise<number> {
    if (!this.pair) throw new Error(msg("This phone isn't paired with a computer."));
    const box = await seal((await this.boxKeys()).p2c, this.pair.pairId, "p2c", { ...command, id });
    return (await this.call<{ delivered: number }>("POST", "/phone/app/send", { box })).delivered;
  }

  /** Sends `command` and waits for the computer's answer to it: throws where it isn't connected, didn't answer, or said why not. */
  async ask(command: PhoneCommand): Promise<DoneMessage | PlanMessage> {
    const id = newMessageId();
    const answer = new Promise<DoneMessage | PlanMessage>((resolve, reject) => {
      this.waiting.set(id, resolve);
      setTimeout(() => {
        if (this.waiting.delete(id)) reject(new Error(msg("Your computer didn't answer. Check that OneProfile is open on it.")));
      }, ANSWER_MS);
    });
    if (!(await this.send(command, id))) {
      this.waiting.delete(id);
      throw new Error(msg("Your computer isn't connected. Open OneProfile on it, signed in to this account."));
    }
    const reply = await answer;
    if (reply.t === "done" && !reply.ok) throw new Error(reply.error ?? msg("Your computer couldn't do that."));
    if (reply.t === "plan" && !reply.plan) throw new Error(reply.error ?? msg("Your computer couldn't plan that run."));
    return reply;
  }

  /** Unpairs from the phone: on the backend, which tells the computer, and here. */
  async unpair(): Promise<void> {
    try {
      await this.call("DELETE", "/phone/app/pair");
    } catch (err) {
      if (!(err instanceof PhoneApiError && err.code === "not_paired")) throw err;
    }
    await this.forget();
  }

  /** The account was deleted (the backend said so down the relay): its pair, its sign-in and its device forgotten here. */
  private async accountDeleted(): Promise<void> {
    await this.forget();
    await this.auth.end(true);
    this.events.signedOut(ENDS.account_deleted!);
  }

  private async unpaired(): Promise<void> {
    await this.forget();
    this.events.unpaired();
  }

  /** Forgets the pair here: its keys go. */
  async forget(): Promise<void> {
    this.stop();
    if (this.auth.userId()) await this.kept.set(this.key(), null);
    this.pair = null;
    this.keys = null;
    this.computerOnline = false;
  }
}
