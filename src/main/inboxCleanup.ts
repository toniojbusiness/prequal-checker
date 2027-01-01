import { msg } from "../shared/i18n";
import { randomBytes } from "node:crypto";
import { renameSync } from "node:fs";
import path from "node:path";
import type { CleanupSummary, InboxCleanupView, SenderUnsubscribe, SiteRecord, UnsubscribeState } from "../shared/types";
import type { Adapter } from "./adapters/types";
import { whyNotSaved } from "./files";
import { header, listUnsubscribe, marketingEmail, senderAddress, unsubscribeLink, type GmailMessage, type UnsubscribeLink } from "./gmail/extract";
import type { Vault } from "./profiles";
import { type Kind, readResult, saltedKey, vaultUnavailable, writeSealed } from "./sealed";

/**
 * The inbox cleanup (docs/gmail-codes.md, "Inbox cleanup"): for a profile with Gmail connected and
 * the cleanup turned on, on demand or after each scheduled run's sites, it finds the marketing
 * email of the sites the app made an account on for that profile, and unsubscribes from each
 * sender once, as its email offers: by the sender's one-click unsubscribe (RFC 8058), else by its
 * unsubscribe page where that takes no sign-in and at most one confirm button. Account, security,
 * order, receipt and application email is never unsubscribed by (marketingEmail), no email is
 * changed or deleted (the Gmail access is read-only), and nothing of an email is kept but each
 * sender's domain, with its address only as a salted hash.
 */

/** How long after a failed unsubscribe a sender's is tried again, by the next cleanup from then. */
export const RETRY_MS = 24 * 60 * 60_000;
/** How many times a sender's unsubscribe is tried before it is left failed. */
export const MAX_ATTEMPTS = 3;
/** The wait after each unsubscribe asked for, so no run of them makes a burst. */
export const PACE_MS = 1000;
/** How many of a site's newest emails are looked at, each cleanup. */
export const MESSAGES_PER_SITE = 10;
/** A sender domain more sites than this list is a platform's (Shopify's shop.app, Workday's), not one site's: never searched. */
export const SHARED_SITES = 5;
/** How long before a sign-up's run ended its email counts: its clock and Gmail's may differ. */
const SINCE_SLACK_MS = 60 * 60_000;

/** A site the cleanup looks at: its senders (domains or addresses), and the time from which its email counts. */
export interface CleanupSite {
  id: string;
  name: string;
  senders: string[];
  since: number;
}

/** A site's senders: its domains and the senders its emailed code or link comes from, lowercased, once each. */
export function siteSenders(adapter: Adapter): string[] {
  return [...new Set([...adapter.allowedDomains, ...(adapter.emailed?.from ?? [])].map((s) => s.trim().toLowerCase()))];
}

/** The senders more than SHARED_SITES sites list: a platform's, which sends for every store on it. */
export function sharedSenders(adapters: readonly Adapter[]): Set<string> {
  const count = new Map<string, number>();
  for (const adapter of adapters) for (const sender of siteSenders(adapter)) count.set(sender, (count.get(sender) ?? 0) + 1);
  return new Set([...count].filter(([, n]) => n > SHARED_SITES).map(([sender]) => sender));
}

/**
 * The sites to clean up for a profile, by its site ledger `records`: the sign-ups a run made the
 * account on ("created", never one the profile had already), each with its own senders (not a
 * platform's, sharedSenders), their email counting from an hour before the run ended. By name.
 */
export function cleanupSites(adapters: readonly Adapter[], records: Record<string, SiteRecord>): CleanupSite[] {
  const shared = sharedSenders(adapters);
  const sites: CleanupSite[] = [];
  for (const adapter of adapters) {
    const record = records[adapter.id];
    if (adapter.kind !== "signup" || record?.account !== "created") continue;
    const senders = siteSenders(adapter).filter((s) => !shared.has(s));
    const since = Date.parse(record.at) - SINCE_SLACK_MS;
    if (senders.length && Number.isFinite(since)) sites.push({ id: adapter.id, name: adapter.name, senders, since });
  }
  return sites.sort((a, b) => a.name.localeCompare(b.name));
}

/** How an unsubscribe went: done, left to the user, or failed for now, and how or why. */
export interface Attempt {
  state: UnsubscribeState;
  how?: SenderUnsubscribe["how"];
  why?: string;
}

/** A sender whose email unsubscribes only by sending one: the Gmail access is read-only, so it can't, and the user can in a click. */
export const MAIL_ONLY: Attempt = { state: "needs-you", why: msg("It unsubscribes only by email. In Gmail, open one of its emails and click Unsubscribe by its name.") };

/**
 * How an email says to unsubscribe from its sender: the https address in its List-Unsubscribe
 * header, with whether it takes the one-click POST; else the unsubscribe link in its body, read
 * from the whole message (`whole`) only then; else "mail" where the header offers only a mailto
 * address; else null, none offered.
 */
export async function wayOf(message: GmailMessage, whole: () => Promise<GmailMessage>): Promise<UnsubscribeLink | "mail" | null> {
  const listed = listUnsubscribe(message);
  if (listed.https) return unsubscribeLink(message);
  const link = unsubscribeLink(await whole());
  if (link) return link;
  return listed.mailto ? "mail" : null;
}

/** What a cleanup reads Gmail and unsubscribes with, so a test can stand in for Gmail and the senders. */
export interface CleanupDeps {
  /** The newest messages from `senders` since `since` (ms), labels and headers only, newest first (gmail.ts cleanupMessages). */
  messages(senders: readonly string[], since: number, signal: AbortSignal): Promise<GmailMessage[]>;
  /** One whole message, for its body's unsubscribe link. */
  message(id: string, signal: AbortSignal): Promise<GmailMessage>;
  /** RFC 8058's one-click POST to `href`. */
  oneClick(href: string, signal: AbortSignal): Promise<Attempt>;
  /** The unsubscribe page at `href`, opened, and its one confirm button clicked if it asks. */
  page(href: string, signal: AbortSignal): Promise<Attempt>;
  /** Waits `ms`, or until `signal` aborts. */
  pause(ms: number, signal: AbortSignal): Promise<void>;
  now(): number;
}

/** A sender's last unsubscribe, with the site whose email it was. */
export interface SenderEntry extends SenderUnsubscribe {
  site: string;
}

/** One Gmail account's cleanup in a profile: its senders, by their address's salted hash, and its last cleanup. */
export interface AccountEntry {
  senders: Record<string, SenderEntry>;
  last?: CleanupSummary;
}

/** Whether a sender's unsubscribe is tried (again) now: never before, or failed a day or more ago and fewer than MAX_ATTEMPTS times. */
export function dueAgain(entry: SenderEntry | undefined, now: number): boolean {
  if (!entry) return true;
  return entry.state === "failed" && entry.attempts < MAX_ATTEMPTS && now - Date.parse(entry.at) >= RETRY_MS;
}

/**
 * Cleans up `sites`, one after another, for the Gmail account whose senders `account` holds
 * (keyed with `salt`): for each sender of a site's newest emails not unsubscribed from yet
 * (dueAgain), its newest marketing email's way to unsubscribe (wayOf), tried once, PACE_MS apart,
 * and recorded in `account`. `progress` hears how many sites are done after each, `recorded` each
 * sender's outcome as it is saved. Ends at `signal`. Returns this cleanup's counts.
 */
export async function runCleanup(
  sites: readonly CleanupSite[],
  account: AccountEntry,
  salt: string,
  deps: CleanupDeps,
  signal: AbortSignal,
  progress: (done: number) => void = () => undefined,
  recorded: () => void = () => undefined,
): Promise<Pick<CleanupSummary, "checked" | "unsubscribed" | "needsYou" | "failed">> {
  const counts = { checked: 0, unsubscribed: 0, needsYou: 0, failed: 0 };
  for (const site of sites) {
    signal.throwIfAborted();
    /** Senders of this site's emails dealt with this cleanup: one unsubscribe each. */
    const seen = new Set<string>();
    for (const message of await deps.messages(site.senders, site.since, signal)) {
      const address = senderAddress(header(message, "From"));
      if (!address || seen.has(address)) continue;
      const key = saltedKey(salt, address);
      if (!dueAgain(account.senders[key], deps.now()) || !marketingEmail(message)) continue;
      const way = await wayOf(message, () => deps.message(message.id, signal));
      if (!way) continue;
      seen.add(address);
      const attempt = way === "mail" ? MAIL_ONLY : way.oneClick ? await deps.oneClick(way.href, signal) : await deps.page(way.href, signal);
      const { state, how, why } = attempt;
      account.senders[key] = {
        site: site.id,
        domain: address.split("@")[1]!,
        state,
        ...(how ? { how } : {}),
        ...(why ? { why } : {}),
        at: new Date(deps.now()).toISOString(),
        attempts: (account.senders[key]?.attempts ?? 0) + 1,
      };
      counts[state === "unsubscribed" ? "unsubscribed" : state === "needs-you" ? "needsYou" : "failed"]++;
      recorded();
      if (way !== "mail") await deps.pause(PACE_MS, signal);
    }
    counts.checked++;
    progress(counts.checked);
  }
  return counts;
}

/** A profile's inbox cleanup as saved: on or off, after scheduled runs or not, and each Gmail account's, by its address's salted hash. */
export interface CleanupFile {
  salt: string;
  on: boolean;
  withSchedule: boolean;
  accounts: Record<string, AccountEntry>;
}

const CLEANUP: Kind<CleanupFile> = {
  valid: (data): data is CleanupFile => {
    const file = data as CleanupFile | null;
    return !!file && typeof file === "object" && typeof file.salt === "string" && typeof file.on === "boolean" && !!file.accounts && typeof file.accounts === "object";
  },
  merge: (sealed) => sealed,
};

/** A profile folder's inbox cleanup, sealed. */
export function cleanupFile(dir: string): string {
  return path.join(dir, "inbox-cleanup.bin");
}

/** What a profile's inbox cleanup runs in: its files, Gmail, its sites, and where it tells what it did. */
export interface CleanupHost {
  /** The cleanup file of the profile in use. */
  file(): string;
  vault(): Vault;
  /** The address of the Gmail connected for the profile in use, or null with none. */
  account(): Promise<string | null>;
  /** The profile in use's sites to clean up (cleanupSites). */
  sites(): Promise<CleanupSite[]>;
  /** A site's name, by its id, while the app has it. */
  name(id: string): string | undefined;
  deps: CleanupDeps;
  /** Shows the cleanup as it is now. */
  publish(view: InboxCleanupView): void;
  /** Hears what couldn't be read or saved, in words for the user. */
  warn(message: string): void;
}

/**
 * The inbox cleanup of the profile in use: its setting, the one going on (one at a time, which
 * holds the profile in use: main.ts canChangeProfile), and its view for the card. Each cleanup
 * writes to the file and Gmail account it started with, saving after each sender's outcome.
 */
export class InboxCleanup {
  private going: { file: string; data: CleanupFile; summary: CleanupSummary; stop: AbortController; total: number } | null = null;

  constructor(private readonly host: CleanupHost) {}

  /** Whether a cleanup is going on. */
  running(): boolean {
    return !!this.going;
  }

  /** The profile's cleanup as saved; a damaged file is set aside, and the cleanup starts again, off. */
  private load(file: string): CleanupFile {
    if (this.going?.file === file) return this.going.data;
    try {
      const data = readResult(file, this.host.vault(), CLEANUP);
      if (data) return { ...data, withSchedule: !!data.withSchedule };
    } catch (err) {
      if (vaultUnavailable(err)) throw err;
      console.error("Could not read the inbox cleanup; starting again with none", err);
      const aside = `${file}.unreadable-${Date.now()}`;
      try {
        renameSync(file, aside);
        this.host.warn(msg("The inbox cleanup's record couldn't be read, so it is off now (the old one is kept as {file} in the profile's folder). Turn it on again.", { file: path.basename(aside) }));
      } catch (renameErr) {
        console.error("Could not set the unreadable inbox cleanup aside", renameErr);
      }
    }
    return { salt: randomBytes(16).toString("hex"), on: false, withSchedule: false, accounts: {} };
  }

  private save(file: string, data: CleanupFile): void {
    try {
      writeSealed(file, this.host.vault(), data);
    } catch (err) {
      if (vaultUnavailable(err)) throw err;
      console.error("Could not save the inbox cleanup", err);
      this.host.warn(msg("The inbox cleanup's record couldn't be saved: {@why}.", { why: whyNotSaved(err) }));
    }
  }

  /** The card's view of the profile in use's cleanup. */
  async view(): Promise<InboxCleanupView> {
    const file = this.host.file();
    const data = this.load(file);
    const account = await this.host.account();
    const entry = account ? data.accounts[saltedKey(data.salt, account)] : undefined;
    const bySite = new Map<string, SenderUnsubscribe[]>();
    for (const { site, ...sender } of Object.values(entry?.senders ?? {})) bySite.set(site, [...(bySite.get(site) ?? []), sender]);
    const going = this.going?.file === file ? this.going : null;
    return {
      on: data.on,
      withSchedule: data.withSchedule,
      connected: !!account,
      going: going ? { done: going.summary.checked, total: going.total, stopping: going.stop.signal.aborted } : null,
      last: going?.summary ?? entry?.last ?? null,
      sites: [...bySite]
        .map(([id, senders]) => ({ id, name: this.host.name(id) ?? id, senders: senders.sort((a, b) => a.domain.localeCompare(b.domain)) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  private async publish(): Promise<void> {
    try {
      this.host.publish(await this.view());
    } catch (err) {
      console.error("Could not show the inbox cleanup", err);
    }
  }

  /** Turns the profile in use's cleanup on or off (off stops the one going on), and whether it runs after scheduled runs. */
  async set(on: boolean, withSchedule: boolean): Promise<InboxCleanupView> {
    const file = this.host.file();
    const data = this.load(file);
    data.on = on;
    data.withSchedule = withSchedule;
    this.save(file, data);
    if (!on) this.stop("Inbox cleanup was turned off.");
    return this.view();
  }

  /** Whether the profile in use's cleanup is on, and set to run after scheduled runs. */
  withSchedule(): boolean {
    const data = this.load(this.host.file());
    return data.on && data.withSchedule;
  }

  /**
   * Starts a cleanup of the profile in use, `by` the user or a scheduled run: throws why it can't
   * (one going on already, the cleanup off, Gmail not connected), else resolves with `done`, which
   * resolves once it ends.
   */
  async start(by: CleanupSummary["by"]): Promise<{ done: Promise<void> }> {
    if (this.going) throw new Error(msg("An inbox cleanup is running already."));
    const file = this.host.file();
    const data = this.load(file);
    if (!data.on) throw new Error(msg("Turn on Inbox cleanup first."));
    const address = await this.host.account();
    if (!address) throw new Error(msg("Connect Gmail first: the cleanup reads your inbox for the sites' emails."));
    const sites = await this.host.sites();
    if (this.going) throw new Error(msg("An inbox cleanup is running already."));
    const entry = (data.accounts[saltedKey(data.salt, address)] ??= { senders: {} });
    const summary: CleanupSummary = { by, startedAt: new Date(this.host.deps.now()).toISOString(), checked: 0, sites: sites.length, unsubscribed: 0, needsYou: 0, failed: 0 };
    const stop = new AbortController();
    this.going = { file, data, summary, stop, total: sites.length };
    entry.last = summary;
    this.save(file, data);
    void this.publish();
    console.log(`INBOX cleanup started (${by}): ${sites.length} sites`);
    const done = (async () => {
      try {
        Object.assign(summary, await runCleanup(sites, entry, data.salt, this.host.deps, stop.signal, (checked) => {
          summary.checked = checked;
          void this.publish();
        }, () => this.save(file, data)));
      } catch (err) {
        const reason = stop.signal.aborted ? stop.signal.reason : err;
        if (!stop.signal.aborted) console.error("The inbox cleanup ended on an error", err);
        summary.note = reason instanceof Error ? reason.message : String(reason);
        // The counts so far: the senders tried since it started.
        const tried = Object.values(entry.senders).filter((s) => s.at >= summary.startedAt);
        summary.unsubscribed = tried.filter((s) => s.state === "unsubscribed").length;
        summary.needsYou = tried.filter((s) => s.state === "needs-you").length;
        summary.failed = tried.filter((s) => s.state === "failed").length;
      } finally {
        summary.endedAt = new Date(this.host.deps.now()).toISOString();
        this.save(file, data);
        this.going = null;
        void this.publish();
        console.log(`INBOX cleanup ended: ${summary.checked} of ${summary.sites} sites, ${summary.unsubscribed} unsubscribed, ${summary.needsYou} need you, ${summary.failed} failed${summary.note ? ` (${summary.note})` : ""}`);
      }
    })();
    return { done };
  }

  /** Ends the cleanup going on, saying `why` on its summary. */
  stop(why = msg("You stopped it.")): void {
    if (!this.going || this.going.stop.signal.aborted) return;
    this.going.stop.abort(new Error(why));
    void this.publish();
  }
}
