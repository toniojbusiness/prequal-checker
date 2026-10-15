import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ProfileRef, ProfilesView } from "../shared/types";
import { withLock, writeAtomic } from "./files";

/**
 * Several named profiles, each one person's: its encrypted profile (every field, password and
 * Site questions answer), Gmail connection, site ledger and YOLO history, under
 * userData/profiles/<id>/, and its own browser storage (a partition). Which profiles there are,
 * their names, the OneProfile account each belongs to and each account's active one are in
 * userData/profiles.bin, encrypted like the profiles. A process uses one profile, its account's
 * active one or --profile's, and reads nothing of the others, but a spool runner (spool.ts), whose
 * each run is in the profile its job names (withProfile).
 *
 * Each profile is its account's alone on this computer (the account's Cognito user id): with no
 * account signed in no profile is in use and none is listed, and an account sees only its own. A
 * profile of no account yet (made before profiles had accounts, or listed again from its folder)
 * is claimed by the first account that signs in here; an account with none here gets a new empty
 * one. Signing out never deletes a profile: it stays on disk, encrypted, for its account.
 */

/** The code of the error a Vault throws when the OS can't encrypt or decrypt at all, as opposed to a damaged file. */
export const VAULT_UNAVAILABLE = "VAULT_UNAVAILABLE";

/** What encrypts every profile's files: Electron's safeStorage in the app, a stand-in in tests. */
export interface Vault {
  encrypt(text: string): Buffer;
  decrypt(data: Buffer): string;
}

interface Entry extends ProfileRef {
  /** Its browser storage: the first profile keeps the one the app had before there were several. */
  partition: string;
  /** The account it belongs to (its Cognito user id); none until an account signs in here and claims it. */
  owner?: string;
}

interface Index {
  version: 1;
  /** The profile last made active, by any account. */
  active: string;
  /** Each account's active profile, by its user id. */
  actives?: Record<string, string>;
  profiles: Entry[];
}

const INDEX = "profiles.bin";
const DIR = "profiles";
/** Where the first start of this version moves the one profile's files older versions kept. */
export const BACKUP = "backup-before-profiles";
/** Those files, at the top of userData. */
const OLD_FILES = ["profile.bin", "gmail.bin", "site-ledger.json", "site-ledger-test.json", "yolo-runs"];
/** In profiles/ while the migration that made it hasn't been saved in profiles.bin yet. */
const MIGRATING = ".migrating";
const DEFAULT_PARTITION = "persist:profile-default";
const NAME_LIMIT = 40;

let root = "";
let vault: Vault | null = null;
let current: Entry | null = null;
/** The account whose profiles this process uses, or null while none is signed in. */
let account: string | null = null;
/** The profile a spool runner's run is in, for that run and all it starts (withProfile). */
const runIn = new AsyncLocalStorage<Entry>();

function indexPath(): string {
  return path.join(root, INDEX);
}

function dirOf(id: string): string {
  return path.join(root, DIR, id);
}

function newId(): string {
  return randomBytes(6).toString("hex");
}

function theVault(): Vault {
  if (!vault) throw new Error("Profiles aren't open yet");
  return vault;
}

/** Thrown for a profile asked for while no account is signed in: the sidebar's and the spool's refusals say it. */
export const SIGNED_OUT = "Sign in to your OneProfile account to use your profiles.";

function inUse(): Entry {
  const entry = runIn.getStore() ?? current;
  if (!entry) throw new Error(vault && !account ? SIGNED_OUT : "Profiles aren't open yet");
  return entry;
}

/** The profiles of the account signed in. */
function owned(index: Index): Entry[] {
  return account ? index.profiles.filter((p) => p.owner === account) : [];
}

function readIndex(): Index {
  const index = JSON.parse(theVault().decrypt(readFileSync(indexPath()))) as Index;
  const entries = Array.isArray(index?.profiles) ? index.profiles : [];
  const profiles = entries.filter((p): p is Entry =>
    typeof p?.id === "string" && /^[0-9a-z-]+$/.test(p.id) && typeof p.name === "string" && typeof p.partition === "string" && (p.owner === undefined || typeof p.owner === "string"));
  if (!profiles.length) throw new Error(`${INDEX} lists no profiles`);
  const actives = index.actives && typeof index.actives === "object" ? index.actives : {};
  return { version: 1, active: profiles.some((p) => p.id === index.active) ? index.active : profiles[0]!.id, actives, profiles };
}

function writeIndex(index: Index): void {
  writeAtomic(indexPath(), theVault().encrypt(JSON.stringify(index)));
}

/** A profile's name as kept: spaces tidied, at most NAME_LIMIT characters, none other's (any case). */
export function cleanName(name: unknown, others: readonly ProfileRef[]): string {
  const clean = String(name ?? "").replace(/\s+/g, " ").trim();
  if (!clean) throw new Error("Give the profile a name");
  if (clean.length > NAME_LIMIT) throw new Error(`A profile's name can be ${NAME_LIMIT} characters at most`);
  if (others.some((p) => p.name.toLowerCase() === clean.toLowerCase())) throw new Error("Another profile already has that name");
  return clean;
}

/** The migrated profile's name: its first name, or "Profile 1" without one (or a profile that can't be read). */
function nameFrom(profileFile: string): string {
  try {
    const first = (JSON.parse(theVault().decrypt(readFileSync(profileFile))) as { firstName?: unknown }).firstName;
    const name = typeof first === "string" ? first.replace(/\s+/g, " ").trim().slice(0, NAME_LIMIT).trim() : "";
    return name || "Profile 1";
  } catch {
    return "Profile 1";
  }
}

/**
 * Turns the one profile older versions kept at the top of userData, and its ledger, YOLO history,
 * Site questions and Gmail token, into the first profile, keeping every value. Its files are first
 * moved, one rename each, into backup-before-profiles/, which is kept; the profile is then copied
 * from there, and profiles.bin written last, so a start cut short at any point does the rest
 * again, and a start after it does nothing.
 */
function migrate(): void {
  if (existsSync(indexPath())) {
    rmSync(path.join(root, DIR, MIGRATING), { force: true });
    return;
  }
  const backup = path.join(root, BACKUP);
  if (!existsSync(backup)) {
    const partial = `${backup}.partial`;
    const old = OLD_FILES.filter((f) => existsSync(path.join(root, f)));
    if (!old.length && !existsSync(partial)) return;
    mkdirSync(partial, { recursive: true });
    for (const f of old) renameSync(path.join(root, f), path.join(partial, f));
    renameSync(partial, backup);
  }
  const profiles = path.join(root, DIR);
  if (existsSync(profiles)) {
    // Only a migration's own copy, never saved: anything else there isn't this code's to remove.
    if (!existsSync(path.join(profiles, MIGRATING))) throw new Error(`${profiles} is there without ${INDEX}, so the profile in ${backup} wasn't moved into it`);
    rmSync(profiles, { recursive: true, force: true });
  }
  const staging = `${profiles}.partial`;
  rmSync(staging, { recursive: true, force: true });
  const id = newId();
  mkdirSync(path.join(staging, id), { recursive: true });
  writeFileSync(path.join(staging, MIGRATING), "");
  for (const f of OLD_FILES) {
    if (existsSync(path.join(backup, f))) cpSync(path.join(backup, f), path.join(staging, id, f), { recursive: true });
  }
  renameSync(staging, profiles);
  writeIndex({ version: 1, active: id, profiles: [{ id, name: nameFrom(path.join(profiles, id, "profile.bin")), partition: DEFAULT_PARTITION }] });
  rmSync(path.join(profiles, MIGRATING), { force: true });
}

/** Runs `work` with userData's profiles to itself, so two starts at once don't both migrate them. */
function locked<T>(work: () => T): T {
  return withLock(path.join(root, "profiles.lock"), work, { waitMs: 30_000, message: "Another OneProfile has been setting up the profiles for 30 s; try again once it has started" });
}

/**
 * Opens the profiles in `userData`: migrates an older version's one profile first. This process
 * then uses `owner`'s profiles (useAccount): the one named `pick` (--profile, any case), or else
 * its active one; none while `owner` is null, no account being signed in.
 */
export function openProfiles(userData: string, store: Vault, owner: string | null, pick?: string): string | undefined {
  root = userData;
  vault = store;
  current = null;
  account = null;
  mkdirSync(root, { recursive: true });
  let notice: string | undefined;
  locked(() => {
    // Gone, with profiles still saved (and no migration to do or part done): the list is made
    // again from them, never a new empty one.
    if (!existsSync(indexPath()) && !existsSync(path.join(root, DIR, MIGRATING)) && !OLD_FILES.some((f) => existsSync(path.join(root, f)))) {
      const rebuilt = rebuildIndex(null);
      if (rebuilt) {
        notice = `The list of profiles was missing, so it was made again from the ${rebuilt.profiles.length === 1 ? "profile" : `${rebuilt.profiles.length} profiles`} saved, each named by its first name. Rename them in the profile menu if they were named otherwise.`;
        return;
      }
    }
    migrate();
    if (!existsSync(indexPath())) return;
    try {
      readIndex();
    } catch (err) {
      if ((err as { code?: unknown }).code === VAULT_UNAVAILABLE) throw err;
      const rebuilt = rebuildIndex(err);
      if (!rebuilt) throw err;
      notice = `The list of profiles couldn't be read, so it was made again from the ${rebuilt.profiles.length === 1 ? "profile" : `${rebuilt.profiles.length} profiles`} saved, each named by its first name; nothing in them was lost. Rename them in the profile menu if they were named otherwise. The old list is kept as ${INDEX}.unreadable.`;
    }
  });
  useAccount(owner, pick);
  return notice;
}

/**
 * From now on this process uses the profiles of `owner` (an account's Cognito user id), the account
 * signed in: the one named `pick` (any case), or else its active one; `pick` leaves the active one
 * as it was. Profiles of no account yet become `owner`'s, and an account with none here gets a new
 * empty "Profile 1". With `owner` null (signed out) no profile is in use and none is listed.
 */
export function useAccount(owner: string | null, pick?: string): void {
  theVault();
  current = null;
  account = owner;
  if (!owner) return;
  const index = locked(() => {
    const read: Index = existsSync(indexPath()) ? readIndex() : { version: 1, active: "", actives: {}, profiles: [] };
    let changed = !existsSync(indexPath());
    for (const entry of read.profiles) {
      if (entry.owner !== undefined) continue;
      entry.owner = owner;
      changed = true;
    }
    if (!owned(read).length) {
      const id = newId();
      // A new install's first profile keeps the browser storage the app always had; another account's, its own.
      const partition = read.profiles.some((p) => p.partition === DEFAULT_PARTITION) ? `persist:profile-${id}` : DEFAULT_PARTITION;
      read.profiles.push({ id, name: "Profile 1", partition, owner });
      read.actives = { ...read.actives, [owner]: id };
      if (!read.active) read.active = id;
      changed = true;
    }
    if (changed) writeIndex(read);
    return read;
  });
  const mine = owned(index);
  const chosen = pick === undefined
    ? (mine.find((p) => p.id === index.actives?.[owner]) ?? mine.find((p) => p.id === index.active) ?? mine[0]!)
    : mine.find((p) => p.name.toLowerCase() === pick.replace(/\s+/g, " ").trim().toLowerCase());
  // Not named: the name given may be a profile value.
  if (!chosen) throw new Error(`--profile names none of the ${mine.length} saved profiles; their names are in the profile card's list`);
  use(chosen);
}

/** The account whose profiles are in use, or null while none is signed in. */
export function profilesAccount(): string | null {
  return account;
}

/**
 * The list of profiles made again from the profile folders in profiles/ (each with its profile),
 * for a profiles.bin that is gone or that `damaged` says can't be read, which is kept aside: each
 * named by its first name, oldest first and active, in the browser storage it had (its own
 * Partitions/ folder, or else the first profile's default one). Null with no profile folders.
 */
function rebuildIndex(damaged: unknown): Index | null {
  const dir = path.join(root, DIR);
  const born = (id: string) => {
    try {
      return statSync(path.join(dir, id)).birthtimeMs;
    } catch {
      return 0;
    }
  };
  const ids = (existsSync(dir) ? readdirSync(dir) : [])
    .filter((id) => /^[0-9a-z-]+$/.test(id) && existsSync(path.join(dir, id, "profile.bin")))
    .sort((a, b) => born(a) - born(b) || a.localeCompare(b));
  if (!ids.length) return null;
  if (damaged) {
    console.error(`Could not read ${INDEX}; making it again from the profile folders`, damaged);
    renameSync(indexPath(), `${indexPath()}.unreadable`);
  }
  const profiles: Entry[] = [];
  let defaultTaken = false;
  for (const id of ids) {
    const own = existsSync(path.join(root, "Partitions", `profile-${id}`));
    const partition = own || defaultTaken ? `persist:profile-${id}` : DEFAULT_PARTITION;
    if (partition === DEFAULT_PARTITION) defaultTaken = true;
    const first = nameFrom(path.join(dir, id, "profile.bin"));
    let name = first;
    for (let n = 2; profiles.some((p) => p.name.toLowerCase() === name.toLowerCase()); n++) name = `${first} ${n}`;
    profiles.push({ id, name, partition });
  }
  const index: Index = { version: 1, active: profiles[0]!.id, profiles };
  writeIndex(index);
  return index;
}

/**
 * Runs `work` in the profile named `name` (any case), whatever the one in use: its folder, values,
 * Gmail connection, ledger and browser storage, for `work` and everything it starts. For a spool
 * runner, which runs several profiles' sites at once in one process.
 */
export function withProfile<T>(name: string, work: () => T): T {
  if (!current) throw new Error(vault && !account ? SIGNED_OUT : "Profiles aren't open yet");
  const wanted = name.replace(/\s+/g, " ").trim().toLowerCase();
  const entry = owned(readIndex()).find((p) => p.name.toLowerCase() === wanted);
  // Not named: the name given may be a profile value.
  if (!entry) throw new Error("The job names none of the saved profiles; their names are in the profile card's list");
  mkdirSync(dirOf(entry.id), { recursive: true });
  return runIn.run(entry, work);
}

function use(entry: Entry): void {
  mkdirSync(dirOf(entry.id), { recursive: true });
  current = entry;
}

/** The folder of the profile in use, for its files. */
export function profileDir(): string {
  return dirOf(inUse().id);
}

export function profileId(): string {
  return inUse().id;
}

/** The browser storage of the profile in use. */
export function profilePartition(): string {
  return inUse().partition;
}

export function profileVault(): Vault {
  return theVault();
}

/** Every profile of the account by name, in the order they were made, and the one in use. */
export function profilesView(): ProfilesView {
  return { active: inUse().id, profiles: owned(readIndex()).map(({ id, name }) => ({ id, name })) };
}

/** Profile `id`, the account's: another account's is as good as not there. */
function entryOf(index: Index, id: string): Entry {
  const entry = owned(index).find((p) => p.id === id);
  if (!entry) throw new Error("That profile isn't there any more");
  return entry;
}

/** Makes profile `id` the one in use and the active one, remembered across restarts. */
export function switchProfile(id: string): void {
  const index = readIndex();
  const entry = entryOf(index, id);
  writeIndex({ ...index, active: id, actives: { ...index.actives, [entry.owner!]: id } });
  use(entry);
}

/**
 * Adds a profile named `name`, blank, or with `copy` a copy of the one in use's values (every
 * field, password and Site questions answer, not its ledger, history or Gmail connection), and
 * switches to it. `prepare(from, to)` fills in more of its folder (the Gmail client) before it is
 * saved, so a start cut short never finds it half made.
 */
export function addProfile(name: string, copy: boolean, prepare?: (from: string, to: string) => void): void {
  const index = readIndex();
  const clean = cleanName(name, owned(index));
  const from = inUse();
  const id = newId();
  const entry: Entry = { id, name: clean, partition: `persist:profile-${id}`, owner: from.owner! };
  mkdirSync(dirOf(id), { recursive: true });
  const profile = path.join(dirOf(from.id), "profile.bin");
  if (copy && existsSync(profile)) {
    copyFileSync(profile, path.join(dirOf(id), "profile.bin.tmp"));
    renameSync(path.join(dirOf(id), "profile.bin.tmp"), path.join(dirOf(id), "profile.bin"));
  }
  prepare?.(dirOf(from.id), dirOf(id));
  writeIndex({ ...index, active: id, actives: { ...index.actives, [entry.owner!]: id }, profiles: [...index.profiles, entry] });
  use(entry);
}

export function renameProfile(id: string, name: string): void {
  const index = readIndex();
  const entry = entryOf(index, id);
  entry.name = cleanName(name, owned(index).filter((p) => p.id !== id));
  writeIndex(index);
  if (current?.id === id) current = { ...current, name: entry.name };
}

/** Profile `id`'s folder and browser storage, for clearing what is kept outside it before it is deleted. */
export function profileStore(id: string): { dir: string; partition: string } {
  const entry = entryOf(readIndex(), id);
  return { dir: dirOf(id), partition: entry.partition };
}

/**
 * Deletes profile `id` and everything in its folder; never the last one. Deleting the one in use
 * switches to the first of the others.
 */
export function deleteProfile(id: string): void {
  const index = readIndex();
  const entry = entryOf(index, id);
  const mine = owned(index).filter((p) => p.id !== id);
  if (!mine.length) throw new Error("This is your only profile, so it can't be deleted");
  const profiles = index.profiles.filter((p) => p.id !== id);
  const ownActive = index.actives?.[entry.owner!];
  const next = ownActive && ownActive !== id && mine.some((p) => p.id === ownActive) ? ownActive : mine[0]!.id;
  const active = index.active === id ? next : index.active;
  writeIndex({ ...index, active, actives: { ...index.actives, [entry.owner!]: next }, profiles });
  rmSync(dirOf(id), { recursive: true, force: true });
  if (current?.id === id) use(mine.find((p) => p.id === next)!);
}

/**
 * Chromium's file in userData that, on Windows, holds the key safeStorage encrypts with (its
 * `os_crypt` entry, the key wrapped by DPAPI for this Windows user). macOS keeps it in the Keychain.
 */
const LOCAL_STATE = "Local State";

/**
 * For --isolated: copies the profiles in `from` to the new userData `to` as encrypted files, the
 * list and each profile itself, without their Gmail tokens, ledgers or histories. An older
 * version's one profile is copied as it is, and migrated there once the app is ready. On Windows
 * the key they are encrypted with goes too, alone, as `to` would otherwise get a new one, which
 * can't read them.
 */
export function copyProfiles(from: string, to: string, platform = process.platform): void {
  const localState = path.join(from, LOCAL_STATE);
  if (platform === "win32" && existsSync(localState)) {
    const key = (JSON.parse(readFileSync(localState, "utf8")) as { os_crypt?: unknown }).os_crypt;
    if (key) writeFileSync(path.join(to, LOCAL_STATE), JSON.stringify({ os_crypt: key }), { mode: 0o600 });
  }
  if (!existsSync(path.join(from, INDEX))) {
    if (existsSync(path.join(from, "profile.bin"))) copyFileSync(path.join(from, "profile.bin"), path.join(to, "profile.bin"));
    return;
  }
  copyFileSync(path.join(from, INDEX), path.join(to, INDEX));
  const dir = path.join(from, DIR);
  for (const id of existsSync(dir) ? readdirSync(dir) : []) {
    const profile = path.join(dir, id, "profile.bin");
    if (!existsSync(profile)) continue;
    mkdirSync(path.join(to, DIR, id), { recursive: true });
    copyFileSync(profile, path.join(to, DIR, id, "profile.bin"));
  }
}
