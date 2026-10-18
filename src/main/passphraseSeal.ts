import { createCipheriv, createDecipheriv, randomBytes, scrypt } from "node:crypto";

/**
 * Sealing with a passphrase the user picks, for the move file (moveFile.ts) and the backup
 * (backup.ts): a key is derived from the passphrase by scrypt (memory-hard, 128 MiB) with a random
 * salt, and the bytes are sealed with AES-256-GCM under a random IV. What is sealed is a header line
 * of JSON (its format, version, how it was locked) then the sealed bytes and GCM's tag; the header
 * is the cipher's additional data, so a changed byte anywhere, the header's included, fails to
 * open as a wrong passphrase does.
 */

/** scrypt's cost: 128 MiB and about half a second for each key made. */
export const SCRYPT_COST = { N: 2 ** 17, r: 8, p: 1 } as const;
export type ScryptCost = { N: number; r: number; p: number };
/** The cheapest and dearest a header may ask for: a made-up one can't make opening it take gigabytes, nor a weak key. */
const N_RANGE = [2 ** 15, 2 ** 18] as const;
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const SALT_BYTES = 16;
/** The longest header line read. */
const HEADER_MAX = 4096;

/** How the key was made, as a header says it. */
export interface Kdf extends ScryptCost {
  name: "scrypt";
  /** Base64. */
  salt: string;
}

/** A new random salt and `cost`, as a header says them. */
export function newKdf(cost: ScryptCost = SCRYPT_COST): Kdf {
  return { name: "scrypt", ...cost, salt: randomBytes(SALT_BYTES).toString("base64") };
}

/** The key `passphrase` makes with `kdf`'s salt and cost. */
export function deriveKey(passphrase: string, kdf: Kdf): Promise<Buffer> {
  const cost = { N: kdf.N, r: kdf.r, p: kdf.p };
  return new Promise((resolve, reject) =>
    scrypt(passphrase.normalize("NFC"), Buffer.from(kdf.salt, "base64"), KEY_BYTES, { ...cost, maxmem: 256 * cost.N * cost.r + 16 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))));
}

/** Whether `kdf` is one a header may ask for: scrypt, its cost in range, with a salt. */
export function fairKdf(kdf: unknown): kdf is Kdf {
  const k = kdf as Partial<Kdf> | null;
  return !!k && k.name === "scrypt" && Number.isInteger(k.N) && (k.N! & (k.N! - 1)) === 0 && k.N! >= N_RANGE[0] && k.N! <= N_RANGE[1] && k.r === 8 && k.p === 1 && typeof k.salt === "string" && Buffer.from(k.salt, "base64").length >= SALT_BYTES;
}

/** `plain` sealed under `key`: `header`'s line (with the cipher and a new IV added), then the sealed bytes and the tag. */
export function sealWith(header: Record<string, unknown>, key: Buffer, plain: Buffer | string): Buffer {
  const iv = randomBytes(IV_BYTES);
  const head = Buffer.from(`${JSON.stringify({ ...header, cipher: "aes-256-gcm", iv: iv.toString("base64") })}\n`);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(head);
  const sealed = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([head, sealed, cipher.getAuthTag()]);
}

/** What sealed bytes are, split: the header read, its line's bytes, and the sealed bytes after it. */
export interface Sealed<H> {
  header: H;
  head: Buffer;
  body: Buffer;
}

/**
 * `bytes` split into its header line, read as JSON, and the sealed bytes after it; null for bytes
 * with no such line (or more than `maxBytes`). Nothing is checked of what the header says.
 */
export function splitSealed<H extends Record<string, unknown>>(bytes: Buffer, maxBytes: number): Sealed<H> | null {
  if (bytes.length > maxBytes) return null;
  const end = bytes.indexOf(0x0a);
  if (end < 0 || end > HEADER_MAX) return null;
  let header: H;
  try {
    header = JSON.parse(bytes.subarray(0, end).toString("utf8")) as H;
  } catch {
    return null;
  }
  if (!header || typeof header !== "object" || Array.isArray(header)) return null;
  return { header, head: bytes.subarray(0, end + 1), body: bytes.subarray(end + 1) };
}

/** Whether `sealed`'s header says a fair way it was sealed (the cipher, its IV, and a key made fairly) and its body is long enough to be sealed bytes. */
export function fairlySealed(sealed: Sealed<Record<string, unknown>>): boolean {
  const { header, body } = sealed;
  return header.cipher === "aes-256-gcm" && typeof header.iv === "string" && Buffer.from(header.iv, "base64").length === IV_BYTES && fairKdf(header.kdf) && body.length > TAG_BYTES;
}

/** The bytes `sealed` holds, opened with `key`; null for a wrong key, or any byte changed. */
export function openWith(sealed: Sealed<Record<string, unknown>>, key: Buffer): Buffer | null {
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(String(sealed.header.iv), "base64"));
  decipher.setAAD(sealed.head);
  decipher.setAuthTag(sealed.body.subarray(sealed.body.length - TAG_BYTES));
  try {
    return Buffer.concat([decipher.update(sealed.body.subarray(0, sealed.body.length - TAG_BYTES)), decipher.final()]);
  } catch {
    return null;
  }
}
