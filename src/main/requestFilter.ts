import type { OnBeforeRequestListenerDetails, Session, WebContents } from "electron";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Adapter } from "./adapters/types";

/**
 * Hosts no run ever contacts, in every session: the ones the work computer's security software
 * flagged as a risk (ad, tracking and parked-domain hosts pages load in the background). A host
 * here is blocked with all its subdomains.
 */
export type BlockedHosts = readonly string[];

/**
 * What a first-party-only load (--first-party-only) still lets a site's page load from beside its
 * own domains: the CDNs pages draw their forms with, and the identity providers sign-ups use. A
 * host here is allowed with all its subdomains; any ad, analytics or tracking host is not.
 */
export const INFRASTRUCTURE = [
  // CDNs
  "cloudflare.com",
  "cdnjs.com",
  "akamai.net",
  "akamaihd.net",
  "akamaized.net",
  "edgekey.net",
  "edgesuite.net",
  "fastly.net",
  "fastly.com",
  "jsdelivr.net",
  "unpkg.com",
  "cloudfront.net",
  "azureedge.net",
  "gstatic.com",
  "fonts.googleapis.com",
  "maps.googleapis.com",
  "ajax.googleapis.com",
  "use.typekit.net",
  "p.typekit.net",
  // Identity providers
  "auth0.com",
  "okta.com",
  "oktacdn.com",
  "salesforce.com",
  "force.com",
  "login.microsoftonline.com",
  "b2clogin.com",
  "gigya.com",
  "janrain.com",
  "janraincapture.com",
  "amazoncognito.com",
];

/** An address's host, lowercased, or null for one that isn't http(s) or ws(s) (data:, blob:, file:, devtools:). */
export function hostOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    return /^(https?|wss?):$/.test(parsed.protocol) ? parsed.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** A host's registrable domain, near enough: "example.com" for www.example.com, "example.co.uk" for shop.example.co.uk. */
export function registrableDomain(host: string): string {
  const labels = host.toLowerCase().split(".");
  const countryCode = labels.length > 2 && labels.at(-1)!.length === 2 && /^(co|com|net|org|gov|ac|edu)$/.test(labels.at(-2)!);
  return labels.slice(countryCode ? -3 : -2).join(".");
}

/** Whether `host` is `domain` or one of its subdomains. */
export function within(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/**
 * The hosts of a blocked-domains file: one a line, `#` starting a comment, a leading `*.` or
 * scheme and any path dropped. A file that isn't there blocks nothing.
 */
export function readBlockedHosts(file: string): string[] {
  if (!existsSync(file)) return [];
  const hosts = readFileSync(file, "utf8")
    .split("\n")
    .map((line) => line.replace(/#.*/, "").trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/:].*$/, "").replace(/^\*?\./, ""))
    .filter((host) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host));
  return [...new Set(hosts)];
}

/** The command-line modes `--first-party-only` goes with: page loads that never create an account. */
const FIRST_PARTY_MODES = ["--explore", "--dump-site", "--test-run", "--test-yolo", "--health-check"];

/**
 * Why `--first-party-only` can't go with this command line, or null where it can: with one of
 * FIRST_PARTY_MODES, or a `--yolo-spool` runner in `--test-mode` (the shared test spool's), never
 * one that creates accounts.
 */
export function firstPartyOnlyRefusal(argv: readonly string[]): string | null {
  if (!argv.includes("--first-party-only")) return null;
  if (argv.includes("--yolo-spool")) return argv.includes("--test-mode") && !argv.includes("--create-accounts") ? null : "--first-party-only goes with a --yolo-spool runner only in --test-mode, never one that creates accounts";
  if (FIRST_PARTY_MODES.some((flag) => argv.includes(flag))) return null;
  return "--first-party-only is for --explore, --dump-site, --test-run, --test-yolo, --health-check and a --test-mode --yolo-spool";
}

/** Why a request was blocked. */
export type BlockReason = "blocked-domains" | "third-party" | "redirect" | "popup";

/**
 * Whether a request (its URL and its body, as text) carries one of `values`: an email in any
 * case, as typed or URL-encoded; a number (a phone, an SSN) by its digits, however the page
 * formats it.
 */
export function carries(url: string, body: string, values: readonly string[]): boolean {
  const text = `${url}\n${body}`;
  let words = text.toLowerCase();
  try {
    words += `\n${decodeURIComponent(text.replace(/\+/g, " ")).toLowerCase()}`;
  } catch {
    // Not URL-encoded throughout: as it is.
  }
  const digits = text.replace(/\D/g, "");
  return values.some((value) => {
    const number = value.replace(/\D/g, "");
    return /^[\d\s()+.-]+$/.test(value) && number.length >= 7 ? digits.includes(number) : words.includes(value.toLowerCase());
  });
}

/** A request's body as text: its bytes, and a Blob's read from the session; a file's name only. */
async function bodyOf(details: OnBeforeRequestListenerDetails, session: Session): Promise<string> {
  const parts = await Promise.all((details.uploadData ?? []).map(async (part) => {
    if (part.bytes) return part.bytes.toString("utf8");
    if (part.blobUUID) return (await session.getBlobData(part.blobUUID).catch(() => Buffer.alloc(0))).toString("utf8");
    return part.file ?? "";
  }));
  return parts.join("\n");
}

/**
 * Whether a first-party-only load of `site` may request `host`: the site's registrable domains
 * (of each of its allowedDomains) and their subdomains, the site's own CDN domains (one whose
 * name starts with a site domain's, of 4 letters or more: targetimg1.com for target.com), and
 * INFRASTRUCTURE's.
 */
export function firstParty(site: Pick<Adapter, "allowedDomains">, host: string): boolean {
  const domains = site.allowedDomains.map(registrableDomain);
  if (domains.some((domain) => within(host, domain)) || INFRASTRUCTURE.some((domain) => within(host, domain))) return true;
  const name = registrableDomain(host).split(".")[0]!;
  return domains.some((domain) => domain.split(".")[0]!.length >= 4 && name.startsWith(domain.split(".")[0]!));
}

/**
 * The run's request filter: in every session it blocks the blocked-domains hosts, and for a
 * first-party-only run, every request a site's page makes off its own domains (firstParty), a
 * redirect or navigation off them, and every popup. Each host it blocks is printed once and
 * written, names only, to `logFile`.
 */
export class RequestFilter {
  /** The site each page is open on, by its webContents id. */
  private readonly sites = new Map<number, Pick<Adapter, "allowedDomains">>();
  /** Each host blocked, with why: the first reason it was. */
  readonly blocked = new Map<string, BlockReason>();
  /** The values no request of a session may carry (withhold), and who hears of one that would have. */
  private readonly withheld = new Map<Session, { values: readonly string[]; held(url: string): void }>();

  constructor(
    private readonly options: {
      blockedHosts: BlockedHosts;
      firstPartyOnly: boolean;
      /** Where the hosts blocked are written; none, not written. */
      logFile?: string;
      log?(line: string): void;
    },
  ) {}

  /** Where the hosts blocked are written, if anywhere. */
  get logFile(): string | undefined {
    return this.options.logFile;
  }

  /** Filters every request of `session`. */
  watch(session: Session): void {
    session.webRequest.onBeforeRequest((details, callback) => {
      const reason = this.verdict(details.url, details.resourceType, details.webContentsId);
      if (reason) this.record(hostOf(details.url)!, reason);
      const keep = this.withheld.get(session);
      if (reason || !keep) return callback({ cancel: !!reason });
      void bodyOf(details, session).then((body) => {
        const carried = carries(details.url, body, keep.values);
        if (carried) keep.held(details.url);
        callback({ cancel: carried });
      }, () => callback({ cancel: true }));
    });
  }

  /**
   * From now on, no request of `session` carries any of `values` (carries): one that would is
   * cancelled, never sent, and `held` hears of it. A customer's health check withholds the
   * profile's email, phone and SSN this way (healthRunner.ts). Returns what ends it.
   */
  withhold(session: Session, values: readonly string[], held: (url: string) => void): () => void {
    const keep = { values, held };
    this.withheld.set(session, keep);
    return () => {
      if (this.withheld.get(session) === keep) this.withheld.delete(session);
    };
  }

  /** From now on, `contents` is open on `site`: for a first-party-only run, it loads from its domains only. */
  open(contents: WebContents, site: Pick<Adapter, "allowedDomains">): void {
    this.sites.set(contents.id, site);
    if (!this.options.firstPartyOnly) return;
    contents.setWindowOpenHandler(({ url }) => {
      this.record(hostOf(url) ?? "(no host)", "popup");
      return { action: "deny" };
    });
  }

  /** Why a request of `url` is blocked, if it is. `contentsId` is the page's, where it has one (a service worker's has not). */
  verdict(url: string, resourceType: string, contentsId?: number): BlockReason | null {
    const host = hostOf(url);
    if (!host) return null;
    if (this.options.blockedHosts.some((domain) => within(host, domain))) return "blocked-domains";
    if (!this.options.firstPartyOnly) return null;
    const site = contentsId === undefined ? undefined : this.sites.get(contentsId);
    // A page open on no site (the sidebar, Gmail's sign-in) loads as usual.
    if (!site || firstParty(site, host)) return null;
    return resourceType === "mainFrame" ? "redirect" : "third-party";
  }

  private record(host: string, reason: BlockReason): void {
    if (this.blocked.has(host)) return;
    this.blocked.set(host, reason);
    this.options.log?.(`BLOCKED ${reason} ${host}`);
    const { logFile } = this.options;
    if (!logFile) return;
    try {
      mkdirSync(path.dirname(logFile), { recursive: true });
      writeFileSync(logFile, [...this.blocked].map(([h, r]) => `${h}\t${r}\n`).join(""));
    } catch (err) {
      console.error(`Could not write the blocked hosts to ${logFile}`, err);
    }
  }
}
