import { msg } from "../shared/i18n";
import { createHash } from "node:crypto";
import { siteQuestionKey, type SiteRecord } from "../shared/types";
import { isLedger, type LedgerFile, mergeRecord } from "./ledger";
import { rekeyed } from "./sealed";

/**
 * How a backup's sync (backupSync.ts) merges the account's profiles on this computer with the
 * backup's, given both as they were at the last sync (the base): three ways, profile by profile, so
 * what changed on one side alone is taken, and nothing changed on both is ever lost.
 *
 * - A profile is its name, its values (profile.bin) and its site ledger, and is the same profile
 *   on every computer by its sync id (profiles.ts).
 * - Its ledger merges site by site: a site's record changed on one side is taken, and on both the
 *   later run's is kept with what is kept once known (ledger.ts mergeRecord). Never a conflict.
 * - Its values merge in parts: its details (every field the editor saves) as one, as they go
 *   together (a street and its ZIP code); each saved site password, Site questions answer and
 *   remembered answer on its own, as runs add them. A part changed on one side is taken; changed
 *   differently on both is a conflict.
 * - Its name: renamed on one side, taken; on both, this computer's is kept, and the notice says so.
 * - A conflict keeps both: this computer's profile stays as it is (its ledger merged), and the
 *   other computer's is added beside it as a copy, named for that computer, for the user to pick
 *   from (Conflict). A profile deleted on one side and changed on the other is kept, changed.
 */

/** One profile as a backup holds it. */
export interface SyncedProfile {
  /** Its sync id, the same on every computer. */
  id: string;
  name: string;
  /** Its values as saved, or null for a profile never filled in. */
  profile: Record<string, unknown> | null;
  /** Its site ledger as saved (ledger.ts LedgerFile), or null for none. */
  ledger: Record<string, unknown> | null;
}

/** A profile changed on two computers before they synced, kept twice: `kept` this side's, `copy` the other's, by sync id, for the user to choose. */
export interface Conflict {
  kept: string;
  copy: string;
  /** The computer the copy's changes came from, by its name. */
  by: string;
  at: string;
}

/** The account's profiles and its conflicts not yet chosen, as a backup or a computer holds them. */
export interface Snapshot {
  profiles: SyncedProfile[];
  conflicts: Conflict[];
}

/** What a sync does to this computer's profiles: each is applied with the profile's files locked, merging again what changed meanwhile (mergeContent). */
export type SyncStep =
  /** A profile the other computer added, or one deleted here that it changed: added here, with its sync id. */
  | { kind: "add"; profile: SyncedProfile }
  /** A profile the other computer changed: its changes merged into this one's. */
  | { kind: "update"; id: string }
  /** A profile the other computer deleted, unchanged here since. */
  | { kind: "remove"; id: string }
  /** A conflict: the other computer's profile `profile` (a new sync id, its name for the copy) added beside this one's, `of`; and `of` takes the other's ledger and name merged in. */
  | { kind: "copy"; of: string; profile: SyncedProfile };

export interface SyncPlan {
  steps: SyncStep[];
  /** The conflicts not yet chosen, after this sync. */
  conflicts: Conflict[];
  /** What the user is told, in words, by profile name. */
  notices: string[];
}

/** `value` as JSON with every object's keys sorted: the same for the same content, however it was written. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v,
  );
}

const same = (a: unknown, b: unknown) => canonical(a ?? null) === canonical(b ?? null);

/** Three ways: `local` where only it changed (or both alike), `remote` where only it did; "conflict" where both did, differently. */
function three<T>(base: T | undefined, local: T | undefined, remote: T | undefined): T | undefined | "conflict" {
  if (same(local, remote)) return local;
  if (same(local, base)) return remote;
  if (same(remote, base)) return local;
  return "conflict";
}

/** The profile's values kept as parts of their own, each keyed: a site password by site, a Site questions entry by its site and question, a remembered answer by its question. */
const KEYED: Record<string, (entries: unknown) => Map<string, unknown>> = {
  sitePasswords: (entries) => new Map(entries && typeof entries === "object" && !Array.isArray(entries) ? Object.entries(entries) : []),
  siteQuestions: (entries) => new Map((Array.isArray(entries) ? entries : []).map((q: { site: string; question: string }) => [siteQuestionKey(q), q])),
  savedAnswers: (entries) => new Map((Array.isArray(entries) ? entries : []).map((a: { question: string }) => [String(a?.question), a])),
};
/** A count that only grows: the larger is kept. */
const GROWING = new Set(["siteQuestionsListed"]);

/** `entries` as the part `field` is saved: an object for site passwords, a list for the others. */
function rebuilt(field: string, entries: Map<string, unknown>): unknown {
  return field === "sitePasswords" ? Object.fromEntries(entries) : [...entries.values()];
}

/** Each keyed part merged entry by entry, in this side's order then the other's new ones; "conflict" where an entry changed differently on both. */
function mergeKeyed(field: string, base: unknown, local: unknown, remote: unknown): unknown | "conflict" {
  const read = KEYED[field]!;
  const [b, l, r] = [read(base), read(local), read(remote)];
  const merged = new Map<string, unknown>();
  for (const key of new Set([...l.keys(), ...r.keys(), ...b.keys()])) {
    const entry = three(b.get(key), l.get(key), r.get(key));
    if (entry === "conflict") {
      // One side deleted it and the other changed it: the change is kept.
      if (!l.has(key) || !r.has(key)) merged.set(key, l.get(key) ?? r.get(key));
      else return "conflict";
    } else if (entry !== undefined) merged.set(key, entry);
  }
  return rebuilt(field, merged);
}

/** A profile's details: every value but the keyed parts and the growing counts. */
function details(values: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!values) return null;
  return Object.fromEntries(Object.entries(values).filter(([field]) => !(field in KEYED) && !GROWING.has(field)));
}

/** A profile's values merged three ways (see above), or "conflict". */
export function mergeValues(base: Record<string, unknown> | null | undefined, local: Record<string, unknown> | null, remote: Record<string, unknown> | null): Record<string, unknown> | null | "conflict" {
  const whole = three(base, local, remote);
  if (whole !== "conflict") return whole ?? null;
  // Changed on both: a profile filled in on one side alone (the other never saved) has nothing to merge with.
  if (!local || !remote) return "conflict";
  const kept = three(details(base), details(local), details(remote));
  if (kept === "conflict") return "conflict";
  const merged: Record<string, unknown> = { ...kept };
  for (const field of Object.keys(KEYED)) {
    if (!(field in local) && !(field in remote)) continue;
    const part = mergeKeyed(field, base?.[field], local[field], remote[field]);
    if (part === "conflict") return "conflict";
    merged[field] = part;
  }
  for (const field of GROWING) {
    const counts = [local[field], remote[field]].filter((n): n is number => typeof n === "number");
    if (counts.length) merged[field] = Math.max(...counts);
  }
  return merged;
}

/** `ledger`'s records keyed again with the salt `salt` (sealed.ts rekeyed), where the profile's email `email` says which key is whose. */
function resalted(ledger: LedgerFile, salt: string, email: string | null): LedgerFile {
  if (ledger.salt === salt) return ledger;
  const profiles: LedgerFile["profiles"] = {};
  for (const [key, sites] of Object.entries(ledger.profiles)) profiles[rekeyed(key, ledger.salt, salt, email ? [email] : [])] = sites;
  return { salt, profiles };
}

/**
 * A profile's site ledgers merged three ways, site by site: a site's record changed on one side is
 * taken, deleted on one and changed on the other is kept, and changed on both is the two records as
 * one (ledger.ts mergeRecord). Keyed with this side's salt, the profile's email `email` keying the
 * other's again where it differs. Never a conflict.
 */
export function mergeLedgers(base: Record<string, unknown> | null | undefined, local: Record<string, unknown> | null, remote: Record<string, unknown> | null, email: string | null): Record<string, unknown> | null {
  if (same(local, remote)) return local;
  if (!isLedger(remote)) return local;
  if (!isLedger(local)) return same(local, base) || !local ? remote : local;
  const salt = local.salt;
  const [b, l, r] = [isLedger(base) ? resalted(base, salt, email).profiles : {}, local.profiles, resalted(remote, salt, email).profiles];
  const profiles: LedgerFile["profiles"] = {};
  for (const key of new Set([...Object.keys(l), ...Object.keys(r), ...Object.keys(b)])) {
    const [bs, ls, rs] = [b[key] ?? {}, l[key] ?? {}, r[key] ?? {}];
    const sites: Record<string, SiteRecord> = {};
    for (const site of new Set([...Object.keys(ls), ...Object.keys(rs)])) {
      const record = three(bs[site], ls[site], rs[site]);
      if (record === "conflict") sites[site] = ls[site] && rs[site] ? mergeRecord(ls[site], rs[site]) : (ls[site] ?? rs[site])!;
      else if (record) sites[site] = record;
    }
    if (Object.keys(sites).length || key in l) profiles[key] = sites;
  }
  return { salt, profiles };
}

/** Whether two profiles hold the same: name, values and ledger. */
export function sameProfile(a: Omit<SyncedProfile, "id"> | undefined, b: Omit<SyncedProfile, "id"> | undefined): boolean {
  return same(a && { name: a.name, profile: a.profile, ledger: a.ledger }, b && { name: b.name, profile: b.profile, ledger: b.ledger });
}

/** A profile's email, from its values: what its ledger is keyed by. */
const emailOf = (values: Record<string, unknown> | null) => (typeof values?.email === "string" ? values.email : null);

/** A profile's name, values and ledger merged three ways; "conflict" where its values are. The name: this side's where both renamed it. */
export function mergeContent(base: SyncedProfile | undefined, local: SyncedProfile, remote: SyncedProfile): { name: string; profile: Record<string, unknown> | null; ledger: Record<string, unknown> | null } | "conflict" {
  const profile = mergeValues(base?.profile, local.profile, remote.profile);
  if (profile === "conflict") return "conflict";
  const name = three(base?.name, local.name, remote.name);
  return { name: name === "conflict" || name === undefined ? local.name : name, profile, ledger: mergeLedgers(base?.ledger, local.ledger, remote.ledger, emailOf(profile)) };
}

const NAME_LIMIT = 40;
const sameName = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();

/** The copy's name: `name (computer)`, shortened to fit, numbered where it is taken. */
export function copyName(name: string, computer: string, taken: readonly string[]): string {
  const by = computer.replace(/\s+/g, " ").trim().slice(0, 24).trim() || "another computer";
  const room = NAME_LIMIT - by.length - 3;
  const base = `${name.replace(/\s+/g, " ").trim().slice(0, Math.max(1, room)).trim()} (${by})`;
  if (!taken.some((t) => sameName(t, base))) return base;
  for (let n = 2; ; n++) {
    const numbered = `${base.slice(0, NAME_LIMIT - String(n).length - 1).trim()} ${n}`;
    if (!taken.some((t) => sameName(t, numbered))) return numbered;
  }
}

/** The conflicts merged three ways as a set (one chosen on either side goes), keeping only those whose two profiles are both still there. */
function mergeConflicts(base: readonly Conflict[], local: readonly Conflict[], remote: readonly Conflict[], ids: ReadonlySet<string>): Conflict[] {
  const key = (c: Conflict) => `${c.kept}\n${c.copy}`;
  const [b, l, r] = [new Set(base.map(key)), new Set(local.map(key)), new Set(remote.map(key))];
  const all = new Map([...remote, ...local].map((c) => [key(c), c]));
  return [...all.values()].filter((c) => {
    const k = key(c);
    const kept = (l.has(k) && r.has(k)) || (l.has(k) && !b.has(k)) || (r.has(k) && !b.has(k));
    return kept && ids.has(c.kept) && ids.has(c.copy);
  });
}

/**
 * A conflict's copy's sync id: made from the profile's and what the other computer's holds, so a
 * sync tried again after it made the copy (its upload failed) finds it there, and makes no other.
 */
export function copyId(id: string, there: SyncedProfile): string {
  return createHash("sha256").update(`${id}\n${canonical({ name: there.name, profile: there.profile, ledger: there.ledger })}`).digest("hex").slice(0, 12);
}

/**
 * What a sync does to this computer's profiles `local`, given the backup's `remote` (uploaded from
 * the computer named `by`) and both as they were at the last sync, `base` (null: never synced). The
 * profiles this computer has after it, uploaded, are the backup's next version. `at` is now.
 */
export function planSync(base: Snapshot | null, local: Snapshot, remote: Snapshot, by: string, at: string): SyncPlan {
  const steps: SyncStep[] = [];
  const notices: string[] = [];
  const conflicts: Conflict[] = [];
  const of = (snapshot: Snapshot | null) => new Map((snapshot?.profiles ?? []).map((p) => [p.id, p]));
  const [b, l, r] = [of(base), of(local), of(remote)];
  const names = [...local.profiles.map((p) => p.name), ...remote.profiles.map((p) => p.name)];
  const ids = new Set([...l.keys()]);
  for (const id of new Set([...l.keys(), ...r.keys()])) {
    const [was, here, there] = [b.get(id), l.get(id), r.get(id)];
    if (here && there) {
      if (sameProfile(here, there)) continue;
      const merged = mergeContent(was, here, there);
      if (merged === "conflict") {
        const made = copyId(id, there);
        conflicts.push({ kept: id, copy: made, by, at });
        ids.add(made);
        // Made already, by a sync whose upload failed: it is there.
        if (l.has(made)) continue;
        const copy = { ...there, id: made, name: copyName(there.name, by, names) };
        names.push(copy.name);
        steps.push({ kind: "copy", of: id, profile: copy });
        notices.push(msg("“{profile}” was changed on this computer and on {computer} before they synced. Both are kept: “{profile}” has this computer's changes and “{copy}” the other's. Keep the one you want.", { profile: here.name, computer: by, copy: copy.name }));
        continue;
      }
      if (merged.name !== there.name && was && merged.name !== was.name && there.name !== was.name) notices.push(msg("“{profile}” was renamed here and on {computer} (“{other}”) before they synced: this computer's name is kept.", { profile: here.name, computer: by, other: there.name }));
      if (!sameProfile(here, merged)) steps.push({ kind: "update", id });
    } else if (there) {
      // Not here: new on the other computer, or deleted here.
      if (was && sameProfile(was, there)) continue;
      steps.push({ kind: "add", profile: there });
      ids.add(id);
      notices.push(was ? msg("“{profile}” was deleted on this computer, but changed on {computer} since, so it was kept.", { profile: there.name, computer: by }) : msg("“{profile}” was added from your backup, made on {computer}.", { profile: there.name, computer: by }));
    } else if (here && was) {
      // Deleted on the other computer.
      if (sameProfile(was, here)) {
        steps.push({ kind: "remove", id });
        ids.delete(id);
        notices.push(msg("“{profile}” was deleted on {computer}, so it was deleted here too.", { profile: here.name, computer: by }));
      } else notices.push(msg("“{profile}” was deleted on {computer}, but changed on this computer since, so it was kept.", { profile: here.name, computer: by }));
    }
  }
  return { steps, conflicts: [...mergeConflicts(base?.conflicts ?? [], local.conflicts, remote.conflicts, ids), ...conflicts], notices };
}
