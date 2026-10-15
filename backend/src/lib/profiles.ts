import { createHmac, randomBytes } from "node:crypto";

/**
 * The plan's people (docs/aws-architecture.md, "Licensing and sharing", measure 7). The app derives
 * a fingerprint of a profile's identity on the computer (scrypt of its normalized name, date of
 * birth and SSN, with the account's random salt), and sends only that: the backend never sees who
 * the person is. It keeps only its own HMAC of the fingerprint, with the fingerprint secret, so the
 * table can't be tested against an identity even with the salt, and the same person on another
 * account (another salt) is an unrelated key. A profile without its date of birth or SSN is claimed
 * by a partial fingerprint (its name and address with what it has), kept marked partial, and moved
 * to its fuller key once it has more (POST /profiles/claim `replaces`).
 */

/** A fingerprint as the app derives them: 32 bytes of scrypt, base64url. */
export const FINGERPRINT = /^[A-Za-z0-9_-]{43}$/;

/** The PROFILE# key of the person whose fingerprint is `fingerprint`, with the backend's `secret`. */
export function profileKeyOf(fingerprint: string, secret: string): string {
  return createHmac("sha256", secret).update(`profile:${fingerprint}`).digest("base64url");
}

/** A new account's salt for its fingerprints: 16 random bytes, base64url. */
export function newProfileSalt(): string {
  return randomBytes(16).toString("base64url");
}
