import { msg } from "../shared/i18n";
import { randomBytes } from "node:crypto";
import { existsSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { checkOf, mergeOffers, withOffer } from "../shared/offers";
import { needsYou, type SiteRecord } from "../shared/types";
import { markWelcome, mergeWelcome, type WelcomeMark, type WelcomeOffer } from "../shared/welcomeOffers";
import { stamp, updateShared, whyNotSaved } from "./files";
import { profileVault, written } from "./profiles";
import { type Kind, plainOf, readResult, rekeyed, saltedKey, vaultUnavailable, writeSealed } from "./sealed";

/**
 * The saved site ledger, sealed with the profiles' vault (sealed.ts). Records are kept per profile
 * email, so a changed email starts fresh; the email is stored only as a salted hash, and records
 * hold no profile values.
 */
export interface LedgerFile {
  salt: string;
  profiles: Record<string, Record<string, SiteRecord>>;
}

/** A profile folder's ledger: its real one, or its test runs' (--test-run, --test-yolo, --test-mode). */
export function ledgerFile(dir: string, test: boolean): string {
  return path.join(dir, test ? "site-ledger-test.bin" : "site-ledger.bin");
}

/**
 * Two records of a site as one: the later run's, with what is kept once known (the account, the
 * password it was made with, when its sign-up was, the site left out, its last prequalification
 * check and its welcome offers) from the other where it lacks them. Also how
 * a backup's sync (backupMerge.ts) merges a site's record changed on two computers.
 */
export function mergeRecord(a: SiteRecord, b: SiteRecord): SiteRecord {
  const [later, earlier] = b.at > a.at ? [b, a] : [a, b];
  const account = later.account ?? earlier.account;
  const password = later.password ?? earlier.password;
  const skipped = later.skipped ?? earlier.skipped;
  const signedUpAt = later.signedUpAt ?? earlier.signedUpAt;
  const welcome = mergeWelcome(a.welcome, b.welcome);
  // The last prequalification check of the two, the other kept as the check before it (offers.ts).
  const offer = mergeOffers(checkOf(a), checkOf(b));
  return { ...later, ...(account ? { account } : {}), ...(password ? { password } : {}), ...(signedUpAt ? { signedUpAt } : {}), ...(skipped !== undefined ? { skipped } : {}), ...(offer ? { offer } : {}), ...(welcome ? { welcome } : {}) };
}

/**
 * The ledger as a sealed record (sealed.ts): a plaintext copy an older version wrote is merged in,
 * site by site, the profile email's records keyed again with the sealed one's salt where the copy
 * has a salt of its own (`email`, where it is known).
 */
export function ledgerKind(email: string | null): Kind<LedgerFile> {
  return {
    valid: isLedger,
    merge: (sealed, plain) => {
      const profiles = { ...sealed.profiles };
      for (const [key, sites] of Object.entries(plain.profiles)) {
        const into = rekeyed(key, plain.salt, sealed.salt, email ? [email] : []);
        const merged = { ...profiles[into] };
        for (const [site, record] of Object.entries(sites)) merged[site] = merged[site] ? mergeRecord(merged[site], record) : record;
        profiles[into] = merged;
      }
      return { salt: sealed.salt, profiles };
    },
  };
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
  /** Each profile's ledger last read, by its file, with the file's stamp then: the runs of several profiles at once each read their own. */
  private readonly cache = new Map<string, { data: LedgerFile; stamp: string }>();

  constructor(private readonly test: boolean, private readonly dir: () => string, private readonly warn: (message: string) => void = () => undefined) {}

  /** Drops the ledger read: signed out, nothing of the account's outcomes stays in memory. */
  forget(): void {
    this.cache.clear();
  }

  private file(): string {
    return ledgerFile(this.dir(), this.test);
  }

  /**
   * The ledger as saved, read again once another process has changed it, or while a plaintext copy
   * an older version wrote is beside it, which is merged in (for `email`, the profile's, where it
   * has a salt of its own).
   */
  private load(email: string | null): LedgerFile {
    const file = this.file();
    const now = stamp(file);
    const cached = this.cache.get(file);
    if (cached && cached.stamp === now && !existsSync(plainOf(file))) return cached.data;
    const data = this.read(file, email);
    this.cache.set(file, { data, stamp: stamp(file) });
    return data;
  }

  private read(file: string, email: string | null): LedgerFile {
    // A second time once an unreadable one is set aside, for a plaintext copy beside it.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const data = readResult(file, profileVault(), ledgerKind(email), {
          setAside: (name) => this.warn(msg("An older copy of the site list's saved outcomes couldn't be read. It is kept as {file} in the profile's folder.", { file: name })),
        });
        if (data) return data;
        break;
      } catch (err) {
        if (vaultUnavailable(err)) throw err;
        // Kept aside rather than overwritten by the next run's record.
        console.error("Could not read the site ledger; starting a new one", err);
        const aside = `${file}.unreadable-${Date.now()}`;
        try {
          renameSync(file, aside);
          this.warn(msg("The site list's saved outcomes couldn't be read, so a new record was started. The old one is kept as {file} in the profile's folder.", { file: path.basename(aside) }));
        } catch (renameErr) {
          console.error("Could not set the unreadable site ledger aside", renameErr);
          break;
        }
      }
    }
    return { salt: randomBytes(16).toString("hex"), profiles: {} };
  }

  private keyOf(email: string): string {
    return saltedKey(this.load(email).salt, email);
  }

  /** The records for this profile email, by site id. */
  records(email: string): Record<string, SiteRecord> {
    return { ...this.load(email).profiles[this.keyOf(email)] };
  }

  /**
   * Saves a site's outcome; an account once known stays known, and so does the saved password it
   * was made with, and a site left out for the profile stays left out. A prequalification's last
   * check stays too, until a run submits a newer one, which keeps it as the check before it
   * (withOffer), and so do its welcome offers. Returns the saved record.
   */
  record(email: string, siteId: string, outcome: SiteRecord): SiteRecord {
    return this.update(email, () => {
      const sites = this.sitesOf(email);
      const account = outcome.account ?? sites[siteId]?.account;
      const password = outcome.password ?? sites[siteId]?.password;
      const skipped = outcome.skipped ?? sites[siteId]?.skipped;
      const signedUpAt = outcome.signedUpAt ?? sites[siteId]?.signedUpAt;
      const welcome = outcome.welcome ?? sites[siteId]?.welcome;
      const record: SiteRecord = withOffer({ ...outcome, ...(account ? { account } : {}), ...(password ? { password } : {}), ...(signedUpAt ? { signedUpAt } : {}), ...(skipped !== undefined ? { skipped } : {}), ...(welcome ? { welcome } : {}) }, sites[siteId]);
      sites[siteId] = record;
      return record;
    });
  }

  /**
   * Leaves a site out for this profile email, saying why in the user's words, or with null takes
   * that back (SiteRecord.skipped). The site's last outcome is kept as it was. Returns the record.
   */
  skip(email: string, siteId: string, reason: string | null): SiteRecord {
    return this.update(email, () => {
      const sites = this.sitesOf(email);
      const { skipped: _, ...last } = sites[siteId] ?? { state: "idle" as const, done: false, reason: "", at: new Date().toISOString() };
      const record: SiteRecord = reason === null ? last : { ...last, skipped: reason };
      sites[siteId] = record;
      return record;
    });
  }

  /**
   * Marks the sites `ids` that need the user for this profile email (needsYou) as done by the
   * user at `at` (SiteRecord.markedDone), or with null takes that mark back from those that have
   * it, putting them under Needs you again. Every other site, and every other part of a record,
   * is kept as it was. Returns the records changed, by site id.
   */
  markDone(email: string, ids: readonly string[], at: string | null): Record<string, SiteRecord> {
    const changed: Record<string, SiteRecord> = {};
    this.update(email, () => {
      const sites = this.sitesOf(email);
      for (const id of new Set(ids)) {
        const record = sites[id];
        if (!record) continue;
        if (at !== null && needsYou(record)) sites[id] = changed[id] = { ...record, done: true, markedDone: at };
        else if (at === null && record.markedDone) {
          const { markedDone: _, ...last } = record;
          sites[id] = changed[id] = { ...last, done: false };
        }
      }
      return null;
    });
    return changed;
  }

  /** Adds the welcome offers a store emailed to its site's record, one repeated kept once. A site with no record has none. */
  addWelcome(email: string, siteId: string, offers: readonly WelcomeOffer[]): void {
    this.changeWelcome(email, siteId, (kept) => mergeWelcome(kept, offers));
  }

  /** Marks a site's welcome offer used or hidden, at `at` (ISO), or takes that back. */
  markWelcome(email: string, siteId: string, id: string, mark: WelcomeMark, at: string): void {
    this.changeWelcome(email, siteId, (kept) => markWelcome(kept, id, mark, at));
  }

  private changeWelcome(email: string, siteId: string, change: (kept: readonly WelcomeOffer[] | undefined) => WelcomeOffer[] | undefined): void {
    this.update(email, () => {
      const sites = this.sitesOf(email);
      const record = sites[siteId];
      if (!record) return;
      const welcome = change(record.welcome);
      if (welcome) sites[siteId] = { ...record, welcome };
    });
  }

  /**
   * Changes the ledger as saved, with its lock held, and saves it. The lock is the plaintext
   * file's, which older versions hold as they write it, so none writes one meanwhile.
   */
  private update<T>(email: string, change: () => T): T {
    return updateShared(plainOf(this.file()), () => {
      const record = change();
      this.save(email);
      return record;
    });
  }

  private sitesOf(email: string): Record<string, SiteRecord> {
    const data = this.load(email);
    return (data.profiles[this.keyOf(email)] ??= {});
  }

  /**
   * Writes the ledger, sealed, and removes a plaintext copy beside it, which it holds by now. One
   * that can't be written (a full disk) keeps the change in memory, for this process to show and
   * the next save to write, and says so: not which site, as the error log keeps what it says.
   */
  private save(email: string): void {
    const file = this.file();
    const data = this.load(email);
    try {
      writeSealed(file, profileVault(), data);
      rmSync(plainOf(file), { force: true });
      this.cache.set(file, { data, stamp: stamp(file) });
      // A test run's outcomes aren't backed up; a real one's are.
      if (!this.test) written();
    } catch (err) {
      console.error("Could not save the site ledger", err);
      this.warn(msg("A site's outcome couldn't be saved: {@why}. It shows until the app closes, and is saved with the next outcome that can be.", { why: whyNotSaved(err) }));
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
  const records = data.profiles[saltedKey(data.salt, email)];
  return records && typeof records === "object" ? { ...records } : {};
}

/**
 * A profile folder's ledger as saved, decrypted, or null for none or one that can't be read: what
 * --export-ledger prints for the owner's tools. A plaintext copy beside it is merged in, and sealed.
 */
export function savedLedger(dir: string, test: boolean): LedgerFile | null {
  try {
    return readResult(ledgerFile(dir, test), profileVault(), ledgerKind(null)) ?? null;
  } catch (err) {
    if (vaultUnavailable(err)) throw err;
    console.error(`Could not read ${path.basename(ledgerFile(dir, test))}`, err);
    return null;
  }
}

/**
 * Another profile's records, read fresh from its folder `dir` (a command-line run may be adding to
 * them): those of the email it last recorded a run for, as its own sidebar would show them unless
 * its email changed since. Without its profile, whose values this process never reads, that email
 * is known only by its key.
 */
export function lastRecordsIn(dir: string, test: boolean): Record<string, SiteRecord> {
  let data: LedgerFile | undefined;
  try {
    // Only read: that profile's own process seals what it holds.
    data = readResult(ledgerFile(dir, test), profileVault(), ledgerKind(null), { seal: false });
  } catch {
    return {};
  }
  if (!data) return {};
  const latest = (records: Record<string, SiteRecord>) => Object.values(records).reduce((at, r) => (r.at > at ? r.at : at), "");
  const all = Object.values(data.profiles);
  return { ...all.reduce<Record<string, SiteRecord> | undefined>((best, records) => (!best || latest(records) > latest(best) ? records : best), undefined) };
}
