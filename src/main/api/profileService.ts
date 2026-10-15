import { scrypt } from "node:crypto";
import { ApiError, type ApiClient } from "./apiClient";
import { backendNeeded } from "./backendNeeded";
import type { Me, ProfileClaimed } from "./contract";

/**
 * The plan's limit on people (docs/aws-architecture.md, "Licensing and sharing", measure 7): a
 * profile is claimed by a fingerprint of its identity derived here, never its name, date of birth
 * or SSN, which stay on the computer. The fingerprint is scrypt of the normalized identity with the
 * account's own random salt (GET /me's `profiles.salt`), so the same person on two accounts gives
 * two unrelated fingerprints, and the backend keys it again with a secret of its own before it
 * keeps anything. The date of birth and SSN are optional: a profile without them, or one of them,
 * is claimed by its name and address with what it has (partialIdentity), and as it gets them its
 * claim is moved, not made again (claimIdentity's `replaces`). A changed app could send a made-up one: this holds back sharing an account by
 * ordinary customers, not a determined one.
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
 * What a profile is claimed by: its whole identity (normalizedIdentity), or else its partial one
 * with what it has of the date of birth and SSN (`partial`); and `replaces`, the partial identities
 * of the same profile with less of them, any of which it may have been claimed by before it had
 * more, so the backend moves that claim rather than count the person twice. Null without a name,
 * or, short of the whole identity, an address.
 */
export function claimIdentity(identity: Identity): { identity: string; partial: boolean; replaces: string[] } | null {
  const { birth, ssn } = parts(identity);
  const whole = normalizedIdentity(identity);
  const has = { dateOfBirth: !!birth, ssn: !!ssn };
  const fewer = [{ dateOfBirth: false, ssn: false }, { dateOfBirth: true, ssn: false }, { dateOfBirth: false, ssn: true }]
    .filter((w) => (!w.dateOfBirth || has.dateOfBirth) && (!w.ssn || has.ssn) && (whole !== null || w.dateOfBirth !== has.dateOfBirth || w.ssn !== has.ssn));
  const replaces = fewer.map((w) => partialIdentity(identity, w)).filter((i): i is string => i !== null);
  if (whole) return { identity: whole, partial: false, replaces };
  const own = partialIdentity(identity, has);
  return own ? { identity: own, partial: true, replaces } : null;
}

/** The fingerprint of `identity` (normalizedIdentity's) with the account's `salt`: 32 bytes of scrypt, base64url. */
export function profileFingerprint(identity: string, salt: string): Promise<string> {
  return new Promise((resolve, reject) => scrypt(identity, `oneprofile-profile-salt|${salt}`, 32, SCRYPT, (err, key) => (err ? reject(err) : resolve(key.toString("base64url")))));
}

/** Whether a profile is on the plan: claimed now or before, or refused as the plan's people are all others; with the plan's count (null: no limit, the owner's). */
export interface ClaimResult {
  included: boolean;
  used: number;
  max: number | null;
}

export class ProfileService {
  constructor(
    private readonly api: ApiClient | null,
    private readonly signedIn: () => boolean = () => true,
  ) {}

  /**
   * Claims the profile whose fingerprint (base64url) is `fingerprint`, a partial one with `partial`,
   * moving a partial claim by one of `replaces` to it: 409 profile_limit_reached past the plan's.
   */
  async claim(fingerprint: string, partial = false, replaces: readonly string[] = []): Promise<ProfileClaimed> {
    return backendNeeded(this.api).post("/profiles/claim", { fingerprint, ...(partial ? { partial: true } : {}), ...(replaces.length ? { replaces } : {}) });
  }

  /**
   * How many profiles the account's plan allows (GET /me), for an import (moveFile.ts): null for
   * any number, undefined where it can't be asked (no backend, signed out). A request that fails
   * rejects, saying so.
   */
  async limit(): Promise<number | null | undefined> {
    if (!this.api || !this.signedIn()) return undefined;
    let me: Me;
    try {
      me = await this.api.get<Me>("/me", { timeoutMs: 10_000, retries: 1 });
    } catch (err) {
      throw new Error(`OneProfile couldn't check how many profiles your plan allows (${err instanceof Error ? err.message : String(err)}). Nothing was imported; try again once you are online.`, { cause: err });
    }
    const max = me?.profiles?.max !== undefined ? me.profiles.max : me?.entitlements?.maxProfiles;
    return typeof max === "number" ? max : null;
  }

  /**
   * Claims the person `identity` is against the plan's, with the account's salt: null where it
   * can't be asked (signed out, no backend, a profile without a name, or an address short of its whole identity, an account with no salt
   * yet). A request that fails rejects.
   */
  async claimProfile(identity: Identity): Promise<ClaimResult | null> {
    const claimed = claimIdentity(identity);
    if (!this.api || !this.signedIn() || !claimed) return null;
    const salt = (await this.api.get<Me>("/me", { timeoutMs: 5000, retries: 1 }))?.profiles?.salt;
    if (typeof salt !== "string" || !salt) return null;
    const fingerprint = await profileFingerprint(claimed.identity, salt);
    const replaces = await Promise.all(claimed.replaces.map((replaced) => profileFingerprint(replaced, salt)));
    try {
      const answer = await this.claim(fingerprint, claimed.partial, replaces);
      return { included: true, used: answer.profiles.used, max: answer.profiles.max };
    } catch (err) {
      if (!(err instanceof ApiError && err.code === "profile_limit_reached")) throw err;
      const max = Number(err.details.max);
      return { included: false, used: max, max };
    }
  }
}
