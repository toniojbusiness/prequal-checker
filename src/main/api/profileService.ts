import { scrypt } from "node:crypto";
import { ApiError, type ApiClient } from "./apiClient";
import { backendNeeded } from "./backendNeeded";
import type { ClaimChange, Me, ProfileClaim, ProfileClaimed, ProfileRelease, ProfileReleased } from "./contract";

/**
 * The plan's limit on people (docs/aws-architecture.md, "Licensing and sharing", measure 7): a
 * profile is claimed by a fingerprint of its identity derived here, never its name, date of birth
 * or SSN, which stay on the computer. The fingerprint is scrypt of the normalized identity with the
 * account's own random salt (GET /me's `profiles.salt`), so the same person on two accounts gives
 * two unrelated fingerprints, and the backend keys it again with a secret of its own before it
 * keeps anything. The date of birth and SSN are optional: a profile without them, or one of them,
 * is claimed by its name and address with what it has (partialIdentity), and as it gets them its
 * claim is moved, not made again (claimIdentity's `replaces`). A whole identity also sends the
 * fingerprints of two of its parts at a time (anchorIdentity, nameAnchors): its date of birth and
 * SSN, its name and date of birth, its name and SSN, so one of the three corrected is still the same
 * person. Each claim names the profile it is for (its code, as runs have it), and every run
 * and trial sign-up sends the fingerprint claimed: the backend refuses one for a person it didn't
 * claim, so a profile edited into another person runs only once that person is claimed, within the
 * plan's people or by a swap. A changed app could send a made-up one: this holds back sharing an
 * account by ordinary customers, not a determined one.
 *
 * A save of a profile's details claims its person too (docs/profile-limits.md), as a draft until it
 * runs: past the plan's people the details aren't saved. A profile removed gives its drafts back
 * (POST /profiles/release): a person saved but never run.
 */

/** What a fingerprint is made of: the profile's identity. */
export interface Identity {
  firstName: string;
  lastName: string;
  /** YYYY-MM-DD, or empty: it is optional. */
  dateOfBirth: string;
  /** 9 digits, or empty: it is optional. */
  ssn: string;
  /** The street and ZIP, which stand in for whichever of the date of birth and SSN a profile hasn't (partialIdentity). */
  addressLine1: string;
  zip: string;
}

/** scrypt's cost: 32 MiB and about a tenth of a second a fingerprint, once a run, which makes trying identities against a leaked salt slow. */
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } as const;

/** A name as the fingerprint takes it: its letters alone, in lower case, without accents ("O'Brien" and "obrien" are one). */
function nameOf(name: string): string {
  return String(name ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
}

/**
 * The identity a fingerprint is derived from: first and last name (nameOf), date of birth and SSN,
 * so a middle name or a suffix added later, or a name's case or spacing changed, is still the same
 * person. Null for a profile without all of them.
 */
export function normalizedIdentity(identity: Identity): string | null {
  const first = nameOf(identity.firstName);
  const last = nameOf(identity.lastName);
  const birth = String(identity.dateOfBirth ?? "").trim();
  const ssn = String(identity.ssn ?? "").replace(/\D/g, "");
  if (!first || !last || !/^\d{4}-\d{2}-\d{2}$/.test(birth) || !/^\d{9}$/.test(ssn)) return null;
  return `oneprofile-person-v1|${first}|${last}|${birth}|${ssn}`;
}

/** A street or ZIP as a partial identity takes it: its letters and digits alone, in lower case ("1 Main St." and "1 main st" are one). */
function addressOf(value: string): string {
  return String(value ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * The identity of a profile without its date of birth or SSN, or one of them: first and last name
 * (nameOf), street and ZIP (addressOf), and those of the two `keep` names that it has, the rest
 * left empty. Null without a name or an address.
 */
export function partialIdentity(identity: Identity, keep: { dateOfBirth: boolean; ssn: boolean }): string | null {
  const first = nameOf(identity.firstName);
  const last = nameOf(identity.lastName);
  const street = addressOf(identity.addressLine1);
  const zip = addressOf(identity.zip);
  if (!first || !last || !street || !zip) return null;
  const { birth, ssn } = parts(identity);
  return `oneprofile-person-partial-v1|${first}|${last}|${street}|${zip}|${keep.dateOfBirth ? birth : ""}|${keep.ssn ? ssn : ""}`;
}

/** The date of birth and SSN as a fingerprint takes them, each empty where it isn't one. */
function parts(identity: Identity): { birth: string; ssn: string } {
  const birth = String(identity.dateOfBirth ?? "").trim();
  const ssn = String(identity.ssn ?? "").replace(/\D/g, "");
  return { birth: /^\d{4}-\d{2}-\d{2}$/.test(birth) ? birth : "", ssn: /^\d{9}$/.test(ssn) ? ssn : "" };
}

/**
 * What stays of a whole identity while its name is corrected: its date of birth and SSN. The backend
 * takes a claim of the same profile with the same anchor as the same person (POST /profiles/claim),
 * within the plan's corrections a month. Null without both.
 */
export function anchorIdentity(identity: Identity): string | null {
  const { birth, ssn } = parts(identity);
  return birth && ssn ? `oneprofile-person-anchor-v1|${birth}|${ssn}` : null;
}

/**
 * What stays of a whole identity while its SSN, or its date of birth, is corrected: its name with
 * its date of birth, and its name with its SSN (nameOf, as normalizedIdentity takes it). The backend
 * takes a claim of the same profile with one of the same as the same person, as with anchorIdentity.
 * None without the whole identity.
 */
export function nameAnchors(identity: Identity): string[] {
  if (!normalizedIdentity(identity)) return [];
  const first = nameOf(identity.firstName);
  const last = nameOf(identity.lastName);
  const { birth, ssn } = parts(identity);
  return [`oneprofile-person-name-birth-v1|${first}|${last}|${birth}`, `oneprofile-person-name-ssn-v1|${first}|${last}|${ssn}`];
}

/** What of the date of birth and SSN a partial identity holds, as POST /profiles/claim's `parts` name them. */
export type Part = "dateOfBirth" | "ssn";

/**
 * What a profile is claimed by: its whole identity (normalizedIdentity) with its anchors, or else its
 * partial one with what it has of the date of birth and SSN (`partial`, those it has its `parts`);
 * and `replaces`, the partial identities of the same profile with less of them, any of which it may
 * have been claimed by before it had more, so the backend moves that claim rather than count the
 * person twice. Null without a name, or, short of the whole identity, an address.
 */
export function claimIdentity(identity: Identity): { identity: string; partial: boolean; parts: Part[]; replaces: string[]; anchor: string | null; anchors: string[] } | null {
  const { birth, ssn } = parts(identity);
  const whole = normalizedIdentity(identity);
  const has = { dateOfBirth: !!birth, ssn: !!ssn };
  const fewer = [{ dateOfBirth: false, ssn: false }, { dateOfBirth: true, ssn: false }, { dateOfBirth: false, ssn: true }]
    .filter((w) => (!w.dateOfBirth || has.dateOfBirth) && (!w.ssn || has.ssn) && (whole !== null || w.dateOfBirth !== has.dateOfBirth || w.ssn !== has.ssn));
  const replaces = fewer.map((w) => partialIdentity(identity, w)).filter((i): i is string => i !== null);
  if (whole) return { identity: whole, partial: false, parts: [], replaces, anchor: anchorIdentity(identity), anchors: nameAnchors(identity) };
  const own = partialIdentity(identity, has);
  const held: Part[] = [...(has.dateOfBirth ? (["dateOfBirth"] as const) : []), ...(has.ssn ? (["ssn"] as const) : [])];
  return own ? { identity: own, partial: true, parts: held, replaces, anchor: null, anchors: [] } : null;
}

/** The fingerprint of `identity` (normalizedIdentity's) with the account's `salt`: 32 bytes of scrypt, base64url. */
export function profileFingerprint(identity: string, salt: string): Promise<string> {
  return new Promise((resolve, reject) => scrypt(identity, `oneprofile-profile-salt|${salt}`, 32, SCRYPT, (err, key) => (err ? reject(err) : resolve(key.toString("base64url")))));
}

/** The most fingerprints kept derived, for the profiles a computer runs: each is a tenth of a second of scrypt. */
const KEPT_FINGERPRINTS = 32;

/**
 * Whether a profile is on the plan: claimed now or before, or refused as the plan's people are all
 * others; with the plan's count (null: no limit, the owner's), how the claim went, the person
 * swaps left (null: no limit) of how many, when the next frees up with none left, whether a swap
 * could take this person on (`replaceable`), and the fingerprint claimed, which its runs send.
 */
export interface ClaimResult {
  included: boolean;
  used: number;
  max: number | null;
  change: ClaimChange | null;
  swapsLeft: number | null;
  swapsPer30Days: number | null;
  nextSwapAt: string | null;
  replaceable: boolean;
  fingerprint: string;
}

/**
 * Whom a claim is for: the profile's code (RunService.profileCode), this computer's other profiles'
 * (whose people a swap keeps), whether it asks for a swap, and whether a save asks it (`draft`),
 * rather than a run.
 */
export interface ClaimFor {
  profile: string;
  keep: readonly string[];
  swap?: boolean;
  draft?: boolean;
}

export class ProfileService {
  /** The account's salt, by its user id: the same from its first GET /me on. */
  private salt: { account: string; salt: string } | null = null;
  /** The fingerprints derived, by salt and identity, most recent last. */
  private readonly derived = new Map<string, Promise<string>>();

  constructor(
    private readonly api: ApiClient | null,
    private readonly signedIn: () => boolean = () => true,
    /** The account signed in, its user id: the salt is kept for it alone. */
    private readonly account: () => string | null = () => null,
  ) {}

  /** POST /profiles/claim, as `claim` says it: 409 profile_limit_reached past the plan's. */
  async claim(claim: ProfileClaim): Promise<ProfileClaimed> {
    return backendNeeded(this.api).post("/profiles/claim", claim);
  }

  /**
   * The profile of code `profile` was removed on this computer: POST /profiles/release gives back
   * its drafts, the people its saves claimed that never ran. Null where it can't be asked (signed
   * out, no backend); a request that fails rejects.
   */
  async release(profile: string): Promise<ProfileReleased | null> {
    if (!this.api || !this.signedIn()) return null;
    return this.api.post<ProfileReleased>("/profiles/release", { profile } satisfies ProfileRelease);
  }

  /**
   * Claims the person `identity` is against the plan's, for the profile `whose` says, with the
   * account's salt: null where it can't be asked (signed out, no backend, a profile without a
   * name, or an address short of its whole identity, an account with no salt yet). A request that
   * fails rejects, but a refusal at the plan's people (or its swaps) answers `included: false`.
   */
  async claimProfile(identity: Identity, whose: ClaimFor): Promise<ClaimResult | null> {
    const claimed = claimIdentity(identity);
    if (!this.api || !this.signedIn() || !claimed) return null;
    const salt = await this.saltOf();
    if (!salt) return null;
    const [fingerprint, replaces, anchor, anchors] = await Promise.all([
      this.derive(claimed.identity, salt),
      Promise.all(claimed.replaces.map((replaced) => this.derive(replaced, salt))),
      claimed.anchor ? this.derive(claimed.anchor, salt) : Promise.resolve(null),
      Promise.all(claimed.anchors.map((other) => this.derive(other, salt))),
    ]);
    const keep = whose.keep.filter((code) => code !== whose.profile);
    const body: ProfileClaim = {
      fingerprint,
      profile: whose.profile,
      ...(claimed.partial ? { partial: true as const, ...(claimed.parts.length ? { parts: claimed.parts } : {}) } : {}),
      ...(replaces.length ? { replaces } : {}),
      ...(anchor ? { anchor } : {}),
      ...(anchors.length ? { anchors } : {}),
      ...(whose.draft ? { draft: true as const } : {}),
      ...(whose.swap ? { swap: true as const } : {}),
      ...(keep.length ? { keep } : {}),
    };
    try {
      const answer = await this.claim(body);
      const swapsLeft = answer.profiles.swapsLeft ?? null;
      return { included: true, used: answer.profiles.used, max: answer.profiles.max, change: answer.profile.change ?? null, swapsLeft, swapsPer30Days: answer.profiles.swapsPer30Days ?? null, nextSwapAt: null, replaceable: false, fingerprint };
    } catch (err) {
      if (!(err instanceof ApiError && (err.code === "profile_limit_reached" || err.code === "profile_swap_limit_reached"))) throw err;
      const max = Number(err.details.max);
      const swaps = (value: unknown) => (typeof value === "number" ? value : null);
      return {
        included: false,
        used: max,
        max,
        change: null,
        swapsLeft: err.code === "profile_swap_limit_reached" ? 0 : swaps(err.details.swapsLeft),
        swapsPer30Days: swaps(err.details.swapsPer30Days),
        nextSwapAt: typeof err.details.nextSwapAt === "string" ? err.details.nextSwapAt : null,
        replaceable: err.code === "profile_limit_reached" && err.details.replaceable === true,
        fingerprint,
      };
    }
  }

  /** The fingerprint `identity` is claimed by (claimIdentity's), which a run or a trial's sign-up sends: null where it can't be derived (signed out, no salt, no name). */
  async fingerprint(identity: Identity): Promise<string | null> {
    const claimed = claimIdentity(identity);
    if (!this.api || !this.signedIn() || !claimed) return null;
    const salt = await this.saltOf().catch(() => null);
    return salt ? this.derive(claimed.identity, salt) : null;
  }

  /** The account's salt (GET /me's `profiles.salt`), asked once an account. */
  private async saltOf(): Promise<string | null> {
    const account = this.account();
    if (account && this.salt?.account === account) return this.salt.salt;
    const salt = (await this.api!.get<Me>("/me", { timeoutMs: 5000, retries: 1 }))?.profiles?.salt;
    if (typeof salt !== "string" || !salt) return null;
    if (account) this.salt = { account, salt };
    return salt;
  }

  /** The fingerprint of `identity` with `salt`, derived once while it is among the last KEPT_FINGERPRINTS. */
  private derive(identity: string, salt: string): Promise<string> {
    const key = `${salt}|${identity}`;
    const known = this.derived.get(key);
    if (known) {
      this.derived.delete(key);
      this.derived.set(key, known);
      return known;
    }
    const made = profileFingerprint(identity, salt);
    made.catch(() => this.derived.delete(key));
    this.derived.set(key, made);
    while (this.derived.size > KEPT_FINGERPRINTS) this.derived.delete(this.derived.keys().next().value!);
    return made;
  }
}
