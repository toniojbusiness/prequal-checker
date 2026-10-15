import { randomInt } from "node:crypto";

/**
 * A temporary password for an account an administrator makes (a tester the owner invites, or the
 * owner's own with the admin script): shown once to whoever made it, who hands it on, and changed
 * at the account's first sign-in (Cognito's NEW_PASSWORD_REQUIRED). It is never logged or written
 * anywhere but to Cognito. 20 characters from the operating system's random source, about 115 bits,
 * with each kind the user pool's policy asks for (infra/lib/auth.ts), none easily mistaken for
 * another (no 0 and O, 1, l and I), so it can be read out or typed.
 */
const LOWER = "abcdefghijkmnopqrstuvwxyz";
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const SYMBOLS = "!#%+=?@-_";
const ALL = LOWER + UPPER + DIGITS + SYMBOLS;
const LENGTH = 20;

export function temporaryPassword(): string {
  const pick = (from: string) => from[randomInt(from.length)] as string;
  const chars = [pick(LOWER), pick(UPPER), pick(DIGITS), pick(SYMBOLS)];
  while (chars.length < LENGTH) chars.push(pick(ALL));
  // Shuffled, so the kinds the policy needs aren't always first.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j] as string, chars[i] as string];
  }
  return chars.join("");
}
