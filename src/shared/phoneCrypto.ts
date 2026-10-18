import { type Bytes, concat, fromBase64Url, fromUtf8, randomBytes, toBase64Url, toHex, utf8 } from "./bytes";

/**
 * The phone companion's end-to-end encryption (docs/aws-architecture.md, "The phone companion, as
 * built"), the same code on the computer (the main process) and the phone (src/phone/), with
 * WebCrypto alone: the backend relays what they say to each other and can read none of it.
 *
 * Pairing: the computer shows a short code (8 characters, 40 bits), which the user types on the
 * phone (or scans, as a QR code of the phone app's address with the code after its #, which no
 * server is sent). Each side makes an ECDH P-256 key pair for the pairing alone and sends its public
 * key through the backend with a proof that it knows the code: an HMAC with a key made from the
 * code (PBKDF2, slow on purpose), over the pairing and the public keys. Each checks the other's
 * proof, so the backend can't put a key of its own in either's place without the code, and couldn't
 * guess the code in the pairing's 10 minutes. Both then derive the pair's two keys from the ECDH
 * secret, which never leaves either: one for what the computer says to the phone, one for the other
 * way, each AES-256-GCM.
 *
 * A message is a box: its version, a random IV and the AES-GCM ciphertext of its JSON, with the
 * pair and its direction as additional data, so a box can't be sent back to its sender or to
 * another pair. Each message carries its own id and time, and the receiver drops one older than
 * MAX_AGE_MS or seen before (Received), so the backend can't replay a command.
 */

const subtle = () => globalThis.crypto.subtle;

/** The pairing code's characters: Crockford's base32 (no I, L, O or U), so it reads back as typed. */
export const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** How many characters a pairing code has: 40 bits. */
export const CODE_LENGTH = 8;
/** PBKDF2's iterations for the code's key: a fraction of a second on a phone, once a pairing. */
export const CODE_ITERATIONS = 300_000;
/** How long a pairing offer waits for the phone, ms: the backend's PAIRING_SECONDS. */
export const PAIRING_MS = 10 * 60_000;
/** How old a message may be, either way, ms: the computer's and phone's clocks may differ by a few minutes. */
export const MAX_AGE_MS = 10 * 60_000;

/** Which way a message goes: the computer's to the phone, or the phone's to the computer. */
export type Direction = "c2p" | "p2c";

/** A new pairing code, CODE_LENGTH random characters of CODE_ALPHABET. */
export function newPairingCode(): string {
  // 32 characters: each byte's low 5 bits pick one, uniformly.
  return [...randomBytes(CODE_LENGTH)].map((byte) => CODE_ALPHABET[byte & 31]).join("");
}

/** A code as typed, read as Crockford's base32 reads it (any case, dashes and spaces left out, O as 0, I and L as 1), or null for one that isn't a code. */
export function readPairingCode(typed: string): string | null {
  const code = typed.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return code.length === CODE_LENGTH && [...code].every((c) => CODE_ALPHABET.includes(c)) ? code : null;
}

/** A code as shown: two groups of four, "K7QM-3XRD". */
export function shownCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** A new pairing's id: 16 random bytes, base64url. */
export function newPairId(): string {
  return toBase64Url(randomBytes(16));
}

/** A pair id as made: 22 base64url characters. */
export const PAIR_ID = /^[A-Za-z0-9_-]{22}$/;

/** A public key as sent: a P-256 point, uncompressed (65 bytes), base64url. */
export const PUBLIC_KEY = /^[A-Za-z0-9_-]{87}$/;

/** A proof as sent: an HMAC-SHA-256, base64url. */
export const PROOF = /^[A-Za-z0-9_-]{43}$/;

/** The key a pairing's proofs are made with, from its code (PBKDF2-SHA-256), and its bytes, which the pair's keys are derived with too. */
export interface CodeKey {
  hmac: CryptoKey;
  bytes: Bytes;
}

/** The pairing `pairId`'s code key, from `code` (readPairingCode's). */
export async function codeKey(code: string, pairId: string): Promise<CodeKey> {
  const material = await subtle().importKey("raw", utf8(code), "PBKDF2", false, ["deriveBits"]);
  const bits = new Uint8Array(await subtle().deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: utf8(`oneprofile phone pairing|${pairId}`), iterations: CODE_ITERATIONS }, material, 256));
  const hmac = await subtle().importKey("raw", bits, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  return { hmac, bytes: bits };
}

/** What a side's proof is over: who it is, the pairing, and the public keys so far. */
const proofText = (parts: readonly string[]) => utf8(["oneprofile phone pairing v1", ...parts].join("|"));

/** The computer's proof: its public key, for the pairing. */
export const computerProofOf = (pairId: string, computerKey: string): string[] => ["computer", pairId, computerKey];
/** The phone's proof: its public key and the computer's, for the pairing. */
export const phoneProofOf = (pairId: string, computerKey: string, phoneKey: string): string[] => ["phone", pairId, computerKey, phoneKey];

/** A proof over `parts`, with the code's key. */
export async function proofOf(key: CodeKey, parts: readonly string[]): Promise<string> {
  return toBase64Url(new Uint8Array(await subtle().sign("HMAC", key.hmac, proofText(parts))));
}

/** Whether `proof` is the proof over `parts` with the code's key: false for one that isn't, or isn't base64url. */
export async function proofHolds(key: CodeKey, parts: readonly string[], proof: string): Promise<boolean> {
  if (!PROOF.test(proof)) return false;
  return subtle().verify("HMAC", key.hmac, fromBase64Url(proof), proofText(parts));
}

/** A pairing's own ECDH key pair: its private half, never extractable, and its public half as sent. */
export interface PairingKeys {
  privateKey: CryptoKey;
  publicKey: string;
}

export async function newPairingKeys(): Promise<PairingKeys> {
  const pair = (await subtle().generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"])) as CryptoKeyPair;
  const raw = new Uint8Array(await subtle().exportKey("raw", pair.publicKey));
  return { privateKey: pair.privateKey, publicKey: toBase64Url(raw) };
}

/** The pair's two keys, raw (32 bytes each), as each side keeps them: the computer's to the phone (`c2p`), and the phone's to the computer (`p2c`). */
export interface PairKeys {
  c2p: string;
  p2c: string;
}

/**
 * The pair's keys, from this side's pairing key and the other's public key: HKDF-SHA-256 of their
 * ECDH secret, salted with the code's key, one for each direction. Both sides come to the same.
 */
export async function pairKeysOf(mine: PairingKeys, theirs: string, pairId: string, code: CodeKey, computerKey: string, phoneKey: string): Promise<PairKeys> {
  if (!PUBLIC_KEY.test(theirs)) throw new Error("The other side's key isn't a P-256 public key");
  const other = await subtle().importKey("raw", fromBase64Url(theirs), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secret = new Uint8Array(await subtle().deriveBits({ name: "ECDH", public: other }, mine.privateKey, 256));
  const ikm = await subtle().importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  const derive = async (direction: Direction) =>
    toBase64Url(new Uint8Array(await subtle().deriveBits({ name: "HKDF", hash: "SHA-256", salt: code.bytes, info: utf8(`oneprofile phone v1|${direction}|${pairId}|${computerKey}|${phoneKey}`) }, ikm, 256)));
  return { c2p: await derive("c2p"), p2c: await derive("p2c") };
}

/** A pair's key for one direction, ready to seal or open with. */
export type BoxKey = CryptoKey;

/** The AES-GCM key of one of PairKeys' raw keys. */
export function boxKey(raw: string): Promise<BoxKey> {
  return subtle().importKey("raw", fromBase64Url(raw), "AES-GCM", false, ["encrypt", "decrypt"]);
}

/** The first byte of every box: its format. */
const BOX_VERSION = 1;

/** A box as sent: base64url, at most this long (a message's JSON at most about 36 KB). */
export const MAX_BOX_LENGTH = 49_152;
export const BOX = /^[A-Za-z0-9_-]{40,49152}$/;

/** The additional data a box is sealed with: its pair and direction. */
const aad = (pairId: string, direction: Direction) => utf8(`oneprofile phone v1|${pairId}|${direction}`);

/** What every message carries: its own id, and when it was sealed (ms since 1970, the sender's clock). */
export interface Envelope {
  id: string;
  at: number;
  t: string;
}

/** A new message's id: 12 random bytes, hex. */
export function newMessageId(): string {
  return toHex(randomBytes(12));
}

/**
 * `message`'s box for the pair `pairId`, going `direction`, sealed with `key` (that direction's):
 * it is given the time now, and an id (newMessageId) unless it has one, which the other side's
 * answer to it names.
 */
export async function seal(key: BoxKey, pairId: string, direction: Direction, message: { t: string; id?: string } & Record<string, unknown>, now = Date.now()): Promise<string> {
  const iv = randomBytes(12);
  const id = typeof message.id === "string" && /^[0-9a-f]{24}$/.test(message.id) ? message.id : newMessageId();
  const plain = utf8(JSON.stringify({ ...message, id, at: now }));
  const sealed = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv, additionalData: aad(pairId, direction) }, key, plain));
  const box = toBase64Url(concat(new Uint8Array([BOX_VERSION]), iv, sealed));
  if (box.length > MAX_BOX_LENGTH) throw new Error("The message is too big to send");
  return box;
}

/** The message in `box`, opened with `key`, or null where it isn't one sealed with it for this pair and direction (or isn't a message). */
export async function open(key: BoxKey, pairId: string, direction: Direction, box: string): Promise<(Envelope & Record<string, unknown>) | null> {
  try {
    if (!BOX.test(box)) return null;
    const bytes = fromBase64Url(box);
    if (bytes[0] !== BOX_VERSION || bytes.length < 1 + 12 + 16) return null;
    const plain = new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: bytes.subarray(1, 13), additionalData: aad(pairId, direction) }, key, bytes.subarray(13)));
    const message = JSON.parse(fromUtf8(plain)) as unknown;
    if (!message || typeof message !== "object" || Array.isArray(message)) return null;
    const { id, at, t } = message as Record<string, unknown>;
    if (typeof id !== "string" || !/^[0-9a-f]{24}$/.test(id) || typeof at !== "number" || !Number.isFinite(at) || typeof t !== "string") return null;
    return message as Envelope & Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * The messages a side has taken, by id, for MAX_AGE_MS: `fresh` says whether a message opened is
 * one to act on (sealed within MAX_AGE_MS of now, either way, and not seen before), and remembers it.
 * `taken` is what it remembers, by id and when, which a side that acts on commands keeps across its
 * restarts and gives back as `seen`: a message relayed again then is still one seen before.
 */
export class Received {
  private readonly seen = new Map<string, number>();

  constructor(
    private readonly now: () => number = Date.now,
    seen: Readonly<Record<string, number>> = {},
  ) {
    for (const [id, at] of Object.entries(seen)) if (typeof at === "number") this.seen.set(id, at);
  }

  taken(): Record<string, number> {
    return Object.fromEntries(this.seen);
  }

  fresh(message: Envelope): boolean {
    const now = this.now();
    for (const [id, at] of this.seen) if (now - at > 2 * MAX_AGE_MS) this.seen.delete(id);
    if (Math.abs(now - message.at) > MAX_AGE_MS || this.seen.has(message.id)) return false;
    this.seen.set(message.id, now);
    return true;
  }
}
