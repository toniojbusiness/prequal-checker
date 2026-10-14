import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import type { SiteRegistry } from "../adapters";
import { CatalogRefused, checkScript, type CatalogManifest, verifiedManifest } from "../catalog";
import { writeAtomic } from "../files";
import type { Vault } from "../profiles";
import { ApiError, type ApiClient } from "./apiClient";
import type { BackendConfig } from "./config";
import type { SiteCatalog, SitesAccess } from "./contract";

/**
 * Where a customer build's sites come from (docs/aws-architecture.md, "Phase 6, as built"): the
 * backend's signed site catalog (GET /sites), for the signed-in account while it may use the app.
 * Each catalog's manifest is checked against the public key the build carries, and its script
 * against the manifest, before a line of it runs; a catalog that doesn't check out is refused, and
 * the one before it kept.
 *
 * The copy kept (userData/catalog/, encrypted with the OS key as the profiles are) may be used for
 * a day after the backend last let the account have it, by the server's clock: the backend answers
 * how long (`access`), and the app counts it on its own clock from when the answer came, a clock
 * that may not go back. Offline for longer, or refused (signed out, the terms, a disabled or
 * expired account, a device that isn't the account's), there are no sites until the backend lets
 * the account have them again. The catalog is asked for at the start, at each sign-in and every 30
 * minutes, and downloaded only when it changed (If-None-Match).
 */

/** Why there are no sites now, as the sidebar says it. */
export type SitesUnavailable = "signed-out" | "terms" | "disabled" | "expired" | "device-code" | "device" | "session" | "offline" | "invalid" | "outdated" | "unconfigured";

/** The sites now: a catalog to run, being asked for, or none, and why. */
export type SitesState =
  | { state: "ready"; version: string; sites: number; usableUntil: string; offline: boolean }
  | { state: "loading" }
  | { state: "unavailable"; reason: SitesUnavailable; message: string };

/** What each reason tells the user, in a sentence, where the site list would be (the Account card shows the account's own status). */
export const UNAVAILABLE: Record<SitesUnavailable, string> = {
  "signed-out": "Sign in to your OneProfile account on the Account card to load the sites.",
  terms: "Accept the terms on the Account card to load the sites.",
  disabled: "This OneProfile account is turned off, so its sites can't be loaded.",
  expired: "This account's trial or plan has ended, so its sites can't be loaded.",
  "device-code": "Enter the code we emailed you on the Account card, and the sites load on this computer.",
  device: "This computer isn't one of your OneProfile account's computers, so the sites can't be loaded here.",
  session: "OneProfile is in use on another computer, so the sites can't be loaded here. Choose Use it here instead to load them.",
  offline: "The sites need to reach OneProfile once a day, and it can't be reached now. Connect to the internet and they load again.",
  invalid: "The sites couldn't be checked, so none were loaded. They are tried again in a while.",
  outdated: "This version of OneProfile can't run the current sites: update it.",
  unconfigured: "This build of OneProfile has no backend to load its sites from.",
};

export interface SitesServiceOptions {
  api: ApiClient | null;
  config: BackendConfig;
  /** Where the copy is kept: the real userData's catalog/, which command-line, --isolated and spool runs share with the app. */
  dir: string;
  /** What encrypts the copy: the OS key (safeStorage). */
  vault: Vault;
  /** The signed-in account's user id, or null while no one is signed in. */
  account: () => string | null;
  /** Runs a checked catalog's script, for its registry (siteBundles.ts's registryOf). */
  load: (code: string) => SiteRegistry;
  /** Where a catalog refused, and why, is told: the app's error log. */
  log?: (line: string) => void;
  /** What downloads a catalog's script from its link. */
  fetch?: typeof fetch;
  /** The computer's clock (ms), and one that never goes back (performance.now). */
  now?: () => number;
  monotonic?: () => number;
  /** How often the catalog is asked for while the app runs. */
  refreshEveryMs?: number;
}

/** A catalog checked against the build's public key: its manifest, signed text and signature, and its script. */
interface Copy {
  manifest: CatalogManifest;
  text: string;
  signature: string;
  code: string;
}

/** The backend's last word that the account may have the catalog: its times, and when it came by this computer's clock. */
interface Access {
  environment: string;
  userId: string;
  authorizedAt: string;
  offlineUntil: string;
  /** When the answer came (ms), and the latest time the app has seen since: a clock moved back before it can't stretch the day. */
  receivedAt: number;
  seenAt: number;
}

/** How far the clock may be found behind what the app last saw before the copy is no longer trusted: a correction by the OS's time sync. */
const CLOCK_SLACK_MS = 5 * 60_000;
/** The largest script taken: a catalog is about a megabyte. */
const MAX_SCRIPT_BYTES = 64 * 1024 * 1024;

export class SitesService {
  private copy: Copy | null = null;
  private registry: SiteRegistry | null = null;
  private access: Access | null = null;
  private state: SitesState = { state: "loading" };
  private readonly listeners = new Set<(state: SitesState, registry: SiteRegistry | null) => void>();
  private asking: Promise<SitesState> | null = null;
  private started: Promise<SitesState> | null = null;
  private timers: NodeJS.Timeout[] = [];
  private expiry: NodeJS.Timeout | null = null;
  /** This process's own clock, which a clock set back while it runs can't move back. */
  private anchor: { wall: number; mono: number } | null = null;

  constructor(private readonly options: SitesServiceOptions) {}

  /** The sites now, and the registry to run while there is one. */
  current(): { state: SitesState; registry: SiteRegistry | null } {
    return { state: this.state, registry: this.state.state === "ready" ? this.registry : null };
  }

  /** Tells `listener` each time the sites change: a catalog loaded or replaced, or none to be used. */
  onChange(listener: (state: SitesState, registry: SiteRegistry | null) => void): void {
    this.listeners.add(listener);
  }

  /**
   * The copy kept, where it may still be used, then the backend asked: resolves once it answered
   * (or couldn't be reached), and asks again every 30 minutes from then on.
   */
  start(): Promise<SitesState> {
    this.started ??= (async () => {
      this.restore();
      const answer = await this.refresh();
      const every = this.options.refreshEveryMs ?? 30 * 60_000;
      this.timers.push(setInterval(() => void this.refresh(), every).unref());
      return answer;
    })();
    return this.started;
  }

  /** Asks the backend for the catalog now (a sign-in, the terms accepted), once at a time. */
  refresh(): Promise<SitesState> {
    this.asking ??= this.ask().finally(() => (this.asking = null));
    return this.asking;
  }

  /** Signed out: the copy may not be used until the backend lets an account have it again. */
  signedOut(): void {
    this.revoke("signed-out");
  }

  /** Stops asking (the tests'). */
  stop(): void {
    for (const timer of this.timers) clearInterval(timer);
    if (this.expiry) clearTimeout(this.expiry);
    this.timers = [];
    this.expiry = null;
  }

  private async ask(): Promise<SitesState> {
    const { api, config } = this.options;
    if (!api || config.state !== "configured" || !config.catalogPublicKey) return this.set({ state: "unavailable", reason: "unconfigured", message: UNAVAILABLE.unconfigured });
    const userId = this.options.account();
    if (!userId) {
      this.revoke("signed-out");
      return this.state;
    }
    if (this.state.state !== "ready") this.set({ state: "loading" });
    try {
      const answer = await api.getIfChanged<SiteCatalog>("/sites", this.copy ? `"${this.copy.manifest.version}"` : null, { timeoutMs: 15_000 });
      this.authorize(userId, answer.notModified ? accessIn(answer.headers) : answer.body.access);
      // The account may have the catalog, so it may use the copy it has while a new one can't be
      // taken: one that doesn't check out never replaces one that did, and one not downloaded is
      // tried again at the next check.
      let problem: unknown = null;
      if (!answer.notModified) {
        try {
          await this.take(answer.body.catalog);
        } catch (err) {
          problem = err;
          this.options.log?.(`SITES the catalog ${answer.body.catalog.version} wasn't taken: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      if (problem instanceof CatalogRefused) this.evaluate(/^The catalog is of format/.test(problem.message) ? "outdated" : "invalid", false);
      else this.evaluate("offline", !!problem);
    } catch (err) {
      const refusal = refusalOf(err);
      if (refusal) this.revoke(refusal);
      // Offline, or the backend in trouble: the copy kept, for as long as it may be used.
      else this.evaluate(err instanceof CatalogRefused ? "invalid" : "offline");
    }
    return this.state;
  }

  /** Takes `catalog`: its manifest checked against the build's key, its script downloaded and checked, run, and kept. */
  private async take(catalog: SiteCatalog["catalog"]): Promise<void> {
    const { config } = this.options;
    if (config.state !== "configured" || !config.catalogPublicKey) throw new CatalogRefused("This build has no catalog key");
    const manifest = verifiedManifest(catalog.manifest, catalog.signature, config.catalogPublicKey, config.environment);
    if (manifest.version !== catalog.version) throw new CatalogRefused(`The catalog's answer names ${catalog.version}, but its manifest ${manifest.version}`);
    if (this.copy?.manifest.version === manifest.version) return;
    if (this.copy && Date.parse(manifest.builtAt) < Date.parse(this.copy.manifest.builtAt)) throw new CatalogRefused(`The catalog ${manifest.version} is older than ${this.copy.manifest.version}, which this app has`);
    const code = await this.download(catalog.url, manifest);
    const copy: Copy = { manifest, text: catalog.manifest, signature: catalog.signature, code: code.toString("utf8") };
    const registry = this.run(copy);
    this.copy = copy;
    this.registry = registry;
    this.save("catalog.bin", { manifest: copy.text, signature: copy.signature, code: copy.code });
  }

  private async download(url: string, manifest: CatalogManifest): Promise<Buffer> {
    if (!url.startsWith("https://")) throw new CatalogRefused("The catalog's link isn't https");
    let response: Response;
    try {
      response = await (this.options.fetch ?? fetch)(url, { redirect: "error", signal: AbortSignal.timeout(60_000) });
    } catch (err) {
      throw new ApiError("network", `The catalog couldn't be downloaded (${err instanceof Error ? err.name : "no connection"})`);
    }
    if (!response.ok) throw new ApiError("http", `The catalog's download answered ${response.status}`, response.status);
    if (Number(response.headers.get("content-length") ?? 0) > MAX_SCRIPT_BYTES) throw new CatalogRefused("The catalog's script is too large");
    const code = Buffer.from(await response.arrayBuffer());
    checkScript(manifest, code);
    return code;
  }

  /** `copy`'s registry, or CatalogRefused where its script doesn't run as one. */
  private run(copy: Copy): SiteRegistry {
    try {
      return this.options.load(copy.code);
    } catch (err) {
      throw new CatalogRefused(`The catalog ${copy.manifest.version} doesn't load: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** The backend let `userId` have the catalog just now: kept, with when it came by this computer's clock. */
  private authorize(userId: string, access: SitesAccess): void {
    const authorizedAt = Date.parse(access?.authorizedAt);
    const offlineUntil = Date.parse(access?.offlineUntil);
    if (!(offlineUntil > authorizedAt)) throw new ApiError("invalid-response", "GET /sites answered no time the catalog may be used until");
    const { config } = this.options;
    const now = this.trustedNow();
    this.access = { environment: config.environment ?? "", userId, authorizedAt: access.authorizedAt, offlineUntil: access.offlineUntil, receivedAt: now, seenAt: now };
    this.save("access.bin", this.access);
  }

  /**
   * The state the copy and access kept make: ready while the copy may be used (`offline` saying the
   * backend or the catalog's download wasn't reached this time), otherwise unavailable for `otherwise`.
   */
  private evaluate(otherwise: SitesUnavailable, offline = true): void {
    const until = this.usableUntil();
    if (until === null || !this.copy || !this.registry) {
      this.set({ state: "unavailable", reason: otherwise, message: UNAVAILABLE[otherwise] });
      return;
    }
    this.set({ state: "ready", version: this.copy.manifest.version, sites: this.registry.siteFiles.length, usableUntil: new Date(until).toISOString(), offline });
    if (this.expiry) clearTimeout(this.expiry);
    // A day is within a timer's reach; checked again then, and the sites gone unless the backend let them stay.
    this.expiry = setTimeout(() => this.evaluate("offline"), Math.max(1000, until - this.trustedNow() + 1000));
    this.expiry.unref();
  }

  /** Until when (this computer's ms) the copy may be used by the account signed in, or null for not at all. */
  private usableUntil(): number | null {
    const access = this.access;
    const userId = this.options.account();
    if (!access || !userId || access.userId !== userId || access.environment !== this.options.config.environment) return null;
    const now = this.trustedNow();
    // The clock moved back past what the app saw: it can't tell how long it has been, so not at all.
    if (now < access.seenAt - CLOCK_SLACK_MS || now < access.receivedAt - CLOCK_SLACK_MS) return null;
    const until = access.receivedAt + (Date.parse(access.offlineUntil) - Date.parse(access.authorizedAt));
    if (!(now < until)) return null;
    if (now > access.seenAt + 60_000) {
      access.seenAt = now;
      this.save("access.bin", access);
    }
    return until;
  }

  /** No sites for `reason` until the backend lets the account have them again; the copy itself is kept, not to download it again. */
  private revoke(reason: SitesUnavailable): void {
    this.access = null;
    rmSync(path.join(this.options.dir, "access.bin"), { force: true });
    if (this.expiry) clearTimeout(this.expiry);
    this.expiry = null;
    this.set({ state: "unavailable", reason, message: UNAVAILABLE[reason] });
  }

  /** The copy and access kept, read as the app starts: the copy checked again, as anything on disk could have changed. */
  private restore(): void {
    const access = this.read<Access>("access.bin");
    if (access && typeof access.userId === "string" && Number.isFinite(access.receivedAt) && Number.isFinite(access.seenAt)) this.access = access;
    const kept = this.read<{ manifest: string; signature: string; code: string }>("catalog.bin");
    const { config } = this.options;
    if (kept && config.state === "configured" && config.catalogPublicKey && this.usableUntil() !== null) {
      try {
        const manifest = verifiedManifest(kept.manifest, kept.signature, config.catalogPublicKey, config.environment);
        checkScript(manifest, Buffer.from(kept.code, "utf8"));
        const copy: Copy = { manifest, text: kept.manifest, signature: kept.signature, code: kept.code };
        this.registry = this.run(copy);
        this.copy = copy;
      } catch {
        rmSync(path.join(this.options.dir, "catalog.bin"), { force: true });
      }
    }
    // Ready at once where the copy may be used (the backend not asked yet); otherwise the backend's answer says what there is.
    if (this.copy && this.usableUntil() !== null) this.evaluate("offline", false);
    else this.set({ state: "loading" });
  }

  private set(state: SitesState): SitesState {
    const changed = JSON.stringify(state) !== JSON.stringify(this.state);
    this.state = state;
    if (changed) for (const listener of this.listeners) listener(state, this.current().registry);
    return state;
  }

  private trustedNow(): number {
    const wall = (this.options.now ?? Date.now)();
    const mono = (this.options.monotonic ?? (() => performance.now()))();
    if (!this.anchor) {
      this.anchor = { wall, mono };
      return wall;
    }
    return Math.max(wall, this.anchor.wall + (mono - this.anchor.mono));
  }

  private read<T>(name: string): T | null {
    const file = path.join(this.options.dir, name);
    if (!existsSync(file)) return null;
    try {
      return JSON.parse(this.options.vault.decrypt(readFileSync(file))) as T;
    } catch {
      rmSync(file, { force: true });
      return null;
    }
  }

  private save(name: string, value: unknown): void {
    mkdirSync(this.options.dir, { recursive: true, mode: 0o700 });
    writeAtomic(path.join(this.options.dir, name), this.options.vault.encrypt(JSON.stringify(value)));
  }
}

/** A 304's authorization, from its headers. */
function accessIn(headers: Headers): SitesAccess {
  const authorizedAt = headers.get("x-authorized-at");
  const offlineUntil = headers.get("x-offline-until");
  if (!authorizedAt || !offlineUntil) throw new ApiError("invalid-response", "GET /sites answered 304 without its authorization", 304);
  return { authorizedAt, offlineUntil };
}

/** Why the backend refused the account the catalog, where it did: it is then not to be used at all, offline or not. */
function refusalOf(err: unknown): SitesUnavailable | null {
  if (!(err instanceof ApiError) || err.kind !== "http") return null;
  if (err.status === 401) return "signed-out";
  // Another computer has the account's session (the request was made again once it was asked for).
  if (err.code === "session_required" || err.code === "session_taken_over") return "session";
  if (err.status !== 403) return null;
  if (err.code === "terms_required") return "terms";
  if (err.code === "account_disabled") return "disabled";
  if (err.code === "account_expired") return "expired";
  if (err.code === "device_pending") return "device-code";
  return "device";
}
