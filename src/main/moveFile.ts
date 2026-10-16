import { createCipheriv, createDecipheriv, randomBytes, scrypt } from "node:crypto";
import { profileLimitNote } from "../shared/plan";
import type { MoveImportChoice, MoveImportPreview, MovePreviewProfile, ProfileLimit, ProfileRef } from "../shared/types";
import { isDone, isLedger, ledgerRecords } from "./ledger";

/**
 * The move file (docs/moving-computers.md): one file holding the account's profiles, for the user
 * to carry to a new computer themselves (a USB stick, AirDrop, an email to themselves) and import
 * there. Each profile's values (every field, its passwords, saved site passwords and Site
 * questions answers) and its site ledger (which sites have accounts, and how each run ended) are
 * in it; its Gmail connection and client, its YOLO history and anything of this computer or its
 * sign-in are not, as Gmail is connected again on the new one.
 *
 * It is locked with a passphrase the user picks, never kept: a key is derived from it by scrypt
 * (memory-hard, 128 MiB) with a random salt, and the profiles are sealed with AES-256-GCM under a
 * random IV. The file is a header line of JSON (its format, version and how it was locked), then
 * the sealed bytes and GCM's tag; the header is the cipher's additional data, so a changed byte
 * anywhere, the header's included, fails as a wrong passphrase does, and nothing is imported.
 */

export const MOVE_FILE_EXTENSION = "oneprofile";
const FORMAT = "oneprofile-move";
/** The version this app writes, and the newest it reads. */
export const MOVE_FILE_VERSION = 1;

/** scrypt's cost: 128 MiB and about half a second, once for the export and once for the import. */
export const SCRYPT_COST = { N: 2 ** 17, r: 8, p: 1 } as const;
/** The cheapest and dearest a file may ask for: a made-up header can't make an import take gigabytes, nor a weak key. */
const N_RANGE = [2 ** 15, 2 ** 18] as const;
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** A move file is a few hundred kilobytes; anything far bigger isn't one. */
export const MOVE_FILE_MAX_BYTES = 64 * 1024 * 1024;

interface Header {
  format: typeof FORMAT;
  version: number;
  kdf: { name: "scrypt"; N: number; r: number; p: number; salt: string };
  cipher: "aes-256-gcm";
  iv: string;
}

/** One profile as the file carries it: its name, its values as saved (null for one never filled in), and its site ledger's (null for none). */
export interface MovedProfile {
  name: string;
  profile: Record<string, unknown> | null;
  ledger: Record<string, unknown> | null;
}

/** What the file holds, sealed. */
export interface MovePayload {
  exportedAt: string;
  appVersion: string;
  profiles: MovedProfile[];
}

/** Why a move file can't be imported, in the user's words: nothing was changed. */
export class MoveFileError extends Error {
  constructor(
    readonly code: "not-a-move-file" | "newer-version" | "wrong-passphrase" | "damaged",
    message: string,
  ) {
    super(message);
  }
}

const NOTHING = "Nothing was imported.";
const notMoveFile = () => new MoveFileError("not-a-move-file", `This isn't a OneProfile move file. Choose the .${MOVE_FILE_EXTENSION} file you exported on your other computer. ${NOTHING}`);
const damaged = () => new MoveFileError("damaged", `This move file is damaged, so it can't be opened. Export it again on your other computer. ${NOTHING}`);

function deriveKey(passphrase: string, salt: Buffer, cost: { N: number; r: number; p: number }): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(passphrase.normalize("NFC"), salt, KEY_BYTES, { ...cost, maxmem: 256 * cost.N * cost.r + 16 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))));
}

/** `payload` locked with `passphrase`: the file's bytes. `cost` is scrypt's, SCRYPT_COST but in tests. */
export async function sealMoveFile(payload: MovePayload, passphrase: string, cost: { N: number; r: number; p: number } = SCRYPT_COST): Promise<Buffer> {
  const salt = randomBytes(16);
  const iv = randomBytes(IV_BYTES);
  const header: Header = { format: FORMAT, version: MOVE_FILE_VERSION, kdf: { name: "scrypt", ...cost, salt: salt.toString("base64") }, cipher: "aes-256-gcm", iv: iv.toString("base64") };
  const head = Buffer.from(`${JSON.stringify(header)}\n`);
  const key = await deriveKey(passphrase, salt, cost);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(head);
  const sealed = Buffer.concat([cipher.update(JSON.stringify(payload)), cipher.final()]);
  return Buffer.concat([head, sealed, cipher.getAuthTag()]);
}

/**
 * The header of the move file `bytes`, checked before any passphrase is asked for: a file that
 * isn't one, or one a newer app made, is refused at once.
 */
export function readMoveHeader(bytes: Buffer): { header: Header; head: Buffer; body: Buffer } {
  if (bytes.length > MOVE_FILE_MAX_BYTES) throw notMoveFile();
  const end = bytes.indexOf(0x0a);
  if (end < 0 || end > 4096) throw notMoveFile();
  let header: Header;
  try {
    header = JSON.parse(bytes.subarray(0, end).toString("utf8")) as Header;
  } catch {
    throw notMoveFile();
  }
  if (header?.format !== FORMAT) throw notMoveFile();
  if (!Number.isInteger(header.version) || header.version < 1) throw damaged();
  if (header.version > MOVE_FILE_VERSION) throw new MoveFileError("newer-version", `This move file was made by a newer version of OneProfile. Update OneProfile on this computer, then import it again. ${NOTHING}`);
  const { kdf } = header;
  const fair = kdf?.name === "scrypt" && Number.isInteger(kdf.N) && (kdf.N & (kdf.N - 1)) === 0 && kdf.N >= N_RANGE[0] && kdf.N <= N_RANGE[1] && kdf.r === 8 && kdf.p === 1 && typeof kdf.salt === "string";
  if (!fair || header.cipher !== "aes-256-gcm" || typeof header.iv !== "string") throw damaged();
  const body = bytes.subarray(end + 1);
  if (body.length <= TAG_BYTES || Buffer.from(header.iv, "base64").length !== IV_BYTES || Buffer.from(kdf.salt, "base64").length < 16) throw damaged();
  return { header, head: bytes.subarray(0, end + 1), body };
}

/** The profiles in the move file `bytes`, opened with `passphrase`; a wrong one, or any byte changed, throws "wrong-passphrase". */
export async function openMoveFile(bytes: Buffer, passphrase: string): Promise<MovePayload> {
  const { header, head, body } = readMoveHeader(bytes);
  const key = await deriveKey(passphrase, Buffer.from(header.kdf.salt, "base64"), header.kdf);
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(header.iv, "base64"));
  decipher.setAAD(head);
  decipher.setAuthTag(body.subarray(body.length - TAG_BYTES));
  let text: string;
  try {
    text = Buffer.concat([decipher.update(body.subarray(0, body.length - TAG_BYTES)), decipher.final()]).toString("utf8");
  } catch {
    throw new MoveFileError("wrong-passphrase", `That passphrase doesn't open this file: it is mistyped, or the file was changed after it was exported. ${NOTHING}`);
  }
  return checkedPayload(text);
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/** The payload as opened, each part what a profile can hold: anything else is a damaged file (which a changed app could have written). */
function checkedPayload(text: string): MovePayload {
  let data: Partial<MovePayload>;
  try {
    data = JSON.parse(text) as Partial<MovePayload>;
  } catch {
    throw damaged();
  }
  if (!isObject(data) || !Array.isArray(data.profiles) || !data.profiles.length) throw damaged();
  const profiles = data.profiles.map((p): MovedProfile => {
    if (!isObject(p) || typeof p.name !== "string" || !p.name.trim()) throw damaged();
    if (p.profile !== null && !isObject(p.profile)) throw damaged();
    if (p.ledger !== null && !isLedger(p.ledger)) throw damaged();
    return { name: p.name, profile: p.profile, ledger: p.ledger };
  });
  return { exportedAt: typeof data.exportedAt === "string" ? data.exportedAt : "", appVersion: typeof data.appVersion === "string" ? data.appVersion : "", profiles };
}

/** A profile of the account's on this computer, as the import sees it: empty is one never filled in, with no site outcomes or Gmail; saved, one with details, which counts toward the plan's people. */
export interface ProfileHere extends ProfileRef {
  empty: boolean;
  saved: boolean;
}

/**
 * This computer's profiles that an import keeps, and those it takes the place of: where none of
 * them was ever filled in (the empty one a new computer makes at the first sign-in), they all make
 * way for the file's; otherwise every one stays, an empty one too, as the user may have made it.
 */
function split(here: readonly ProfileHere[]): { kept: ProfileHere[]; gone: ProfileHere[] } {
  const fresh = here.every((p) => p.empty);
  return { kept: fresh ? [] : [...here], gone: fresh ? [...here] : [] };
}

const sameName = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();

/** What the preview says of the file's profile `moved`: its counts, and this computer's profile of its name. */
function previewOf(moved: MovedProfile, kept: readonly ProfileHere[]): MovePreviewProfile {
  const profile = moved.profile ?? {};
  const email = typeof profile.email === "string" ? profile.email : "";
  const records = Object.values(ledgerRecords(moved.ledger, email));
  const passwords = isObject(profile.sitePasswords) ? Object.values(profile.sitePasswords).filter((v) => typeof v === "string" && v).length : 0;
  const questions = Array.isArray(profile.siteQuestions) ? profile.siteQuestions : [];
  const saved = Array.isArray(profile.savedAnswers) ? profile.savedAnswers : [];
  const same = kept.find((p) => sameName(p.name, moved.name));
  const answers = questions.filter((q) => isObject(q) && typeof q.answer === "string" && q.answer.trim()).length + saved.length;
  return {
    name: moved.name,
    details: moved.profile !== null,
    accounts: records.filter((r) => !!r.account).length,
    done: records.filter((r) => isDone(r) && !r.account).length,
    passwords,
    answers,
    sameAs: same?.name ?? null,
    sameAsSaved: same?.saved ?? false,
  };
}

/** The preview of `payload` from the file `file`, beside this computer's profiles `here`, under the plan's `limit`. */
export function previewImport(file: string, payload: MovePayload, here: readonly ProfileHere[], limit: ProfileLimit): MoveImportPreview {
  const { kept, gone } = split(here);
  return {
    file,
    exportedAt: payload.exportedAt,
    profiles: payload.profiles.map((p) => previewOf(p, kept)),
    kept: kept.filter((p) => p.saved).length,
    empty: gone.map((p) => p.name),
    limit,
  };
}

/** What an import does: the profiles added (each with a name no other has), those put in place of this computer's, and its empty ones removed. */
export interface ImportPlan {
  add: Array<{ name: string; from: MovedProfile }>;
  replace: Array<{ id: string; from: MovedProfile }>;
  remove: string[];
}

const NAME_LIMIT = 40;

/** `name`, or "name 2", "name 3"... (shortened to fit) where it is taken. */
function freeName(name: string, taken: readonly string[]): string {
  const clean = name.replace(/\s+/g, " ").trim().slice(0, NAME_LIMIT).trim();
  if (!taken.some((t) => sameName(t, clean))) return clean;
  for (let n = 2; ; n++) {
    const next = `${clean.slice(0, NAME_LIMIT - String(n).length - 1).trim()} ${n}`;
    if (!taken.some((t) => sameName(t, next))) return next;
  }
}

/**
 * What importing `payload` with `choices` (one each, in its order) does to this computer's
 * profiles `here`, under the plan's `limit`: a profile of the same name as one kept here is
 * added beside it under a free name, or replaces it, never silently; a new computer's empty
 * profile makes way (split). Throws, in words, for choices that don't fit the file or the plan's limit.
 */
export function planImport(payload: MovePayload, here: readonly ProfileHere[], choices: readonly MoveImportChoice[], limit: ProfileLimit): ImportPlan {
  if (choices.length !== payload.profiles.length || choices.some((c) => c !== "skip" && c !== "add" && c !== "replace")) throw new Error("Bad import request");
  const { kept, gone } = split(here);
  const plan: ImportPlan = { add: [], replace: [], remove: [] };
  const taken = kept.map((p) => p.name);
  const replaced = new Set<string>();
  // Replacing first, so a profile added beside another never takes a name a replaced one keeps.
  payload.profiles.forEach((moved, i) => {
    if (choices[i] !== "replace") return;
    const target = kept.find((p) => sameName(p.name, moved.name));
    if (!target) throw new Error(`No profile here is named "${moved.name}" to replace. Choose to add it instead.`);
    if (replaced.has(target.id)) throw new Error(`Only one profile of the file can replace "${target.name}".`);
    replaced.add(target.id);
    plan.replace.push({ id: target.id, from: moved });
  });
  payload.profiles.forEach((moved, i) => {
    if (choices[i] !== "add") return;
    const name = freeName(moved.name, taken);
    taken.push(name);
    plan.add.push({ name, from: moved });
  });
  if (!plan.add.length && !plan.replace.length) throw new Error("Choose at least one profile to import.");
  // Only profiles with details count toward the plan's people: a blank one here or in the file doesn't.
  const { max } = limit;
  const saved = kept.filter((p) => p.saved);
  const total = saved.filter((p) => !plan.replace.some((r) => r.id === p.id)).length + [...plan.add, ...plan.replace].filter(({ from }) => from.profile !== null).length;
  if (max !== null && total > max) {
    const room = Math.max(0, max - saved.length);
    throw new Error(`${profileLimitNote(limit)} This computer has ${saved.length} saved profile${saved.length === 1 ? "" : "s"}, so ${room ? `only ${room} more can be added` : "no more can be added"}: leave some out, or replace a profile of the same name.`);
  }
  plan.remove = gone.map((p) => p.id);
  return plan;
}
