import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ProfileRef, ProfilesView } from "../shared/types";

/**
 * Several named profiles, each one person's: its encrypted profile (every field, password and
 * Site questions answer), Gmail connection, site ledger and YOLO history, under
 * userData/profiles/<id>/, and its own browser storage (a partition). Which profiles there are,
 * their names and the active one are in userData/profiles.bin, encrypted like the profiles. A
 * process uses one profile, the active one or --profile's, and reads nothing of the others, but a
 * spool runner (spool.ts), whose each run is in the profile its job names (withProfile).
 */

/** What encrypts every profile's files: Electron's safeStorage in the app, a stand-in in tests. */
export interface Vault {
  encrypt(text: string): Buffer;
  decrypt(data: Buffer): string;
}

interface Entry extends ProfileRef {
  /** Its browser storage: the first profile keeps the one the app had before there were several. */
  partition: string;
}

interface Index {
  version: 1;
  active: string;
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

function inUse(): Entry {
  const entry = runIn.getStore() ?? current;
  if (!entry) throw new Error("Profiles aren't open yet");
  return entry;
}

/** Writes `file` whole or not at all: a start cut short never finds half of it. */
function writeAtomic(file: string, data: Buffer | string): void {
  writeFileSync(`${file}.tmp`, data, { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
}

function readIndex(): Index {
  const index = JSON.parse(theVault().decrypt(readFileSync(indexPath()))) as Index;
  const entries = Array.isArray(index?.profiles) ? index.profiles : [];
  const profiles = entries.filter((p): p is Entry =>
    typeof p?.id === "string" && /^[0-9a-z-]+$/.test(p.id) && typeof p.name === "string" && typeof p.partition === "string");
  if (!profiles.length) throw new Error(`${INDEX} lists no profiles`);
  return { version: 1, active: profiles.some((p) => p.id === index.active) ? index.active : profiles[0]!.id, profiles };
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

/** Whether process `pid` still runs. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Runs `work` with userData's profiles to itself, so two starts at once don't both migrate them. */
function locked<T>(work: () => T): T {
  const lock = path.join(root, "profiles.lock");
  const deadline = Date.now() + 30_000;
  for (;;) {
    try {
      writeFileSync(lock, String(process.pid), { flag: "wx", mode: 0o600 });
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
    let holder = 0;
    let age = 0;
    try {
      holder = Number(readFileSync(lock, "utf8"));
      age = Date.now() - statSync(lock).mtimeMs;
    } catch {
      continue;
    }
    // One whose process is gone, or that was never written (its process ended at once), is let go.
    if (holder > 0 ? !alive(holder) : age > 10_000) {
      rmSync(lock, { force: true });
      continue;
    }
    if (Date.now() > deadline) throw new Error("Another Prequal Checker has been setting up the profiles for 30 s; try again once it has started");
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }
  try {
    return work();
  } finally {
    rmSync(lock, { force: true });
  }
}

/**
 * Opens the profiles in `userData`: migrates an older version's one profile first, and makes the
 * first profile, "Profile 1", in a new install. This process then uses the profile named `pick`
 * (--profile, any case), or else the active one; `pick` leaves the active one as it was.
 */
export function openProfiles(userData: string, store: Vault, pick?: string): void {
  root = userData;
  vault = store;
  current = null;
  mkdirSync(root, { recursive: true });
  const index = locked(() => {
    migrate();
    if (existsSync(indexPath())) return readIndex();
    const id = newId();
    const made: Index = { version: 1, active: id, profiles: [{ id, name: "Profile 1", partition: DEFAULT_PARTITION }] };
    writeIndex(made);
    return made;
  });
  const chosen = pick === undefined
    ? index.profiles.find((p) => p.id === index.active)!
    : index.profiles.find((p) => p.name.toLowerCase() === pick.replace(/\s+/g, " ").trim().toLowerCase());
  // Not named: the name given may be a profile value.
  if (!chosen) throw new Error(`--profile names none of the ${index.profiles.length} saved profiles; their names are in the profile card's list`);
  use(chosen);
}

/**
 * Runs `work` in the profile named `name` (any case), whatever the one in use: its folder, values,
 * Gmail connection, ledger and browser storage, for `work` and everything it starts. For a spool
 * runner, which runs several profiles' sites at once in one process.
 */
export function withProfile<T>(name: string, work: () => T): T {
  if (!current) throw new Error("Profiles aren't open yet");
  const wanted = name.replace(/\s+/g, " ").trim().toLowerCase();
  const entry = readIndex().profiles.find((p) => p.name.toLowerCase() === wanted);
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

/** Every profile by name, in the order they were made, and the one in use. */
export function profilesView(): ProfilesView {
  return { active: inUse().id, profiles: readIndex().profiles.map(({ id, name }) => ({ id, name })) };
}

function entryOf(index: Index, id: string): Entry {
  const entry = index.profiles.find((p) => p.id === id);
  if (!entry) throw new Error("That profile isn't there any more");
  return entry;
}

/** Makes profile `id` the one in use and the active one, remembered across restarts. */
export function switchProfile(id: string): void {
  const index = readIndex();
  const entry = entryOf(index, id);
  writeIndex({ ...index, active: id });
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
  const clean = cleanName(name, index.profiles);
  const from = inUse();
  const id = newId();
  const entry: Entry = { id, name: clean, partition: `persist:profile-${id}` };
  mkdirSync(dirOf(id), { recursive: true });
  const profile = path.join(dirOf(from.id), "profile.bin");
  if (copy && existsSync(profile)) {
    copyFileSync(profile, path.join(dirOf(id), "profile.bin.tmp"));
    renameSync(path.join(dirOf(id), "profile.bin.tmp"), path.join(dirOf(id), "profile.bin"));
  }
  prepare?.(dirOf(from.id), dirOf(id));
  writeIndex({ version: 1, active: id, profiles: [...index.profiles, entry] });
  use(entry);
}

export function renameProfile(id: string, name: string): void {
  const index = readIndex();
  const entry = entryOf(index, id);
  entry.name = cleanName(name, index.profiles.filter((p) => p.id !== id));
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
  entryOf(index, id);
  if (index.profiles.length === 1) throw new Error("This is your only profile, so it can't be deleted");
  const profiles = index.profiles.filter((p) => p.id !== id);
  const active = index.active === id ? profiles[0]!.id : index.active;
  writeIndex({ version: 1, active, profiles });
  rmSync(dirOf(id), { recursive: true, force: true });
  if (current?.id === id) use(profiles.find((p) => p.id === active)!);
}

/**
 * For --isolated: copies the profiles in `from` to the new userData `to` as encrypted files, the
 * list and each profile itself, without their Gmail tokens, ledgers or histories. An older
 * version's one profile is copied as it is, and migrated there once the app is ready.
 */
export function copyProfiles(from: string, to: string): void {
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
