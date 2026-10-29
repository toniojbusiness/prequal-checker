import { t, mark } from "./i18n";

/**
 * The passphrase a move file is locked with (docs/moving-computers.md): checked in the export form
 * as it is typed, and again by the main process before it locks anything. Only its length is a
 * rule; how hard it is to guess is a hint, as the user is the one who has to type it again.
 */
export const PASSPHRASE_MIN = 12;

/** What is wrong with `passphrase` and its second typing `again`, in words, or null when nothing is. */
export function passphraseProblem(passphrase: string, again: string): string | null {
  if (!passphrase) return t("Choose a passphrase.");
  if ([...passphrase].length < PASSPHRASE_MIN) return t("The passphrase needs at least {count} characters.", { count: PASSPHRASE_MIN });
  if (passphrase !== again) return t("The two passphrases don't match. Type the same one twice.");
  return null;
}

/** How hard a passphrase is to guess, as the hint under it says: its level, and what to do about it. */
export interface PassphraseStrength {
  level: "weak" | "fair" | "strong";
  text: string;
}

/** In English, shown with tr(). */
export const STRENGTH_LABELS: Record<PassphraseStrength["level"], string> = { weak: mark("Weak"), fair: mark("Fair"), strong: mark("Strong") };

/** Bits a passphrase of this many characters of these kinds could carry at most. */
function bits(passphrase: string): number {
  const chars = [...passphrase];
  const pool = (/[a-z]/.test(passphrase) ? 26 : 0) + (/[A-Z]/.test(passphrase) ? 26 : 0) + (/[0-9]/.test(passphrase) ? 10 : 0) + (/[^a-zA-Z0-9]/.test(passphrase) ? 33 : 0);
  // A character typed again and again adds little: each counts once for every two times it repeats.
  const distinct = new Set(chars.map((c) => c.toLowerCase())).size;
  const effective = Math.min(chars.length, distinct * 2);
  return effective * Math.log2(Math.max(pool, 2));
}

/** Passwords everyone tries first: one in a passphrase makes it weak, however long. */
const COMMON = /password|passphrase|qwerty|asdf|letmein|iloveyou|welcome|oneprofile|123456|abcdef/;

/** The hint for `passphrase`, locking `what` (the move file, the backup): four or more unrelated words, or a long mix of kinds of character, is strong. */
export function passphraseStrength(passphrase: string, what: "file" | "backup" = "file"): PassphraseStrength {
  const words = passphrase.trim().split(/[\s\-_.,]+/).filter((w) => w.length >= 3);
  const flat = passphrase.toLowerCase().replace(/[^a-z0-9]/g, "");
  const weak = { level: "weak", text: t("Easy to guess. Add more words, or use four or more that don't go together.") } as const;
  if ([...passphrase].length < PASSPHRASE_MIN || COMMON.test(flat)) return weak;
  const strength = Math.max(bits(passphrase), new Set(words.map((w) => w.toLowerCase())).size * 16);
  if (strength >= 90) return { level: "strong", text: what === "backup" ? t("Hard to guess. Write it down: without it your backup can't be opened.") : t("Hard to guess. Write it down: without it the file can't be opened.") };
  if (strength >= 60) return { level: "fair", text: t("A few more words would make it much harder to guess.") };
  return weak;
}
