import { createHash, randomBytes } from "node:crypto";
import { renameSync } from "node:fs";
import path from "node:path";
import type { Category } from "../shared/categories";
import { msg } from "../shared/i18n";
import type { SiteRecord, WelcomeOffersView } from "../shared/types";
import type { WelcomeMark, WelcomeOffer } from "../shared/welcomeOffers";
import type { Adapter } from "./adapters/types";
import { whyNotSaved } from "./files";
import { emailText, type GmailMessage } from "./gmail/extract";
import { mayHoldOffer, offerIn } from "./gmail/welcome";
import { siteSenders } from "./inboxCleanup";
import type { Vault } from "./profiles";
import { type Kind, readResult, saltedKey, vaultUnavailable, writeSealed } from "./sealed";

/**
 * Welcome offers (docs/welcome-offers.md): for a profile with Gmail connected and Welcome offers
 * turned on, it reads the emails the stores sent in the days after the sign-ups the app made for
 * that profile, and keeps the welcome discounts they state (gmail/welcome.ts) with each site's
 * record in the sealed ledger. It reads when it is turned on, as the list is opened, and on Check
 * now: never on its own. Nothing of an email or an offer, nor how many there are, is logged or
 * sent anywhere: a problem report carries the app's logs.
 */

/** How long after a sign-up a store's emails are read: its welcome, and the reminders of it. */
export const WINDOW_MS = 14 * 24 * 60 * 60_000;
/** The most of a store's emails looked at a check, the first after the sign-up. */
export const MESSAGES_PER_STORE = 20;
/** How soon the list, opened again, checks again. */
export const FRESH_MS = 60 * 60_000;
/** How far back of its last check a store's next one starts: Gmail may list an email a moment late. */
const OVERLAP_MS = 10 * 60_000;
/** For a sign-up saved before its run's start was (SiteRecord.signedUpAt): how long before the run's end it may have been made. */
const RUN_MS = 30 * 60_000;

/** Businesses whose email is never read for an offer: a bank's, a clinic's, a school's, an employer's. */
const NOT_STORES: ReadonlySet<Category> = new Set(["finance", "health", "dental", "vision", "pharmacy", "education", "services"]);

/** A store to check: its senders (domains or addresses), and the emails that count, by when they arrived (ms). */
export interface WelcomeStore {
  id: string;
  name: string;
  senders: string[];
  since: number;
  until: number;
}

/**
 * The stores to check for a profile, by its site ledger `records`: the sign-ups at stores
 * (`categoryOf`) a run made the account on ("created", never one the profile had already), each
 * with the senders that are its alone: one that several stores list (a platform's, or a parent
 * company's) doesn't say whose offer it is. Their emails count from the start of the run that made
 * the account, for WINDOW_MS. By name.
 */
export function welcomeStores(adapters: readonly Adapter[], records: Readonly<Record<string, SiteRecord>>, categoryOf: (adapter: Adapter) => Category): WelcomeStore[] {
  const stores = adapters.filter((a) => a.kind === "signup" && !NOT_STORES.has(categoryOf(a)));
  const users = new Map<string, number>();
  for (const store of stores) for (const sender of siteSenders(store)) users.set(sender, (users.get(sender) ?? 0) + 1);
  return stores.flatMap((store): WelcomeStore[] => {
    const record = records[store.id];
    if (record?.account !== "created") return [];
    const senders = siteSenders(store).filter((sender) => users.get(sender) === 1);
    const since = record.signedUpAt ? Date.parse(record.signedUpAt) : Date.parse(record.at) - RUN_MS;
    return senders.length && Number.isFinite(since) ? [{ id: store.id, name: store.name, senders, since, until: since + WINDOW_MS }] : [];
  }).sort((a, b) => a.name.localeCompare(b.name));
}

/** The address Open store opens: the store's own home page, from its file, never a link an email gives; its start page where other sites share its host. Null for no such site. */
export function storeUrl(adapters: ReadonlyArray<Pick<Adapter, "id" | "kind" | "startUrl">>, siteId: unknown): string | null {
  const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).host : "");
  const store = adapters.find((a) => a.id === siteId && a.kind === "signup");
  if (!store || !URL.canParse(store.startUrl)) return null;
  const url = new URL(store.startUrl);
  if (url.protocol !== "https:") return null;
  return adapters.some((a) => a.id !== store.id && a.kind === "signup" && hostOf(a.startUrl) === url.host) ? url.href : `${url.origin}/`;
}

/** What a check reads Gmail with, so a test can stand in for it. */
export interface WelcomeDeps {
  /** The first messages from `senders` that arrived from `since` until `until` (ms), labels and headers only, in the order they came (gmail.ts welcomeMessages). */
  messages(senders: readonly string[], since: number, until: number, signal: AbortSignal): Promise<GmailMessage[]>;
  /** One whole message. */
  message(id: string, signal: AbortSignal): Promise<GmailMessage>;
  now(): number;
}

/** The offers in the emails `store` sent from `since`: each email's subject read first, its text only where that may hold an offer (mayHoldOffer). */
export async function readStore(store: WelcomeStore, since: number, deps: WelcomeDeps, signal: AbortSignal): Promise<WelcomeOffer[]> {
  const offers: WelcomeOffer[] = [];
  for (const head of await deps.messages(store.senders, since, store.until, signal)) {
    if (!mayHoldOffer(head)) continue;
    signal.throwIfAborted();
    const at = Number(head.internalDate);
    const found = offerIn(emailText(await deps.message(head.id, signal)), at);
    if (found) offers.push({ id: createHash("sha256").update(head.id).digest("hex").slice(0, 16), store: store.name, ...found, at: new Date(at).toISOString() });
  }
  return offers;
}

/** A profile's Welcome offers as saved: on or off, the last check, and how far each store's emails were read (ms), for each Gmail by its address's salted hash. */
export interface WelcomeFile {
  salt: string;
  on: boolean;
  last?: { at: string; note?: string };
  read: Record<string, Record<string, number>>;
}

const WELCOME: Kind<WelcomeFile> = {
  valid: (data): data is WelcomeFile => {
    const file = data as WelcomeFile | null;
    return !!file && typeof file === "object" && typeof file.salt === "string" && typeof file.on === "boolean" && !!file.read && typeof file.read === "object";
  },
  merge: (sealed) => sealed,
};

/** A profile folder's Welcome offers setting, sealed. */
export function welcomeFile(dir: string): string {
  return path.join(dir, "welcome-offers.bin");
}

/**
 * For a profile whose ledger an import or a restore just put in place of its own (`dir`, its folder):
 * the offers found here went with the old one, so its stores' emails are read again at the next check.
 */
export function readWelcomeAgain(dir: string, vault: Vault): void {
  const file = welcomeFile(dir);
  try {
    const data = readResult(file, vault, WELCOME);
    if (data) writeSealed(file, vault, { salt: data.salt, on: data.on, read: {} } satisfies WelcomeFile);
  } catch (err) {
    // Unreadable: set aside, off, the next time it is looked at (load).
    console.error("Could not have the welcome offers read again", err);
  }
}

/** What Welcome offers works in: the profile in use's files, Gmail and ledger. */
export interface WelcomeHost {
  /** The setting's file of the profile in use. */
  file(): string;
  vault(): Vault;
  /** Whether the account agreed to the privacy policy that says what this reads (terms.ts agreesToWelcome), on a real run of the app. */
  agreed(): boolean;
  /** The Gmail connected for the profile in use, or null; `mismatch`, where it isn't the address the profile signs up with. */
  gmail(): Promise<{ account: string; address: string; mismatch: boolean } | null>;
  /** The profile in use's stores to check, and what adds a store's offers to its ledger, at once: a check ended as the profile changes never writes to the next one's. */
  stores(): Promise<{ stores: WelcomeStore[]; add(siteId: string, offers: readonly WelcomeOffer[]): void }>;
  /** The profile in use's offers as its ledger has them, by site. */
  offers(): Promise<Record<string, readonly WelcomeOffer[]>>;
  setMark(siteId: string, id: string, mark: WelcomeMark): Promise<void>;
  /** Whether the app has the site, to open. */
  listed(siteId: string): boolean;
  deps: WelcomeDeps;
  publish(view: WelcomeOffersView): void;
  /** Hears what couldn't be read or saved, in words for the user. */
  warn(message: string): void;
}

const NOT_AGREED = msg("Welcome offers starts once you accept the new Privacy Policy. OneProfile asks for it when you open the app.");

/** Welcome offers of the profile in use: its setting, the check going on (one at a time, ended as the profile changes), and the list's view. */
export class WelcomeOffers {
  private going: { done: number; total: number; stop: AbortController } | null = null;

  constructor(private readonly host: WelcomeHost) {}

  /** The setting as saved; a damaged file is set aside, and Welcome offers starts again, off. */
  private load(file: string): WelcomeFile {
    try {
      const data = readResult(file, this.host.vault(), WELCOME);
      if (data) return data;
    } catch (err) {
      if (vaultUnavailable(err)) throw err;
      console.error("Could not read the Welcome offers setting; starting again, off", err);
      const aside = `${file}.unreadable-${Date.now()}`;
      try {
        renameSync(file, aside);
        this.host.warn(msg("The Welcome offers setting couldn't be read, so it is off now (the old one is kept as {file} in the profile's folder). Turn it on again.", { file: path.basename(aside) }));
      } catch (renameErr) {
        console.error("Could not set the unreadable Welcome offers setting aside", renameErr);
      }
    }
    return { salt: randomBytes(16).toString("hex"), on: false, read: {} };
  }

  private save(file: string, data: WelcomeFile): void {
    try {
      writeSealed(file, this.host.vault(), data);
    } catch (err) {
      if (vaultUnavailable(err)) throw err;
      console.error("Could not save the Welcome offers setting", err);
      this.host.warn(msg("The Welcome offers setting couldn't be saved: {@why}.", { why: whyNotSaved(err) }));
    }
  }

  async view(): Promise<WelcomeOffersView> {
    const gmail = await this.host.gmail();
    const offers = Object.entries(await this.host.offers()).flatMap(([site, all]) => all.map((offer) => ({ ...offer, site, listed: this.host.listed(site) })));
    // Read last, at once with the check going on: one that ended meanwhile is said whole.
    const { on, last } = this.load(this.host.file());
    return {
      agreed: this.host.agreed(),
      on,
      connected: !!gmail,
      elsewhere: gmail?.mismatch ? { account: gmail.account, address: gmail.address } : null,
      checking: this.going ? { done: this.going.done, total: this.going.total } : null,
      last: last ?? null,
      offers,
    };
  }

  /** Shows the list as it is now. */
  async publish(): Promise<void> {
    try {
      this.host.publish(await this.view());
    } catch (err) {
      console.error("Could not show the welcome offers", err);
    }
  }

  /** Turns it on, which checks at once, or off, which ends a check going on; the offers found stay. */
  async set(on: boolean): Promise<WelcomeOffersView> {
    if (on && !this.host.agreed()) throw new Error(NOT_AGREED);
    const file = this.host.file();
    this.save(file, { ...this.load(file), on });
    if (!on) this.stop();
    else if (await this.host.gmail()) await this.check(true);
    return this.view();
  }

  /** Marks an offer used or hidden, or takes that back. */
  async setMark(siteId: string, id: string, mark: WelcomeMark): Promise<WelcomeOffersView> {
    await this.host.setMark(siteId, id, mark);
    return this.view();
  }

  /** Ends the check going on, if any: it writes nothing more. */
  stop(): void {
    this.going?.stop.abort();
    this.going = null;
  }

  /**
   * Checks the stores' emails not read yet, going on after this resolves, each change pushed. By
   * `asked` (Check now, or turning it on) at once, throwing why it can't; as the list opens, only
   * where it can and FRESH_MS or more after the last.
   */
  async check(asked: boolean): Promise<void> {
    const file = this.host.file();
    const { on, last } = this.load(file);
    if (!asked && last && this.host.deps.now() - Date.parse(last.at) < FRESH_MS) return;
    const why = !this.host.agreed() ? NOT_AGREED : !on ? msg("Turn on Welcome offers first.") : null;
    if (why && asked) throw new Error(why);
    if (why || this.going) return;
    const going = { done: 0, total: 0, stop: new AbortController() };
    this.going = going;
    let started = false;
    try {
      const gmail = await this.host.gmail();
      if (!gmail) {
        if (asked) throw new Error(msg("Connect Gmail first: Welcome offers reads your stores' emails there."));
        return;
      }
      const { stores, add } = await this.host.stores();
      if (going.stop.signal.aborted) return;
      started = true;
      void this.run(file, gmail.account, stores, add, going);
    } finally {
      if (!started && this.going === going) this.going = null;
    }
  }

  private async run(file: string, account: string, stores: readonly WelcomeStore[], add: (siteId: string, offers: readonly WelcomeOffer[]) => void, going: { done: number; total: number; stop: AbortController }): Promise<void> {
    const { signal } = going.stop;
    const { deps } = this.host;
    let note: string | undefined;
    try {
      const key = saltedKey(this.load(file).salt, account);
      const readTo = (store: WelcomeStore) => this.load(file).read[key]?.[store.id];
      const due = stores.filter((store) => (readTo(store) ?? 0) < store.until);
      going.total = due.length;
      void this.publish();
      for (const store of due) {
        const read = readTo(store);
        const started = deps.now();
        const offers = await readStore(store, read === undefined ? store.since : Math.max(store.since, read - OVERLAP_MS), deps, signal);
        // Another profile may be in use by now, or this turned off: nothing more is written.
        signal.throwIfAborted();
        if (offers.length) add(store.id, offers);
        const data = this.load(file);
        this.save(file, { ...data, read: { ...data.read, [key]: { ...data.read[key], [store.id]: Math.min(started, store.until) } } });
        going.done++;
        void this.publish();
      }
    } catch (err) {
      if (signal.aborted) return;
      console.error("The check for welcome offers ended on an error", err);
      note = err instanceof Error ? err.message : String(err);
    }
    this.going = null;
    try {
      this.save(file, { ...this.load(file), last: { at: new Date(deps.now()).toISOString(), ...(note ? { note } : {}) } });
    } catch (err) {
      console.error("Could not save when welcome offers were last checked", err);
    }
    void this.publish();
  }
}
