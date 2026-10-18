import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import type { PairKeys } from "../../shared/phoneCrypto";
import { writeAtomic } from "../files";
import type { Vault } from "../profiles";
import type { Subscription, VapidKeys } from "./webPush";

/**
 * What this computer keeps of its paired phones (docs/aws-architecture.md, "The phone companion, as
 * built"), an account's in userData/phone/<account id>.bin, encrypted with the OS key as the
 * profiles are: for each pair its two keys (which never leave the computer and the phone), the
 * phone's kind, its own VAPID key and the phone's push subscription, where it asked for
 * notifications; and whether remote control is on. The backend keeps only which computer and which
 * phone's sign-in a pair is.
 */

/** A pair, as this computer keeps it. */
export interface KeptPair {
  pairId: string;
  keys: PairKeys;
  phone: { label: string; platform: string };
  pairedAt: string;
  vapid: VapidKeys;
  /** The phone's push subscription, while its notifications are on. */
  push: Subscription | null;
  /** The phone's messages taken in the last minutes, by id and when (Received): one relayed again after the app restarts is refused, as before. */
  taken?: Record<string, number>;
}

/** An account's phone companion on this computer. */
export interface KeptPhones {
  /** Remote control: on, the paired phones may start, stop and answer runs here; off, they are told only that. On once a phone is paired. */
  remote: boolean;
  pairs: KeptPair[];
}

export const NO_PHONES: KeptPhones = { remote: true, pairs: [] };

export class PhoneStore {
  constructor(
    /** userData/phone. */
    private readonly dir: string,
    private readonly vault: Vault,
  ) {}

  private file(account: string): string {
    return path.join(this.dir, `${account}.bin`);
  }

  /** The account's, or none paired where it has nothing kept (or what is kept can't be read: its pairs are then paired again). */
  load(account: string): KeptPhones {
    const file = this.file(account);
    if (!existsSync(file)) return structuredClone(NO_PHONES);
    try {
      const kept = JSON.parse(this.vault.decrypt(readFileSync(file))) as KeptPhones;
      return { remote: kept.remote !== false, pairs: Array.isArray(kept.pairs) ? kept.pairs : [] };
    } catch (err) {
      console.error("Could not read the paired phones", err);
      return structuredClone(NO_PHONES);
    }
  }

  save(account: string, kept: KeptPhones): void {
    mkdirSync(this.dir, { recursive: true });
    writeAtomic(this.file(account), this.vault.encrypt(JSON.stringify(kept)));
  }

  /** Forgets the account's: its account deleted, or every pair undone. */
  forget(account: string): void {
    rmSync(this.file(account), { force: true });
  }
}
