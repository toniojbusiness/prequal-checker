import { createHmac, randomBytes } from "node:crypto";
import type { AccountItem, AccountRecord, Accounts, ProfileClaimItem } from "./accounts.ts";
import { leftOf, recentOf } from "./devices.ts";
import { json, type Response } from "./http.ts";

/**
 * The plan's people (docs/aws-architecture.md, "Licensing and sharing", measure 7). The app derives
 * a fingerprint of a profile's identity on the computer (scrypt of its normalized name, date of
 * birth and SSN, with the account's random salt), and sends only that: the backend never sees who
 * the person is. It keeps only its own HMAC of the fingerprint, with the fingerprint secret, so the
 * table can't be tested against an identity even with the salt, and the same person on another
 * account (another salt) is an unrelated key. A profile without its date of birth or SSN is claimed
 * by a partial fingerprint (its name and address with what it has), kept marked partial, and moved
 * to its fuller key once it has more (POST /profiles/claim `replaces`).
 *
 * Each claim is the person of the profile that claimed it last (its `profile`: the app's code of
 * the profile, as POST /runs has it), and keeps an id of its own (`person`) through every move, so
 * a run, its charge and a trial's sign-ups are counted by the person, whatever the profile is
 * edited into: a profile edited into another person is a new person, claimed within the plan's
 * people, or by an explicit swap of one claimed before (within the plan's swapsPer30Days in 30 days,
 * counted apart from its device removals).
 * A claim is moved without counting a new person only where the same profile becomes the same
 * person with more (a partial claim completed, with strictly more of its date of birth and SSN),
 * or the same person corrected: one of its name, date of birth and SSN changed while the other two
 * stay the same (its `anchor`, the date of birth and SSN, or one of its `anchors`, the name with
 * each of them), within the plan's swapsPer30Days such corrections in 30 days.
 *
 * The app claims a profile's person as its details are saved, not only as it runs
 * (docs/profile-limits.md): such a claim is a `draft` until its person runs, and a draft the
 * profile's removal gives back (POST /profiles/release), as a person saved but never run.
 */

/** A fingerprint as the app derives them: 32 bytes of scrypt, base64url. */
export const FINGERPRINT = /^[A-Za-z0-9_-]{43}$/;

/** What a partial fingerprint may hold besides the name and address: the parts of a whole identity it has. */
export const PARTS = ["dateOfBirth", "ssn"] as const;
export type Part = (typeof PARTS)[number];

/** The PROFILE# key of the person whose fingerprint is `fingerprint`, with the backend's `secret`. */
export function profileKeyOf(fingerprint: string, secret: string): string {
  return createHmac("sha256", secret).update(`profile:${fingerprint}`).digest("base64url");
}

/** What a claim's `anchor` (or one of its `anchors`) keeps of the app's fingerprint of two parts of the identity: the backend's HMAC of it, as a profile's key is. */
export function anchorKeyOf(fingerprint: string, secret: string): string {
  return createHmac("sha256", secret).update(`profile-anchor:${fingerprint}`).digest("base64url");
}

/** A new account's salt for its fingerprints: 16 random bytes, base64url. */
export function newProfileSalt(): string {
  return randomBytes(16).toString("base64url");
}

/** A new person's id: 16 random bytes, base64url, kept by every move of its claim. */
export function newPersonId(): string {
  return randomBytes(16).toString("base64url");
}

/** The claim's person: its id, or for a claim from before people had one, its key (moved with it from then on). */
export function personOf(claim: Pick<ProfileClaimItem, "key" | "person">): string {
  return claim.person ?? claim.key;
}

/** What of the date of birth and SSN a claim holds: both for a whole identity's, its `parts` for a partial one's (none for one from before they were kept). */
export function partsOf(claim: Pick<ProfileClaimItem, "partial" | "parts">): Set<Part> {
  if (!claim.partial) return new Set(PARTS);
  return new Set((Array.isArray(claim.parts) ? claim.parts : []).filter((part): part is Part => (PARTS as readonly string[]).includes(part)));
}

/** Whether `fewer` holds strictly less than `more`: every part of it, and one more. */
function strictlyLess(fewer: Set<Part>, more: Set<Part>): boolean {
  return fewer.size < more.size && [...fewer].every((part) => more.has(part));
}

/** The claim the account has of the person whose key is `key`, or null: one it never claimed (or gave up in a swap). */
export function claimOf(record: Pick<AccountRecord, "profiles">, key: string): ProfileClaimItem | null {
  return record.profiles.find((claim) => claim.key === key) ?? null;
}

/**
 * The person of `claim` runs (POST /runs, POST /trial/signups): a draft is one no more, so the
 * profile's removal no longer gives it back. A draft gone or run meanwhile is left as it is.
 */
export async function running(accounts: Pick<Accounts, "ranProfile">, userId: string, claim: ProfileClaimItem): Promise<void> {
  if (claim.draft) await accounts.ranProfile(userId, claim.key);
}

/** 409 profile_not_claimed: a run, or a trial's sign-up, for a person the account hasn't claimed (POST /profiles/claim first). */
export function notClaimed(): Response {
  return json(409, { error: "profile_not_claimed", message: "This profile's person isn't one of the account's people: claim it (POST /profiles/claim) first" });
}

/** What a claim asks, keyed: the person's key, the profile's code, what it holds, and the keys it may replace. */
export interface ClaimAsked {
  key: string;
  profile: string;
  partial: boolean;
  parts: Set<Part>;
  /** The keys of the same profile's partial fingerprints with less of it (`replaces`). */
  replaces: Set<string>;
  /** The key of the anchor (its date of birth and SSN), for a whole identity's claim that sent one. */
  anchor: string | null;
  /** The keys of its other anchors (the name with the date of birth, and with the SSN), for a whole identity's claim that sent them. */
  anchors: Set<string>;
  /** Whether a save of the profile's details asks it (a draft), rather than a run. */
  draft: boolean;
}

/**
 * What a claim is, of the account's claims: the person claimed already (`same`); a partial claim of
 * the same profile completed by it (`completed`: one named in `replaces` with strictly fewer of the
 * date of birth and SSN); the same profile's person corrected (`corrected`: a whole claim with the
 * same anchor, its name corrected, or one of the same anchors, its date of birth or SSN corrected,
 * while the account has corrections left); or a new person.
 */
export type ClaimKind = { kind: "same"; claim: ProfileClaimItem } | { kind: "completed"; from: ProfileClaimItem } | { kind: "corrected"; from: ProfileClaimItem } | { kind: "new" };

export function claimKind(record: Pick<AccountRecord, "profiles">, asked: ClaimAsked, correctionsLeft: number | null): ClaimKind {
  const claimed = claimOf(record, asked.key);
  if (claimed) return { kind: "same", claim: claimed };
  const own = record.profiles.filter((claim) => claim.profile === asked.profile).sort(byAge);
  const completed = own.find((claim) => claim.partial && asked.replaces.has(claim.key) && strictlyLess(partsOf(claim), asked.parts));
  if (completed) return { kind: "completed", from: completed };
  if (!asked.partial && (asked.anchor || asked.anchors.size) && correctionsLeft !== 0) {
    const corrected = own.find((claim) => !claim.partial && ((!!asked.anchor && claim.anchor === asked.anchor) || (claim.anchors ?? []).some((anchor) => asked.anchors.has(anchor))));
    if (corrected) return { kind: "corrected", from: corrected };
  }
  return { kind: "new" };
}

/**
 * The claim a swap for the profile `profile` gives up: the oldest the profile itself claimed (the
 * person it was before it was edited); else the oldest no profile of `keep` claimed last (a profile
 * deleted, or another computer's, or a claim from before profiles were kept), as the app keeps the
 * people its other profiles are. Null where every claim is one of theirs.
 */
export function releasedBySwap(record: Pick<AccountRecord, "profiles">, profile: string, keep: ReadonlySet<string>): ProfileClaimItem | null {
  const claims = [...record.profiles].sort(byAge);
  return claims.find((claim) => claim.profile === profile) ?? claims.find((claim) => !claim.profile || !keep.has(claim.profile)) ?? null;
}

const byAge = (a: ProfileClaimItem, b: ProfileClaimItem) => Date.parse(a.claimedAt) - Date.parse(b.claimedAt);

/** The drafts the profile `profile` claimed last (saved, never run): what its removal gives back. */
export function draftsOf(record: Pick<AccountRecord, "profiles">, profile: string): ProfileClaimItem[] {
  return record.profiles.filter((claim) => claim.draft === true && claim.profile === profile);
}

/** The account's person swaps of the last 30 days, oldest first. */
export function recentPersonSwaps(account: Pick<AccountItem, "recentPersonSwaps"> | null, now: Date): string[] {
  return recentOf(account?.recentPersonSwaps, now);
}

/** The person swaps left now, of the plan's `allowed` in 30 days, and when the next frees up with none left; null and null with no limit. */
export function personSwapsLeft(account: Pick<AccountItem, "recentPersonSwaps"> | null, allowed: number | null, now: Date): { left: number | null; nextSwapAt: string | null } {
  return leftOf(account?.recentPersonSwaps, allowed, now);
}

/** The account's corrections of the last 30 days, oldest first. */
export function recentCorrections(account: Pick<AccountItem, "recentCorrections"> | null, now: Date): string[] {
  return recentOf(account?.recentCorrections, now);
}

/** The corrections left now, of the plan's `allowed` in 30 days; null with no limit. */
export function correctionsLeft(account: Pick<AccountItem, "recentCorrections"> | null, allowed: number | null, now: Date): number | null {
  return leftOf(account?.recentCorrections, allowed, now).left;
}
