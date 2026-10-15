import { createHash } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { writeAtomic } from "./files";
import { VAULT_UNAVAILABLE, type Vault } from "./profiles";

/**
 * The app's results on the computer, sealed with the profiles' vault (profiles.ts: the operating
 * system's key), as the privacy policy says: each profile's site ledgers and YOLO run summaries,
 * the health check, and the record of the codes runs asked each platform for. Older versions kept
 * each as plaintext JSON, `<name>.json`; sealed, it is `<name>.bin`. A plaintext copy is sealed
 * wherever it is found (readResult): by each start's sweep of userData (sealing.ts), and as a store
 * reads its file, since an older version sharing the userData (the owner's computer runs several)
 * may write one beside it again.
 */

/** How a record is checked, and made one from its sealed copy and a plaintext one. */
export interface Kind<T> {
  /** Whether data read is this record. */
  valid(data: unknown): data is T;
  /** The record from its sealed copy and the plaintext copy an older version wrote beside it. */
  merge(sealed: T, plain: T): T;
}

/** The plaintext file older versions kept where `file` is now sealed: `<name>.json` for `<name>.bin`. */
export function plainOf(file: string): string {
  return file.replace(/\.bin$/, ".json");
}

/** Writes `data` to `file`, sealed, whole or not at all. */
export function writeSealed(file: string, vault: Vault, data: unknown): void {
  writeAtomic(file, vault.encrypt(JSON.stringify(data)));
}

/** The record sealed in `file`; throws for one that can't be opened, or isn't `kind`'s. */
function openSealed<T>(file: string, vault: Vault, kind: Kind<T>): T {
  const data = JSON.parse(vault.decrypt(readFileSync(file))) as unknown;
  if (!kind.valid(data)) throw new Error(`${path.basename(file)} isn't the record it should be`);
  return data;
}

/** Whether `err` says the vault can't encrypt or decrypt at all, rather than that a file is damaged. */
export function vaultUnavailable(err: unknown): boolean {
  return (err as { code?: unknown } | null)?.code === VAULT_UNAVAILABLE;
}

export interface ReadOptions {
  /** Seal a plaintext copy found (the default), or only read it, as for another profile's record. */
  seal?: boolean;
  /** Hears where a plaintext copy that couldn't be read was kept, sealed, to tell the user. */
  setAside?: (name: string) => void;
}

/**
 * The record in `file`, or undefined where there is none: the sealed one, with the plaintext copy
 * beside it (plainOf) folded in (`kind.merge`) and sealed there, the plaintext removed only once
 * the sealed file reads back as the record. A seal that fails (a full disk) leaves the plaintext
 * as it was, the record read from it, for the next read to seal again. A plaintext copy that can't
 * be read is kept sealed as it is (setAside) and removed. Throws for a sealed file that can't be
 * opened, which the caller sets aside, and where the vault is unavailable.
 */
export function readResult<T>(file: string, vault: Vault, kind: Kind<T>, options: ReadOptions = {}): T | undefined {
  const seal = options.seal ?? true;
  const plainFile = plainOf(file);
  const sealed = existsSync(file) ? openSealed(file, vault, kind) : undefined;
  if (!existsSync(plainFile)) return sealed;
  let plain: T;
  try {
    const data = JSON.parse(readFileSync(plainFile, "utf8")) as unknown;
    if (!kind.valid(data)) throw new Error("not the record it should be");
    plain = data;
  } catch (err) {
    console.error(`Could not read ${path.basename(plainFile)}`, err);
    if (seal) {
      const aside = sealAside(plainFile, `${file}.unreadable-${Date.now()}`, vault);
      if (aside) options.setAside?.(path.basename(aside));
    }
    return sealed;
  }
  const data = sealed === undefined ? plain : kind.merge(sealed, plain);
  if (!seal) return data;
  try {
    writeSealed(file, vault, data);
    if (JSON.stringify(openSealed(file, vault, kind)) !== JSON.stringify(data)) throw new Error(`${path.basename(file)} didn't read back as it was written`);
    rmSync(plainFile, { force: true });
  } catch (err) {
    if (vaultUnavailable(err)) throw err;
    console.error(`Could not seal ${path.basename(plainFile)}; it is kept as it is until it can be`, err);
  }
  return data;
}

/**
 * Keeps the plaintext file `plainFile`, which can't be read as its record, as it is but sealed, in
 * `aside`, and removes it: what an older version set aside, or a copy damaged since. Returns
 * `aside`, or null where it couldn't be sealed (the plaintext then stays).
 */
export function sealAside(plainFile: string, aside: string, vault: Vault): string | null {
  try {
    writeAtomic(aside, vault.encrypt(readFileSync(plainFile, "utf8")));
    rmSync(plainFile, { force: true });
    return aside;
  } catch (err) {
    if (vaultUnavailable(err)) throw err;
    console.error(`Could not seal ${path.basename(plainFile)} aside`, err);
    return null;
  }
}

/** An email address as a record keys it: salted, hashed, as the ledger and the code record do. */
export function saltedKey(salt: string, email: string): string {
  return createHash("sha256").update(`${salt}:${email.trim().toLowerCase()}`).digest("hex");
}

/**
 * `key`, an address hashed with `from`'s salt, as `to`'s salt hashes it, where it is one of
 * `emails`: an older version that found no plaintext record started one with a salt of its own.
 * A key of no address known stays as it is: never matched again, but kept.
 */
export function rekeyed(key: string, from: string, to: string, emails: readonly string[]): string {
  if (from === to) return key;
  const email = emails.find((e) => saltedKey(from, e) === key);
  return email === undefined ? key : saltedKey(to, email);
}
