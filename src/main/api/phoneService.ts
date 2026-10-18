import { ApiError, type ApiClient } from "./apiClient";
import { backendNeeded } from "./backendNeeded";
import type { PairedPhones, PairingStart, PairingState, RelayTicket } from "./contract";

/**
 * This computer's side of the phone companion on the backend (docs/api-contract.md, the /phone
 * routes): its offer to pair a phone and the phone's answer, its paired phones, and the relay it
 * listens on and sends through. What it sends a phone is sealed here first (src/main/phone/remote.ts):
 * nothing here knows what it holds.
 */
export class PhoneService {
  constructor(private readonly api: ApiClient | null) {}

  /** Puts this computer's half of a pairing as the account's offer, for the phone to answer. */
  async offer(start: PairingStart): Promise<{ pairId: string; expiresAt: string }> {
    return (await backendNeeded(this.api).post<{ pairing: { pairId: string; expiresAt: string } }>("/phone/pairing", start)).pairing;
  }

  /** The offer as it stands, with the phone's answer once it came; null where it is gone (expired, or another computer's since). */
  async pairing(): Promise<PairingState["pairing"] | null> {
    try {
      return (await backendNeeded(this.api).get<PairingState>("/phone/pairing", { retries: 0 })).pairing;
    } catch (err) {
      if (err instanceof ApiError && err.code === "no_pairing") return null;
      throw err;
    }
  }

  /** Withdraws the offer. */
  async cancel(): Promise<void> {
    await backendNeeded(this.api).delete("/phone/pairing");
  }

  /** Finishes the pairing `pairId`, once the phone's proof held. */
  async finish(pairId: string): Promise<void> {
    await backendNeeded(this.api).post("/phone/pairs", { pairId });
  }

  /** This computer's paired phones, and how many it may have. */
  async pairs(): Promise<PairedPhones> {
    return backendNeeded(this.api).get<PairedPhones>("/phone/pairs");
  }

  /** Unpairs the phone `pairId`: done already, where the backend has no such pair. */
  async unpair(pairId: string): Promise<void> {
    try {
      await backendNeeded(this.api).delete(`/phone/pairs/${encodeURIComponent(pairId)}`);
    } catch (err) {
      if (!(err instanceof ApiError && err.code === "not_paired")) throw err;
    }
  }

  /** The relay's address with a ticket to connect with, or null where this computer has no phone paired. */
  async ticket(): Promise<string | null> {
    try {
      return (await backendNeeded(this.api).post<RelayTicket>("/phone/relay/ticket", {})).relay.url;
    } catch (err) {
      if (err instanceof ApiError && err.code === "no_phones") return null;
      throw err;
    }
  }

  /** Sends the sealed `box` to the phone of `pairId`: how many of its connections it reached. */
  async send(pairId: string, box: string): Promise<number> {
    return (await backendNeeded(this.api).post<{ delivered: number }>("/phone/relay/send", { pairId, box })).delivered;
  }
}
