import { msg } from "../shared/i18n";
import { randomBytes } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import type { Conflict, Snapshot, SyncedProfile } from "./backupMerge";
import { withoutWelcome } from "../shared/welcomeOffers";
import { isLedger } from "./ledger";
import { deriveKey, fairlySealed, type Kdf, newKdf, openWith, SCRYPT_COST, type Sealed, type ScryptCost, sealWith, splitSealed } from "./passphraseSeal";

/**
 * The account's backup as it is uploaded (docs/moving-computers.md, "Backup"): the profiles of the
 * account a move file carries (moveFile.ts), each with its sync id, sealed on the computer with a
 * key made from the backup passphrase the user picks (passphraseSeal.ts: scrypt, AES-256-GCM), so
 * the backend, which only keeps it, can never open it. Its header line says what it is, which
 * backup (an id made when the backup was turned on, the same for its every version) and how its key
 * is made, and is the cipher's additional data: a changed byte anywhere fails to open, as a wrong
 * passphrase does. What is sealed is the snapshot's JSON, gzipped.
 *
 * The key is made once a computer, when backup is turned on or the passphrase typed there, and
 * kept on the computer encrypted with its own key, as the profiles are (backupSync.ts), so each
 * upload after it needs no passphrase. The passphrase itself is never kept.
 */

const FORMAT = "oneprofile-backup";
/** The version this app writes, and the newest it reads. */
export const BACKUP_VERSION = 1;
/** The backend's largest (backend/src/lib/backups.ts MAX_BACKUP_BYTES). */
export const BACKUP_MAX_BYTES = 32 * 1024 * 1024;
/** The most a backup opens to: far past any, and short of what could exhaust the app's memory. */
const OPENED_MAX_BYTES = 512 * 1024 * 1024;

interface Header extends Record<string, unknown> {
  format: typeof FORMAT;
  version: number;
  backupId: string;
  kdf: Kdf;
  compression: "gzip";
  cipher: "aes-256-gcm";
  iv: string;
}

/** What a computer keeps to seal and open the account's backup: which backup, how its key was made, and the key. */
export interface BackupKey {
  backupId: string;
  kdf: Kdf;
  key: Buffer;
}

/** What a backup holds, sealed: the snapshot, when and by which version and computer it was made. */
export interface BackupPayload extends Snapshot {
  savedAt: string;
  appVersion: string;
  /** The computer that uploaded it, by the name the account's list of computers shows (deviceService.ts). */
  by: string;
}

/** Why a backup can't be opened, in the user's words. */
export class BackupError extends Error {
  constructor(
    readonly code: "not-a-backup" | "newer-version" | "wrong-passphrase" | "other-backup" | "damaged",
    message: string,
  ) {
    super(message);
  }
}

const damaged = () => new BackupError("damaged", msg("Your backup is damaged, so it can't be opened. Back up again from a computer whose profiles are right, or restore an earlier backup."));

/** A new backup's key, made from `passphrase` with a new salt: turning backup on. `cost` is scrypt's, SCRYPT_COST but in tests. */
export async function newBackupKey(passphrase: string, cost: ScryptCost = SCRYPT_COST): Promise<BackupKey> {
  const kdf = newKdf(cost);
  return { backupId: randomBytes(12).toString("hex"), kdf, key: await deriveKey(passphrase, kdf) };
}

/** The backup `bytes` split into its header and sealed bytes, the header checked before any passphrase is asked for. */
function readSealed(bytes: Buffer): Sealed<Header> {
  const sealed = splitSealed<Header>(bytes, BACKUP_MAX_BYTES);
  if (sealed?.header.format !== FORMAT) throw new BackupError("not-a-backup", msg("What the backup holds isn't a OneProfile backup, so it can't be opened."));
  const { version, backupId, compression } = sealed.header;
  if (!Number.isInteger(version) || version < 1) throw damaged();
  if (version > BACKUP_VERSION) throw new BackupError("newer-version", msg("Your backup was made by a newer version of OneProfile. Update OneProfile on this computer to restore it and keep it in sync."));
  if (!fairlySealed(sealed) || typeof backupId !== "string" || !/^[0-9a-f]{24}$/.test(backupId) || compression !== "gzip") throw damaged();
  return sealed;
}

/** The header of the backup `bytes`, checked: which backup it is and how its key is made. */
export function readBackupHeader(bytes: Buffer): Header {
  return readSealed(bytes).header;
}

/** The key `passphrase` makes for the backup `bytes`: what restoring it, or typing its passphrase again, keeps. */
export async function keyFor(bytes: Buffer, passphrase: string): Promise<BackupKey> {
  const header = readBackupHeader(bytes);
  return { backupId: header.backupId, kdf: header.kdf, key: await deriveKey(passphrase, header.kdf) };
}

/** Whether `key` is the one the backup `bytes` was sealed for: the same backup, its key made the same way. */
export function keyFits(bytes: Buffer, key: BackupKey): boolean {
  const header = readBackupHeader(bytes);
  return header.backupId === key.backupId && header.kdf.salt === key.kdf.salt && header.kdf.N === key.kdf.N;
}

/**
 * `payload` sealed with `key`: the bytes uploaded. Made without welcome offers whatever it is given,
 * as the last step before the upload: the privacy policy says nothing from the user's email reaches
 * OneProfile, and sealed is no exception.
 */
export function sealBackup(snapshot: BackupPayload, key: BackupKey): Buffer {
  const payload: BackupPayload = { ...snapshot, profiles: snapshot.profiles.map((p) => ({ ...p, ledger: withoutWelcome(p.ledger) })) };
  return sealWith({ format: FORMAT, version: BACKUP_VERSION, backupId: key.backupId, kdf: key.kdf, compression: "gzip" }, key.key, gzipSync(JSON.stringify(payload)));
}

/**
 * The backup `bytes` opened with `key`: "other-backup" where it is another backup than the key's
 * (made again elsewhere, with a new passphrase), "wrong-passphrase" where the key doesn't open it
 * (a passphrase mistyped, or a byte changed), "damaged" where what it holds isn't a backup's.
 */
export function openBackup(bytes: Buffer, key: BackupKey): BackupPayload {
  const sealed = readSealed(bytes);
  if (sealed.header.backupId !== key.backupId || sealed.header.kdf.salt !== key.kdf.salt) {
    throw new BackupError("other-backup", msg("Your backup was turned on again on another computer, with a new passphrase. Type that passphrase to keep this computer in sync with it."));
  }
  const opened = openWith(sealed, key.key);
  if (!opened) throw new BackupError("wrong-passphrase", msg("That passphrase doesn't open your backup: it is mistyped, or the backup was changed. Nothing was changed on this computer."));
  let text: string;
  try {
    text = gunzipSync(opened, { maxOutputLength: OPENED_MAX_BYTES }).toString("utf8");
  } catch {
    throw damaged();
  }
  return checkedPayload(text);
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
/** A sync id: a profile's local id where it was made (profiles.ts), or one made for a conflict's copy. */
export const SYNC_ID = /^[0-9a-z-]{1,64}$/;

/** The payload as opened, each part what a profile can hold, each sync id once: anything else is a damaged backup. */
function checkedPayload(text: string): BackupPayload {
  let data: Partial<BackupPayload>;
  try {
    data = JSON.parse(text) as Partial<BackupPayload>;
  } catch {
    throw damaged();
  }
  if (!isObject(data) || !Array.isArray(data.profiles) || !data.profiles.length) throw damaged();
  const ids = new Set<string>();
  const profiles = data.profiles.map((p): SyncedProfile => {
    if (!isObject(p) || typeof p.id !== "string" || !SYNC_ID.test(p.id) || ids.has(p.id) || typeof p.name !== "string" || !p.name.trim()) throw damaged();
    if (p.profile !== null && !isObject(p.profile)) throw damaged();
    if (p.ledger !== null && !isLedger(p.ledger)) throw damaged();
    ids.add(p.id);
    return { id: p.id, name: p.name, profile: p.profile, ledger: p.ledger };
  });
  const conflicts = (Array.isArray(data.conflicts) ? data.conflicts : []).filter((c): c is Conflict => isObject(c) && typeof c.kept === "string" && typeof c.copy === "string" && typeof c.by === "string" && typeof c.at === "string");
  const str = (value: unknown) => (typeof value === "string" ? value : "");
  return { savedAt: str(data.savedAt), appVersion: str(data.appVersion), by: str(data.by), profiles, conflicts };
}
