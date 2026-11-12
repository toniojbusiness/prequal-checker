import { renameSync, rmSync } from "node:fs";
import path from "node:path";
import { HEALTH_DUE_DAYS, needOf, type HealthCheck, type HealthOutcome, type HealthSite, type HealthView, type Profile } from "../shared/types";
import { parkedReason } from "./adapters/guards";
import type { FillOutcome, PageShape } from "./adapters/stepFiller";
import { whyNotSaved } from "./files";
import type { Vault } from "./profiles";
import { type Kind, plainOf, readResult, vaultUnavailable, writeSealed } from "./sealed";

/**
 * The weekly health check's rules (the run itself is healthRunner.ts): how a site's test run is
 * judged, how its form is compared with the last check's, and what is kept between checks.
 */

/**
 * The profile a check fills sites with, and what of it no request may carry: with `address` (the
 * owner's internal build's, buildMode.ts), the profile with that address in place of its own, and
 * nothing withheld, as its codes go to that address; with none (a customer's build), the profile
 * as it is, its email, phone and SSN never sent, so no site creates, submits or emails or texts a
 * code (healthRunner.ts stops a site's check at the first request that would carry one).
 */
export function healthProfile(saved: Profile, address: string | null): { profile: Profile; withheld: string[] } {
  if (address) return { profile: { ...saved, email: address }, withheld: [] };
  return { profile: saved, withheld: [saved.email, saved.phone, saved.ssn].map((value) => (value ?? "").trim()).filter(Boolean) };
}

/** A site's form as a check saw it: per page reached, its fields' controls and wordings, sorted. */
export type Fingerprint = string[][];

/** A field's wording, without what changes from load to load: case, spacing, "*" and "(optional)". */
function wordingOf(text: string): string {
  return text.toLowerCase().replace(/\(optional\)|\*/g, " ").replace(/\s+/g, " ").trim();
}

/** The fields of each page a run recorded (AdapterContext.recordPage), in order: no values, only labels. */
export function fingerprintOf(shapes: readonly PageShape[]): Fingerprint {
  return shapes.map((shape) => [...new Set(shape.fields.map((f) => `${f.control}: ${wordingOf(f.question || f.label)}`).filter((key) => !/: $/.test(key)))].sort());
}

/** A field as a reason names it: its wording, quoted. */
const quoted = (key: string) => `"${key.slice(key.indexOf(": ") + 2)}"`;

/** Up to four fields, and how many more, and whether that is one field or more. */
function some(keys: string[]): [string, boolean] {
  const named = keys.slice(0, 4).map(quoted);
  if (keys.length > 4) named.push(`${keys.length - 4} more`);
  const list = named.length > 1 ? `${named.slice(0, -1).join(", ")} and ${named.at(-1)}` : named[0]!;
  return [list, keys.length > 1];
}

/**
 * How a site's form differs from the last check's, over the pages both reached: the fields
 * added and removed, as a clause ('"phone number" was added'), or null for none (or nothing to
 * compare with).
 */
export function formChange(before: Fingerprint | undefined, after: Fingerprint): string | null {
  if (!before?.length || !after.length) return null;
  const pages = Math.min(before.length, after.length);
  const was = new Set(before.slice(0, pages).flat());
  const now = new Set(after.slice(0, pages).flat());
  const added = [...now].filter((k) => !was.has(k));
  const gone = [...was].filter((k) => !now.has(k));
  if (!added.length && !gone.length) return null;
  const clause = (keys: string[], verb: string) => {
    const [list, many] = some(keys);
    return `${list} ${many ? "were" : "was"} ${verb}`;
  };
  return [added.length ? clause(added, "added") : "", gone.length ? clause(gone, "removed") : ""].filter(Boolean).join(" and ");
}

/** Page or hand-off wording that asks for a code texted to a phone. */
const TEXTED = /\b(texted|text message|sms)\b|\btext(ed)? (you )?a (\d-digit |verification |security )?code\b|\b(verify|confirm) your (phone|mobile)( number)?\b|\bphone number to confirm\b|\bcode (we )?sent to (your )?(phone|mobile|\(?\d{3}\)?|\*+|\+1)/i;

/** Whether wording (a hand-off's, or the page's) asks for a code texted to a phone. */
export function asksForText(text: string): boolean {
  return TEXTED.test(text);
}

/** How a site's check ended, as healthRunner saw it. */
export interface CheckEnd {
  kind: HealthSite["kind"];
  /** What the site's fill returned, if it did. */
  outcome?: FillOutcome;
  /** The hand-off that ended it: test runs stop at the first. */
  handOff?: string;
  /** Why it failed, if it did. */
  error?: string;
  /** A block the site put up: "showed an Access Denied page", "blocked the connection (ERR_CONNECTION_RESET)". */
  blocked?: string;
  /** The page asked for a code texted to a phone. */
  texted?: boolean;
  /** A customer's check: it stopped at a request that would have carried the profile's email, phone or SSN, which was never sent. */
  withheld?: boolean;
  /** How its form differs from the last check's (formChange). */
  change?: string | null;
}

/** A hand-off's reason without its instructions for the panel: "The site is asking for a CAPTCHA." */
export function plainReason(reason: string): string {
  let text = parkedReason(reason).replace(/ ?Run it again to get back to this step\.$/, "").trim();
  // Then its last sentences that say what to do in the panel ("Complete it in the panel.").
  for (let cut = text; ; text = cut) {
    cut = text.replace(/(^|(?<=[.!?]) )[^.!?]*\bin the panel\b[^.!?]*[.!?]$/, "").trim();
    if (cut === text || !cut) break;
  }
  return text || reason.trim();
}

/** What a site reached, for its reason, by how its fill ended. */
const REACHED: Partial<Record<FillOutcome, string>> = {
  "results-page": "It reached its results page.",
  "existing-account": "The test address already has an account here, and the site said so.",
  submitted: "It reached the site's account pages.",
  "review-before-submit": "It filled up to its final step.",
};

/** The reason of a site that stopped on a page it didn't recognise. */
const UNRECOGNIZED = "It stopped on a page with no questions it recognises.";

/**
 * Wording as one sentence: capitalised, with its end stop; "Couldn't find ..." told of the site,
 * "It couldn't find ...".
 */
function sentence(text: string): string {
  const t = text.trim().replace(/^(couldn't|could not|can't|cannot|didn't|did not|stopped|failed)\b/i, (verb) => `It ${verb.toLowerCase()}`);
  return t.charAt(0).toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? "" : ".");
}

/**
 * A site's outcome and reason in a health check, from how its test run ended. The reason is one
 * sentence that doesn't repeat what the card's group heading and pill already say.
 */
export function judge(end: CheckEnd): { outcome: HealthOutcome; reason: string } {
  const handOff = end.handOff && plainReason(end.handOff);
  if (end.texted || (end.handOff && asksForText(end.handOff))) return { outcome: "sms", reason: "It asks for a code texted to a phone." };
  if (end.blocked) return { outcome: "bot-check", reason: `The site ${end.blocked}.` };
  if (end.handOff && needOf(end.handOff) === "bot-check") return { outcome: "bot-check", reason: handOff! };
  // A changed form, said after what the run did: "..., and since the last check, "phone" was added."
  const withChange = (reason: string) => (end.change ? `${reason.replace(/[.!?]$/, "")}, and since the last check, ${end.change}.` : reason);
  let reached: string | undefined;
  if (end.withheld) reached = "It filled up to the step that sends your details, and stopped there.";
  else if (end.handOff && needOf(end.handOff) === "code") reached = "It reached its emailed-code step.";
  else if (end.outcome === "final-step") reached = end.kind === "signup" ? "It filled up to its create button." : end.kind === "quote" ? "It filled up to its quote button." : end.kind === "hardpull" ? "It reached the application's step that sends it, and stopped there." : "It filled up to its final step.";
  else if (end.outcome && REACHED[end.outcome]) reached = REACHED[end.outcome];
  if (reached) return { outcome: end.change ? "changed" : "passed", reason: withChange(reached) };
  if (end.outcome === "unrecognized-page") return { outcome: "changed", reason: withChange(UNRECOGNIZED) };
  const why = sentence(handOff ?? end.error ?? "The run ended without saying why.");
  return { outcome: end.change ? "changed" : "unreached", reason: withChange(why) };
}

/** Whether the check's run of a site saw its whole form, so its fingerprint is the next check's to compare with. */
export function keepsFingerprint(outcome: HealthOutcome, reason: string): boolean {
  return outcome === "passed" || (outcome === "changed" && !reason.startsWith(UNRECOGNIZED.slice(0, -1)));
}

/** The order a check takes the sites in: those the last check didn't get to first, then the longest unchecked. */
export function checkOrder<T extends { id: string }>(sites: readonly T[], last: HealthCheck | null): T[] {
  const ended = new Map((last?.sites ?? []).filter((s) => s.state === "checked" && s.outcome !== "skipped" && s.endedAt).map((s) => [s.id, s.endedAt!]));
  return sites
    .map((site, i) => ({ site, i, at: ended.get(site.id) ?? "" }))
    .sort((a, b) => a.at.localeCompare(b.at) || a.i - b.i)
    .map(({ site }) => site);
}

/** Whether another full check is due: none has ended in HEALTH_DUE_DAYS days. */
export function isDue(lastFull: string | null, now = Date.now()): boolean {
  return !lastFull || now - Date.parse(lastFull) > HEALTH_DUE_DAYS * 24 * 60 * 60_000;
}

/** About how long a check of `count` sites takes, `concurrency` at once, in minutes. */
export function minutesFor(count: number, concurrency: number): number {
  return Math.max(1, Math.round((count * 75) / concurrency / 60));
}

/** The saved health check: the last one, when the last full one ended, and each site's last fingerprint. */
export interface HealthFile {
  check: HealthCheck | null;
  lastFull: string | null;
  fingerprints: Record<string, Fingerprint>;
}

/** When a saved check last moved: its end, else its start, or else when the last full one ended. */
const movedAt = (data: HealthFile) => data.check?.endedAt ?? data.check?.startedAt ?? data.lastFull ?? "";

/**
 * The health check as a sealed record (sealed.ts): of it and a plaintext copy an older version
 * wrote, the check that moved last, the last full one's end, and every site's latest fingerprint.
 */
export const HEALTH: Kind<HealthFile> = {
  valid: (data): data is HealthFile => !!data && typeof data === "object" && !!(data as HealthFile).fingerprints && typeof (data as HealthFile).fingerprints === "object",
  merge: (sealed, plain) => {
    const [later, earlier] = movedAt(plain) > movedAt(sealed) ? [plain, sealed] : [sealed, plain];
    const lastFull = [later.lastFull, earlier.lastFull].filter((at): at is string => !!at).sort().at(-1) ?? null;
    return { check: later.check, lastFull, fingerprints: { ...earlier.fingerprints, ...later.fingerprints } };
  },
};

/** The health check's file in a userData folder, global to every profile: it is about the sites. Sealed with `vault`. */
export class HealthStore {
  /** `warn` hears what couldn't be read or saved, in words for the user. */
  constructor(private readonly file: () => string, private readonly vault: Vault, private readonly warn: (message: string) => void = () => undefined) {}

  load(): HealthFile {
    const file = this.file();
    // A second time once an unreadable one is set aside, for a plaintext copy beside it.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const data = readResult(file, this.vault, HEALTH, { setAside: (name) => this.warn(`An older copy of the saved health check couldn't be read. It is kept as ${name}.`) });
        if (data) return data;
        break;
      } catch (err) {
        if (vaultUnavailable(err)) throw err;
        console.error("Could not read the health check record; starting a new one", err);
        const aside = `${file}.unreadable-${Date.now()}`;
        try {
          renameSync(file, aside);
          this.warn(`The saved health check couldn't be read, so a new record was started (the old one is kept as ${path.basename(aside)}).`);
        } catch (renameErr) {
          console.error("Could not set the unreadable health check record aside", renameErr);
          break;
        }
      }
    }
    return { check: null, lastFull: null, fingerprints: {} };
  }

  /** Writes the check, sealed, and removes a plaintext copy beside it, which the check written was loaded with. */
  save(data: HealthFile): void {
    const file = this.file();
    try {
      writeSealed(file, this.vault, data);
      rmSync(plainOf(file), { force: true });
    } catch (err) {
      console.error("Could not save the health check", err);
      this.warn(`The health check couldn't be saved: ${whyNotSaved(err)}.`);
    }
  }

  /** The saved check as the sidebar shows it, but who may run one; one that never ended was cut short by the app closing. */
  view(going: HealthCheck | null, now = Date.now()): Omit<HealthView, "offered"> {
    const data = this.load();
    const check = going ?? interrupted(data.check);
    return { check, lastFull: data.lastFull, due: isDue(data.lastFull, now) };
  }
}

/** A saved check that never ended, as the app closing left it: its running sites weren't checked. */
function interrupted(check: HealthCheck | null): HealthCheck | null {
  if (!check || check.endedAt) return check;
  return {
    ...check,
    interrupted: true,
    sites: check.sites.map((s) => (s.state === "running" ? { ...s, state: "queued", reason: "", startedAt: undefined } : s)),
  };
}

export function healthFile(userData: string): string {
  return path.join(userData, "health-check.bin");
}
