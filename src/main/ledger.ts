import { app } from "electron";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { SiteRecord } from "../shared/types";

/**
 * The saved site ledger. Records are kept per profile email, so a changed email starts fresh;
 * the email is stored only as a salted hash, and records hold no profile values.
 */
interface LedgerFile {
  salt: string;
  profiles: Record<string, Record<string, SiteRecord>>;
}

/**
 * Each site's last run outcome, kept across restarts in userData. Test runs (--test-run,
 * --test-yolo, --test-mode) keep their own file, so a test never makes a real YOLO run skip a
 * site that has no account.
 */
export class SiteLedger {
  private data: LedgerFile | null = null;

  constructor(private readonly test: boolean) {}

  private file(): string {
    return path.join(app.getPath("userData"), this.test ? "site-ledger-test.json" : "site-ledger.json");
  }

  private load(): LedgerFile {
    if (this.data) return this.data;
    const file = this.file();
    try {
      if (existsSync(file)) {
        const data = JSON.parse(readFileSync(file, "utf8")) as LedgerFile;
        if (typeof data.salt === "string" && data.profiles && typeof data.profiles === "object") return (this.data = data);
        throw new Error("not a site ledger");
      }
    } catch (err) {
      // Kept aside rather than overwritten by the next run's record.
      console.error("Could not read the site ledger; starting a new one", err);
      try {
        renameSync(file, `${file}.unreadable-${Date.now()}`);
      } catch (renameErr) {
        console.error("Could not set the unreadable site ledger aside", renameErr);
      }
    }
    return (this.data = { salt: randomBytes(16).toString("hex"), profiles: {} });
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
   * was made with. Returns the saved record.
   */
  record(email: string, siteId: string, outcome: SiteRecord): SiteRecord {
    const data = this.load();
    const sites = (data.profiles[this.keyOf(email)] ??= {});
    const account = outcome.account ?? sites[siteId]?.account;
    const password = outcome.password ?? sites[siteId]?.password;
    const record: SiteRecord = { ...outcome, ...(account ? { account } : {}), ...(password ? { password } : {}) };
    sites[siteId] = record;
    const file = this.file();
    try {
      writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2), { mode: 0o600 });
      renameSync(`${file}.tmp`, file);
    } catch (err) {
      console.error("Could not save the site ledger", err);
    }
    return record;
  }
}

/** Whether a YOLO run leaves the site out unless asked not to: it's done, or has an account. */
export function isDone(record: SiteRecord | undefined): boolean {
  return !!record && (record.done || !!record.account);
}
