import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync } from "node:fs";
import path from "node:path";
import type { SiteRecord } from "../shared/types";
import { stamp, updateShared, whyNotSaved, writeAtomic } from "./files";

/**
 * The saved site ledger. Records are kept per profile email, so a changed email starts fresh;
 * the email is stored only as a salted hash, and records hold no profile values.
 */
interface LedgerFile {
  salt: string;
  profiles: Record<string, Record<string, SiteRecord>>;
}

/**
 * Each site's last run outcome, kept across restarts in the folder of the profile in use (`dir`),
 * so each profile has its own. Test runs (--test-run, --test-yolo, --test-mode) keep their own
 * file, so a test never makes a real YOLO run skip a site that has no account. Other processes (a
 * spool runner, a command-line run) record to the same file: it is read again once one has, and
 * each record is read, changed and written with the file's lock held, so none is written over.
 * `warn` hears what couldn't be read or saved, in words for the user.
 */
export class SiteLedger {
  /** The ledger last read, its file, and the file's stamp then: another profile's is read from its own. */
  private cache: { file: string; data: LedgerFile; stamp: string } | null = null;

  constructor(private readonly test: boolean, private readonly dir: () => string, private readonly warn: (message: string) => void = () => undefined) {}

  /** Drops the ledger read: signed out, nothing of the account's outcomes stays in memory. */
  forget(): void {
    this.cache = null;
  }

  private file(): string {
    return path.join(this.dir(), this.test ? "site-ledger-test.json" : "site-ledger.json");
  }

  /** The ledger as saved, read again once another process has changed it. */
  private load(): LedgerFile {
    const file = this.file();
    const now = stamp(file);
    if (this.cache?.file === file && this.cache.stamp === now) return this.cache.data;
    const data = this.read(file);
    this.cache = { file, data, stamp: stamp(file) };
    return data;
  }

  private read(file: string): LedgerFile {
    try {
      if (existsSync(file)) {
        const data = JSON.parse(readFileSync(file, "utf8")) as LedgerFile;
        if (typeof data.salt === "string" && data.profiles && typeof data.profiles === "object") return data;
        throw new Error("not a site ledger");
      }
    } catch (err) {
      // Kept aside rather than overwritten by the next run's record.
      console.error("Could not read the site ledger; starting a new one", err);
      const aside = `${file}.unreadable-${Date.now()}`;
      try {
        renameSync(file, aside);
        this.warn(`The site list's saved outcomes couldn't be read, so a new record was started. The old one is kept as ${path.basename(aside)} in the profile's folder.`);
      } catch (renameErr) {
        console.error("Could not set the unreadable site ledger aside", renameErr);
      }
    }
    return { salt: randomBytes(16).toString("hex"), profiles: {} };
  }

  private keyOf(email: string): string {
    return createHash("sha256").update(`${this.load().salt}:${email.trim().toLowerCase()}`).digest("hex");
  }

  /** The records for this profile email, by site id. */
  records(email: string): Record<string, SiteRecord> {
    return { ...this.load().profiles[this.keyOf(email)] };
  }

  /**
   * Saves a site's outcome; an account once known stays known, and so does the saved password it
   * was made with, and a site left out for the profile stays left out. Returns the saved record.
   */
  record(email: string, siteId: string, outcome: SiteRecord): SiteRecord {
    return this.update(siteId, () => {
      const sites = this.sitesOf(email);
      const account = outcome.account ?? sites[siteId]?.account;
      const password = outcome.password ?? sites[siteId]?.password;
      const skipped = outcome.skipped ?? sites[siteId]?.skipped;
      const record: SiteRecord = { ...outcome, ...(account ? { account } : {}), ...(password ? { password } : {}), ...(skipped !== undefined ? { skipped } : {}) };
      sites[siteId] = record;
      return record;
    });
  }

  /**
   * Leaves a site out for this profile email, saying why in the user's words, or with null takes
   * that back (SiteRecord.skipped). The site's last outcome is kept as it was. Returns the record.
   */
  skip(email: string, siteId: string, reason: string | null): SiteRecord {
    return this.update(siteId, () => {
      const sites = this.sitesOf(email);
      const { skipped: _, ...last } = sites[siteId] ?? { state: "idle" as const, done: false, reason: "", at: new Date().toISOString() };
      const record: SiteRecord = reason === null ? last : { ...last, skipped: reason };
      sites[siteId] = record;
      return record;
    });
  }

  /** Changes the ledger as saved, with its lock held, and saves it. */
  private update(siteId: string, change: () => SiteRecord): SiteRecord {
    const file = this.file();
    return updateShared(file, () => {
      const record = change();
      this.save(siteId);
      return record;
    });
  }

  private sitesOf(email: string): Record<string, SiteRecord> {
    const data = this.load();
    return (data.profiles[this.keyOf(email)] ??= {});
  }

  /**
   * Writes the ledger. One that can't be (a full disk) keeps the change in memory, for this
   * process to show and the next save to write, and says so.
   */
  private save(siteId: string): void {
    const file = this.file();
    const data = this.load();
    try {
      writeAtomic(file, JSON.stringify(data, null, 2));
      this.cache = { file, data, stamp: stamp(file) };
    } catch (err) {
      console.error("Could not save the site ledger", err);
      this.warn(`${siteId}'s outcome couldn't be saved: ${whyNotSaved(err)}. It shows until the app closes, and is saved with the next outcome that can be.`);
    }
  }
}

/** Whether a YOLO run leaves the site out unless asked not to: it's done, or has an account. */
export function isDone(record: SiteRecord | undefined): boolean {
  return !!record && (record.done || !!record.account);
}

/** Whether the site is left out for the profile (SiteRecord.skipped): no YOLO run takes it, done ones included. */
export function isSkipped(record: SiteRecord | undefined): boolean {
  return record?.skipped !== undefined;
}

/** Whether `data` is a site ledger as saved: what a move file may carry in a profile's place. */
export function isLedger(data: unknown): data is LedgerFile {
  const file = data as LedgerFile | null;
  return !!file && typeof file === "object" && typeof file.salt === "string" && !!file.profiles && typeof file.profiles === "object" && !Array.isArray(file.profiles);
}

/** A ledger's records for the profile email `email` (SiteLedger.records), from its saved JSON `data`. */
export function ledgerRecords(data: unknown, email: string): Record<string, SiteRecord> {
  if (!isLedger(data)) return {};
  const key = createHash("sha256").update(`${data.salt}:${email.trim().toLowerCase()}`).digest("hex");
  const records = data.profiles[key];
  return records && typeof records === "object" ? { ...records } : {};
}

/**
 * Another profile's records, read fresh from its folder `dir` (a command-line run may be adding to
 * them): those of the email it last recorded a run for, as its own sidebar would show them unless
 * its email changed since. Without its profile, whose values this process never reads, that email
 * is known only by its key.
 */
export function lastRecordsIn(dir: string, test: boolean): Record<string, SiteRecord> {
  const file = path.join(dir, test ? "site-ledger-test.json" : "site-ledger.json");
  let data: LedgerFile;
  try {
    if (!existsSync(file)) return {};
    data = JSON.parse(readFileSync(file, "utf8")) as LedgerFile;
  } catch {
    return {};
  }
  const latest = (records: Record<string, SiteRecord>) => Object.values(records).reduce((at, r) => (r.at > at ? r.at : at), "");
  const all = Object.values(data?.profiles && typeof data.profiles === "object" ? data.profiles : {});
  return { ...all.reduce<Record<string, SiteRecord> | undefined>((best, records) => (!best || latest(records) > latest(best) ? records : best), undefined) };
}
