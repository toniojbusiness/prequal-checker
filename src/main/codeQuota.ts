import { msg, msgn } from "../shared/i18n";
import { randomBytes } from "node:crypto";
import { renameSync, rmSync } from "node:fs";
import path from "node:path";
import { updateShared, whyNotSaved } from "./files";
import type { Platform } from "./platforms";
import type { Vault } from "./profiles";
import { type Kind, plainOf, readResult, rekeyed, saltedKey, vaultUnavailable, writeSealed } from "./sealed";

/**
 * How a code a run asked a site for went: it reached Gmail ("received"), Gmail was read and it
 * never came ("missing", the platform refusing to send it), or no one could tell ("unknown": a
 * test run, Gmail not connected, or the user typed it in first).
 */
export type CodeResult = "received" | "missing" | "unknown";

/** One emailed code a run asked a site for. */
export interface CodeRequest {
  /** When, ms. */
  at: number;
  site: string;
  result: CodeResult;
  /**
   * A refusal ("missing") the site's own words said was its platform's limit (Koala's "Too many
   * attempts", AdapterContext.platformRefused): it closes the platform even below the limit
   * (siteMissed), as the platform said so.
   */
  platform?: true;
}

/**
 * How many codes a platform sends one email address: `codes` in any `windowMs`, and once it
 * stops sending them, none for `pauseMs`, doubling with each further code it refuses (each
 * request it refuses may keep the address blocked longer).
 */
export interface CodeLimit {
  codes: number;
  windowMs: number;
  pauseMs: number;
  /** Known ahead (KNOWN_LIMITS), or learned when the platform stopped sending codes. */
  source: "known" | "learned";
  /** For a learned limit: when it was learned, ISO. */
  learnedAt?: string;
  /**
   * What the platform limits: emailed codes (the default), or new accounts, each sign-up run that
   * clicks its create button counting as one (BigCommerce's).
   */
  counts?: "codes" | "accounts";
  /**
   * Whose codes or new accounts it limits: each email address's (the default), or those of every
   * address on one computer together (Koala's, which refused two profiles' sign-ups once 5 were
   * made between them), so one count is kept for the computer.
   */
  per?: "address" | "computer";
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/**
 * Limits known ahead, by platform id. Shopify sent each address 5 codes, across all its stores,
 * then none (2026-10-11: two addresses, 5 each within 8 minutes, then nothing for the next 6
 * stores); an address was sent codes again 1 h 50 min later, and 5 stores an address every 65
 * minutes then went through; an address asked again every few hours was never sent another.
 * Paced at 4: on 2026-10-12, two batches of 5 stores for one address (each a code within two
 * minutes) had the 5th code typed and answered with Shopify's "Page temporarily unavailable",
 * its account not made, and both went through as the first of the next window.
 *
 * Koala (Chowly's restaurant ordering and loyalty platform, families/koala.ts) makes one computer
 * 5 new accounts across its brands, then answers "Too many attempts, please wait about an hour":
 * the first 5 brands of every YOLO run of them were made (2026-11-03, -10 and -12), the 6th and
 * on refused, and a run of two profiles made 5 between them, each brand once. It let 5 more
 * through 15 to 40 minutes after a refusal on some days and none for 2 hours on 2026-11-12, as
 * a run tried a brand every 30 s. So it is paced at 4 per computer per 60 minutes, and left an
 * hour after it says so (its words close it at once: AdapterContext.platformRefused), doubling
 * while it keeps saying it.
 *
 * CampusHub (PrismRBS's college stores, families/campushub.ts) has no count limit: 67 accounts
 * in 85 minutes on 2026-11-10 and 25 in 18 minutes on 2026-11-12. But it turns every store's
 * create down for hours at a time, from one computer: on 2026-11-12 from 05:14 to 06:50 UTC, and
 * all of a 2-hour run on 2026-11-03. So it isn't paced, and two refusals in a row (one may be the
 * store's own) leave it 2 hours, doubling while it refuses.
 */
export const KNOWN_LIMITS: Record<string, Omit<CodeLimit, "source">> = {
  shopify: { codes: 4, windowMs: 65 * MINUTE, pauseMs: 3 * HOUR },
  bigcommerce: { codes: 4, windowMs: 60 * MINUTE, pauseMs: HOUR, counts: "accounts" },
  koala: { codes: 4, windowMs: 60 * MINUTE, pauseMs: HOUR, counts: "accounts", per: "computer" },
  campushub: { codes: Infinity, windowMs: 60 * MINUTE, pauseMs: HOUR, counts: "accounts", per: "computer" },
};

/**
 * BigCommerce makes one address only so many new accounts across its stores: on 2026-10-15 each
 * profile's first 5 shops (started 20 s apart, within 2 minutes) made theirs, and every one after
 * answered "An internal error occurred while trying to create your account", still 15 minutes on,
 * and a store refused then made both addresses' accounts 2 hours after the last refusal; on
 * 2026-10-13 one address had made 8 in 25 minutes, a few minutes apart, and 22 that day. So it is
 * a window, not a lifetime limit. On 2026-10-17 one address made 4 accounts at 03:07-03:12, had
 * every create from 03:37 refused but one, and made 4 more at 04:09-04:13, less than 2 minutes
 * after a refusal: about 4 per 60 minutes, a refusal not keeping the address blocked longer. So
 * it is paced at 4 new accounts per address per 60 minutes, and left an hour after a refusal
 * (KNOWN_LIMITS.bigcommerce).
 */
export function countsAccounts(platform: Platform): boolean {
  return KNOWN_LIMITS[platform.id]?.counts === "accounts";
}

/**
 * What a real sign-up run records for a platform that counts new accounts (countsAccounts), once
 * it clicked the create button (`clicked`), made or not: "received" for the account made
 * (`created`), "missing" for one the platform refused (the run ended without it, set aside or
 * failed), and "unknown" where that can't be told: the site took the form but the account isn't
 * finished yet (`outcome` "submitted"), or the run was stopped part way (`state` "cancelled").
 * Nothing for a run that never clicked it, nor for a site that had the account already.
 */
export function accountResult(run: { clicked: boolean; created: boolean; outcome?: string; state: string }): CodeResult | null {
  if (!run.clicked || run.outcome === "existing-account") return null;
  if (run.created) return "received";
  if (run.state === "cancelled" || run.outcome === "submitted") return "unknown";
  return "missing";
}

/** After a code that never came, where no limit is known: the platform is left this long. */
const PAUSE_MS = 3 * HOUR;
/** The longest a run leaves a platform after codes that never came. */
const MAX_PAUSE_MS = 24 * HOUR;
/** A learned limit's window: the codes that came before one never did count within it. */
const LEARN_WINDOW_MS = 65 * MINUTE;
/** How far back the codes that came before a refused one are counted, to learn the limit. */
const LEARN_LOOKBACK_MS = 6 * HOUR;
/** Requests older than this are dropped from the record. */
const KEEP_MS = 7 * 24 * HOUR;

/** Whether a run may ask the platform for a code for this address now, and if not, until when and why. */
export type QuotaState =
  | { open: true }
  | { open: false; until: number; reason: string; accounts?: true; computer?: true; cause?: string };

/** "3:10 PM", for a reason the sidebar and a command-line run show. */
function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/**
 * Whether the platform will send this address a code now, from the codes asked of it before
 * (`requests`, oldest first), its limit if one is known or learned, and `pending`: codes asked
 * for right now, whose result isn't in yet. Closed after a code that never came, for the pause
 * (unless the site, not the platform, missed it: siteMissed), and while the window already holds
 * the limit's codes, until the oldest of them leaves it. For a limit per computer, `requests` and
 * `pending` are every address's on it.
 */
export function quotaState(platform: Platform, requests: readonly CodeRequest[], limit: CodeLimit | undefined, now: number, pending = 0): QuotaState {
  let misses = 0;
  for (let i = requests.length - 1; i >= 0 && requests[i]!.result === "missing"; i--) misses++;
  if (misses && !siteMissed(requests, limit)) {
    const pause = Math.min((limit?.pauseMs ?? PAUSE_MS) * 2 ** (misses - 1), MAX_PAUSE_MS);
    const until = requests.at(-1)!.at + pause;
    if (now < until) {
      const params = { platform: platform.name, time: clock(requests.at(-1)!.at), count: misses };
      const cause = limit?.counts === "accounts" && limit.per === "computer"
        ? misses > 1 ? msg("{platform} stopped making new accounts on this computer at {time} ({count} times in a row)", params) : msg("{platform} stopped making new accounts on this computer at {time}", params)
        : limit?.counts === "accounts"
        ? misses > 1 ? msg("{platform} stopped making this address new accounts at {time} ({count} times in a row)", params) : msg("{platform} stopped making this address new accounts at {time}", params)
        : misses > 1 ? msg("{platform} stopped sending this address codes at {time} ({count} times in a row)", params) : msg("{platform} stopped sending this address codes at {time}", params);
      return {
        open: false,
        until,
        ...(limit?.counts === "accounts" ? { accounts: true as const } : {}),
        ...(limit?.per === "computer" ? { computer: true as const } : {}),
        reason: msg("{@cause}, so its sites wait until {time}.", { cause, time: clock(until) }),
        cause,
      };
    }
  }
  if (!limit) return { open: true };
  const recent = requests.filter((r) => r.at > now - limit.windowMs);
  if (recent.length + pending < limit.codes) return { open: true };
  // With codes pending, the window frees up no sooner than its oldest code leaves it.
  const until = (recent[0]?.at ?? now) + limit.windowMs;
  const per = limit.windowMs % HOUR === 0 ? msg("{hours} h", { hours: limit.windowMs / HOUR }) : msg("{minutes} min", { minutes: Math.round(limit.windowMs / MINUTE) });
  const params = { platform: platform.name, per, had: recent.length + pending };
  const cause = limit.counts === "accounts" && limit.per === "computer"
    ? msgn(limit.codes, "{platform} makes one computer about {n} new account per {@per}, and this one has had {had}", "{platform} makes one computer about {n} new accounts per {@per}, and this one has had {had}", params)
    : limit.counts === "accounts"
    ? msgn(limit.codes, "{platform} makes one address about {n} new account per {@per}, and this one has had {had}", "{platform} makes one address about {n} new accounts per {@per}, and this one has had {had}", params)
    : limit.source === "learned"
    ? msgn(limit.codes, "{platform} sends one address about {n} code per {@per} (learned when it stopped sending them), and this one has had {had}", "{platform} sends one address about {n} codes per {@per} (learned when it stopped sending them), and this one has had {had}", params)
    : msgn(limit.codes, "{platform} sends one address about {n} code per {@per}, and this one has had {had}", "{platform} sends one address about {n} codes per {@per}, and this one has had {had}", params);
  return {
    open: false,
    until: Math.max(until, now + MINUTE),
    ...(limit.counts === "accounts" ? { accounts: true as const } : {}),
    ...(limit.per === "computer" ? { computer: true as const } : {}),
    reason: msg("{@cause}, so its sites wait until {time}.", { cause, time: clock(Math.max(until, now + MINUTE)) }),
    cause,
  };
}

/**
 * Whether the one code in a row that never came (the last of `requests`) is the site's own
 * failure rather than the platform stopping: where the platform's limit is known and the window
 * before it held fewer codes than that, as when American Freight's code never came minutes after
 * Allbirds' did, on Shopify, which sends an address 5. A second code in a row that never comes is
 * the platform's, whatever the count, and so is one the site said was (CodeRequest.platform).
 */
function siteMissed(requests: readonly CodeRequest[], limit: CodeLimit | undefined): boolean {
  const miss = requests.at(-1);
  if (limit?.source !== "known" || !miss || miss.result !== "missing" || miss.platform || requests.at(-2)?.result === "missing") return false;
  return requests.filter((r) => r !== miss && r.at > miss.at - limit.windowMs && r.at <= miss.at).length < limit.codes;
}

/**
 * The limit a platform shows by refusing a code (`miss`), from the codes that came, or may have,
 * before it within the lookback (`before`, oldest first): as many as those, per window. None when
 * nothing came before, as a site's first code going missing says nothing of a limit, and never
 * more than a limit already learned.
 */
export function learnLimit(before: readonly CodeRequest[], miss: CodeRequest, learned: CodeLimit | undefined): CodeLimit | undefined {
  const lastMiss = before.findLastIndex((r) => r.result === "missing");
  const sent = before.slice(lastMiss + 1).filter((r) => r.result !== "missing" && r.at > miss.at - LEARN_LOOKBACK_MS && r.at <= miss.at);
  if (!sent.length) return learned;
  const codes = Math.min(sent.length, learned?.codes ?? Infinity);
  return { codes, windowMs: LEARN_WINDOW_MS, pauseMs: PAUSE_MS, source: "learned", learnedAt: new Date(miss.at).toISOString() };
}

/** Where the record keeps the requests of a platform whose limit is per computer (CodeLimit.per), in place of an address's hash. */
const COMPUTER = "computer";

/** The saved record: per platform, its learned limit and each address's requests, by salted hash (or COMPUTER's). */
export interface QuotaFile {
  salt: string;
  platforms: Record<string, { learned?: CodeLimit; addresses: Record<string, CodeRequest[]> }>;
}

/**
 * The record as a sealed one (sealed.ts): a plaintext copy an older version wrote is merged in, each
 * platform's requests per address, the addresses of `emails` keyed again with the sealed record's
 * salt where the copy has one of its own, and the limit learned last.
 */
export function quotaKind(emails: readonly string[]): Kind<QuotaFile> {
  return {
    valid: (data): data is QuotaFile => !!data && typeof (data as QuotaFile).salt === "string" && !!(data as QuotaFile).platforms && typeof (data as QuotaFile).platforms === "object",
    merge: (sealed, plain) => {
      const platforms = structuredClone(sealed.platforms);
      for (const [id, theirs] of Object.entries(plain.platforms)) {
        const entry = (platforms[id] ??= { addresses: {} });
        const learned = [entry.learned, theirs.learned].filter((l): l is CodeLimit => !!l).sort((a, b) => (a.learnedAt ?? "").localeCompare(b.learnedAt ?? "")).at(-1);
        if (learned) entry.learned = learned;
        for (const [key, requests] of Object.entries(theirs.addresses ?? {})) {
          const into = rekeyed(key, plain.salt, sealed.salt, emails);
          const seen = new Set((entry.addresses[into] ?? []).map((r) => JSON.stringify(r)));
          entry.addresses[into] = [...(entry.addresses[into] ?? []), ...requests.filter((r) => !seen.has(JSON.stringify(r)))].sort((a, b) => a.at - b.at);
        }
      }
      return { salt: sealed.salt, platforms };
    },
  };
}

/**
 * The emailed codes runs asked each platform for, per email address, kept across restarts and
 * across profiles in one file (the address only as a salted hash; a platform whose limit is per
 * computer, every address's together), so a run can leave a platform whose sites would ask for
 * more codes than it sends one address (quotaState), and come back to them once it sends codes
 * again. Read again on every call, and changed with its lock held, as
 * runs in other processes (a spool runner, a command-line sweep) write it too. `warn` hears what
 * couldn't be read or saved, in words for the user.
 */
export class CodeQuotas {
  /** Sealed with `vault` (sealed.ts). */
  constructor(private readonly file: () => string, private readonly vault: Vault, private readonly warn: (message: string) => void = () => undefined) {}

  /** The record as saved; a plaintext copy an older version wrote is merged in (`email`'s requests keyed again where it has a salt of its own). */
  private read(email?: string): QuotaFile {
    const file = this.file();
    // A second time once an unreadable one is set aside, for a plaintext copy beside it.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const data = readResult(file, this.vault, quotaKind(email ? [email] : []), {
          setAside: (name) => this.warn(msg("An older copy of the record of the codes runs asked each platform for couldn't be read. It is kept as {file}.", { file: name })),
        });
        if (data) return data;
        break;
      } catch (err) {
        if (vaultUnavailable(err)) throw err;
        console.error("Could not read the code quota record; starting a new one", err);
        const aside = `${file}.unreadable-${Date.now()}`;
        try {
          renameSync(file, aside);
          this.warn(msg("The record of the codes runs asked each platform for couldn't be read, so a new one was started (the old one is kept as {file}). Until it has learned again, a platform may be asked for more codes than it sends.", { file: path.basename(aside) }));
        } catch (renameErr) {
          console.error("Could not set the unreadable code quota record aside", renameErr);
          break;
        }
      }
    }
    return { salt: randomBytes(16).toString("hex"), platforms: {} };
  }

  /** Writes the record, sealed, and removes a plaintext copy beside it, which the record written was read with. */
  private write(data: QuotaFile): void {
    const file = this.file();
    try {
      writeSealed(file, this.vault, data);
      rmSync(plainOf(file), { force: true });
    } catch (err) {
      console.error("Could not save the code quota record", err);
      this.warn(msg("The code a run asked for couldn't be saved to the record of each platform's codes: {@why}.", { why: whyNotSaved(err) }));
    }
  }

  /** Where `email`'s requests are kept: under its salted hash, or under COMPUTER for a limit per computer. */
  private keyOf(data: QuotaFile, email: string, limit?: CodeLimit): string {
    return limit?.per === "computer" ? COMPUTER : saltedKey(data.salt, email);
  }

  /** The platform's limit: known ahead, else learned. */
  limit(platform: Platform): CodeLimit | undefined {
    const known = KNOWN_LIMITS[platform.id];
    return known ? { ...known, source: "known" } : this.read().platforms[platform.id]?.learned;
  }

  /**
   * Whether a run may ask the platform for a code for `email` now (quotaState): `pending` codes are
   * being asked for with this address, and `pendingHere` with any on this computer, for a limit per
   * computer (`pending` where unsaid).
   */
  state(platform: Platform, email: string, now = Date.now(), pending = 0, pendingHere = pending): QuotaState {
    const data = this.read(email);
    const known = KNOWN_LIMITS[platform.id];
    const entry = data.platforms[platform.id];
    const limit = known ? { ...known, source: "known" as const } : entry?.learned;
    return quotaState(platform, entry?.addresses[this.keyOf(data, email, limit)] ?? [], limit, now, limit?.per === "computer" ? pendingHere : pending);
  }

  /**
   * Saves a code a run asked the platform for, for `email`. A code that never came teaches the
   * platform's limit where none is known (learnLimit); returns the limit learned, if it changed.
   */
  record(platform: Platform, email: string, request: CodeRequest): CodeLimit | undefined {
    // The plaintext file's lock, which older versions hold as they write it.
    return updateShared(plainOf(this.file()), () => this.add(platform, email, request));
  }

  private add(platform: Platform, email: string, request: CodeRequest): CodeLimit | undefined {
    const data = this.read(email);
    const entry = (data.platforms[platform.id] ??= { addresses: {} });
    const known = KNOWN_LIMITS[platform.id];
    const key = this.keyOf(data, email, known && { ...known, source: "known" });
    const before = (entry.addresses[key] ?? []).filter((r) => r.at > request.at - KEEP_MS);
    let learned: CodeLimit | undefined;
    if (request.result === "missing" && !KNOWN_LIMITS[platform.id]) {
      const next = learnLimit(before, request, entry.learned);
      if (next && next.codes !== entry.learned?.codes) learned = entry.learned = next;
    }
    entry.addresses[key] = [...before, request].sort((a, b) => a.at - b.at);
    this.write(data);
    return learned;
  }
}

/** The record's file in a userData folder. */
export function quotaFile(userData: string): string {
  return path.join(userData, "code-quotas.bin");
}
