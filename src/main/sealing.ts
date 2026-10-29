import { msg } from "../shared/i18n";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import type { YoloRun } from "../shared/types";
import { quotaFile, quotaKind } from "./codeQuota";
import { updateShared, withLock } from "./files";
import { HEALTH, healthFile } from "./healthCheck";
import { ledgerFile, ledgerKind } from "./ledger";
import { BACKUP as PROFILES_BACKUP, type Vault } from "./profiles";
import { type Kind, plainOf, readResult, sealAside, vaultUnavailable } from "./sealed";

/**
 * Each start's sweep of userData (sealed.ts): every result an older version kept in plaintext is
 * sealed, and in a customer's build no page shapes are kept.
 */

/** Where the sweep keeps a copy of what it seals, as it was, until all of it is sealed. */
export const SEALING_BACKUP = "backup-before-sealing";

/** A YOLO run's summary as a sealed record: of it and a plaintext copy beside it, the plaintext one, which only an older version still running it writes. */
export const YOLO_RUN: Kind<YoloRun> = {
  valid: (data): data is YoloRun => !!data && typeof (data as YoloRun).kind === "string" && Array.isArray((data as YoloRun).sites),
  merge: (_sealed, plain) => plain,
};

/** A plaintext result found, by its sealed file, and its kind. */
interface Found {
  file: string;
  kind: Kind<unknown>;
}

function entries(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

/** The profile email in `dir`'s profile.bin, which the ledger keys its records by, or null where it can't be read. */
function emailIn(dir: string, vault: Vault): string | null {
  try {
    const email = (JSON.parse(vault.decrypt(readFileSync(path.join(dir, "profile.bin")))) as { email?: unknown }).email;
    return typeof email === "string" && email.trim() ? email : null;
  } catch {
    return null;
  }
}

/** The folders that hold a profile's results: each profile's, and the backup the move to several profiles kept (profiles.ts). */
function profileFolders(userData: string): string[] {
  const profiles = path.join(userData, "profiles");
  return [...entries(profiles).map((id) => path.join(profiles, id)), path.join(userData, PROFILES_BACKUP)].filter((dir) => existsSync(dir));
}

/**
 * The results in `userData` an older version kept in plaintext: each with its sealed file and kind.
 * A profile's email (the ledger's and the code record's keys) is read only for a record found.
 */
function plaintextResults(userData: string, vault: Vault): Found[] {
  const found: Found[] = [];
  const folders = profileFolders(userData);
  const plain = (file: string) => existsSync(plainOf(file));
  if (plain(healthFile(userData))) found.push({ file: healthFile(userData), kind: HEALTH as Kind<unknown> });
  if (plain(quotaFile(userData))) {
    const emails = folders.map((dir) => emailIn(dir, vault)).filter((e): e is string => !!e);
    found.push({ file: quotaFile(userData), kind: quotaKind(emails) as Kind<unknown> });
  }
  for (const dir of folders) {
    for (const test of [false, true]) {
      if (plain(ledgerFile(dir, test))) found.push({ file: ledgerFile(dir, test), kind: ledgerKind(emailIn(dir, vault)) as Kind<unknown> });
    }
    const runs = path.join(dir, "yolo-runs");
    for (const name of entries(runs).filter((f) => f.endsWith(".json"))) found.push({ file: path.join(runs, name.replace(/\.json$/, ".bin")), kind: YOLO_RUN as Kind<unknown> });
  }
  return found;
}

/** The plaintext copies older versions set aside as unreadable (`<name>.json.unreadable-<time>`), each with where it goes sealed. */
function plaintextAsides(userData: string): Array<{ plain: string; sealed: string }> {
  const names = /^(site-ledger|site-ledger-test|health-check|code-quotas)\.json\.unreadable-(\d+)$/;
  return [userData, ...profileFolders(userData)].flatMap((dir) =>
    entries(dir)
      .map((name) => names.exec(name))
      .filter((m): m is RegExpExecArray => !!m)
      .map((m) => ({ plain: path.join(dir, m[0]), sealed: path.join(dir, `${m[1]}.bin.unreadable-${m[2]}`) })),
  );
}

/**
 * Copies what the sweep is about to seal into backup-before-sealing/, each file at its path within
 * userData, with the sealed file it may be merged into: made whole beside it, then named, so a
 * backup that is there is complete. One already there (a sweep cut short) is kept, as it holds the
 * plaintext as it was before any of it was sealed.
 */
function backUp(userData: string, files: string[]): void {
  const backup = path.join(userData, SEALING_BACKUP);
  if (existsSync(backup)) return;
  const partial = `${backup}.partial`;
  rmSync(partial, { recursive: true, force: true });
  for (const file of files.filter((f) => existsSync(f))) {
    const to = path.join(partial, path.relative(userData, file));
    mkdirSync(path.dirname(to), { recursive: true });
    cpSync(file, to);
  }
  mkdirSync(partial, { recursive: true });
  renameSync(partial, backup);
}

/**
 * Seals every result an older version kept in plaintext in `userData` (sealed.ts), with `vault`:
 * the health check, the code record, and each profile's ledgers and YOLO summaries, a plaintext copy
 * that can't be read kept sealed as it is. What it seals is first copied, as it was, to
 * backup-before-sealing/, which goes once nothing is left in plaintext; a sweep that fails part way
 * (a full disk) leaves what it didn't seal as it was, and the next start's goes on from there. In
 * a `customer` build, the page shapes older versions kept are removed. Returns what the user should
 * be told. Throws only where the vault is unavailable.
 *
 * Several processes share a userData (the app, a spool runner, command-line runs): the sweep holds
 * sealing.lock, and each file its own lock as it is sealed.
 */
export function sealUserData(userData: string, vault: Vault, customer: boolean): string[] {
  if (customer) rmSync(path.join(userData, "page-shapes"), { recursive: true, force: true });
  const backup = path.join(userData, SEALING_BACKUP);
  if (!plaintextResults(userData, vault).length && !plaintextAsides(userData).length) {
    // A sweep that sealed everything but was cut short before removing its backup.
    rmSync(backup, { recursive: true, force: true });
    return [];
  }
  return withLock(
    path.join(userData, "sealing.lock"),
    () => {
      const notices: string[] = [];
      const found = plaintextResults(userData, vault);
      const asides = plaintextAsides(userData);
      try {
        backUp(userData, [...found.flatMap(({ file }) => [file, plainOf(file)]), ...asides.map(({ plain }) => plain)]);
      } catch (err) {
        console.error("Could not back up the results before sealing them; they stay as they are", err);
        rmSync(`${backup}.partial`, { recursive: true, force: true });
        return [msg("Your saved outcomes couldn't be encrypted yet ({problem}), so they stay as they were. The app tries again at its next start.", { problem: err instanceof Error ? err.message : String(err) })];
      }
      for (const { file, kind } of found) {
        const setAside = (name: string) => notices.push(msg("An older copy of {file} couldn't be read. It is kept, encrypted, as {kept}.", { file: path.basename(file), kept: name }));
        try {
          // The plaintext file's lock, which the stores and older versions hold as they write it.
          updateShared(plainOf(file), () => {
            try {
              readResult(file, vault, kind, { setAside });
            } catch (err) {
              if (vaultUnavailable(err)) throw err;
              // A sealed copy that can't be opened is kept as it is, and the plaintext sealed in its place.
              const aside = `${file}.unreadable-${Date.now()}`;
              renameSync(file, aside);
              notices.push(msg("{file} couldn't be read, so it was made again from an older copy. The one that couldn't be read is kept as {kept}.", { file: path.basename(file), kept: path.basename(aside) }));
              readResult(file, vault, kind, { setAside });
            }
          });
        } catch (err) {
          if (vaultUnavailable(err)) throw err;
          console.error(`Could not seal ${path.basename(plainOf(file))}; it stays as it is`, err);
        }
      }
      for (const { plain, sealed } of asides) sealAside(plain, sealed, vault);
      if (!plaintextResults(userData, vault).length && !plaintextAsides(userData).length) rmSync(backup, { recursive: true, force: true });
      else notices.push(msg("Some of your saved outcomes couldn't be encrypted yet, so they stay as they were. The app tries again at its next start."));
      return notices;
    },
    // Each file is sealed with its own lock held, so a start that waited this long goes on beside the other.
    { waitMs: 30_000, onTimeout: "proceed" },
  );
}
