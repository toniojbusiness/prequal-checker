import { PASSWORD_FIELDS, PASSWORD_NAMES, PASSWORD_VARIANTS, type PasswordVariant, type Profile } from "../../shared/types";
import type { AdapterContext } from "./types";

/** One of the profile's saved account passwords. */
export interface SavedPassword {
  variant: PasswordVariant;
  password: string;
}

/** A site's password rule: a pattern, or a function where a pattern can't say it. */
export type PasswordRule = RegExp | ((password: string, profile: Profile) => boolean);

/**
 * The profile's saved passwords, in the order a sign-up tries them: on `site`, the one saved for it
 * (Profile.sitePasswords) first, then main, no special characters, long, long with a special
 * character.
 */
export function passwordsOf(profile: Profile, site?: string): SavedPassword[] {
  const own = site ? sitePasswordOf(profile, site) : "";
  return [
    ...(own ? [{ variant: "site" as const, password: own }] : []),
    ...PASSWORD_VARIANTS.map((variant) => ({ variant, password: profile[PASSWORD_FIELDS[variant]] })).filter((p) => p.password !== ""),
  ];
}

/** The password saved for this one site, or "" where none is (a profile saved before there were any has none). */
export function sitePasswordOf(profile: Profile, site: string): string {
  const password = profile.sitePasswords?.[site];
  return typeof password === "string" ? password : "";
}

/** The saved passwords the run picks from: the profile's own until a rule picked one of them. */
export function savedPasswords(ctx: AdapterContext): readonly SavedPassword[] {
  return ctx.savedPasswords ?? passwordsOf(ctx.profile);
}

export function fits(rule: PasswordRule, password: string, profile: Profile): boolean {
  return typeof rule === "function" ? rule(password, profile) : rule.test(password);
}

/**
 * The context that types `chosen` as the account password (null: none, so the password boxes go
 * to the user), keeping which saved password it is and the ones it was picked from.
 */
export function withPassword(ctx: AdapterContext, saved: readonly SavedPassword[], chosen: SavedPassword | null): AdapterContext {
  return { ...ctx, savedPasswords: saved, passwordVariant: chosen?.variant, profile: { ...ctx.profile, accountPassword: chosen?.password ?? "" } };
}

/**
 * The context a site's run fills with: on a site the profile saved a password for, that one is the
 * account password, the four others still there for a site rule or a retry to pick from.
 */
export function withSitePassword(ctx: AdapterContext, site: string): AdapterContext {
  const saved = passwordsOf(ctx.profile, site);
  if (saved[0]?.variant !== "site") return ctx;
  ctx.log(`Using ${nameOf("site")}`);
  return withPassword(ctx, saved, saved[0]);
}

/** "your main password" and "your password without special characters", for the log. */
export function nameOf(variant: PasswordVariant): string {
  return PASSWORD_NAMES[variant];
}

/**
 * The rule a site states as it turns a password down, read from what it says ("Password must be 8
 * to 32 characters with numbers, letters, or !@#$%^&*"): its length, the characters it allows,
 * and the kinds it requires. Null when what it says isn't about a password's characters, symbols
 * or length, or states no rule this can read.
 */
export function ruleFromMessage(said: string): ((password: string) => boolean) | null {
  const text = said.toLowerCase().replace(/\s+/g, " ");
  if (!/\b(characters?|symbols?|special|length|long|short|alphanumeric|letters)\b/.test(text)) return null;
  // Another box's rule, said beside the password box (edX's "Username must be between 2 and 30
  // characters"): no rule for the password.
  if (!/\bpass(word|phrase|code)\b/.test(text) && /\b(user ?name|user id|e-?mail|first name|last name|full name|display name|nickname|screen name|phone|zip|postal code)\b/.test(text)) return null;
  const checks: Array<(password: string) => boolean> = [];
  const range = /\b(?:between )?(\d{1,3}) ?(?:to|-|–|and) ?(\d{1,3}) characters\b/.exec(text);
  const min = range?.[1] ?? /\b(?:at least|minimum(?: of)?|min\.?) (\d{1,3})\b/.exec(text)?.[1] ?? /\b(\d{1,3}) ?(?:\+|or more) characters\b/.exec(text)?.[1];
  const max = range?.[2] ?? /\b(?:at most|no more than|up to|maximum(?: of)?|max\.?) (\d{1,3})\b/.exec(text)?.[1];
  if (min) checks.push((p) => p.length >= Number(min));
  if (max) checks.push((p) => p.length <= Number(max));
  // Symbols a site names after letters and numbers are all it allows: Buckle's "with numbers,
  // letters, or !@#$%^&*". Ones it asks for at least one of are a requirement instead.
  const listed = /\b(?:letters|numbers|digits)(?:,? (?:and |or )?(?:letters|numbers|digits))*,? (?:and |or )?(?:the )?(?:symbols |special characters )?\(?([!-/:-@[-`{-~]{2,})\)?/.exec(text);
  const noSymbols = /\b(?:no|not|cannot|can't|can not|must not|without|only) (?:\w+ ){0,3}(?:special characters?|symbols?)\b|\b(?:special characters?|symbols?) (?:are|is) not (?:allowed|permitted|accepted)|\b(?:only|just) (?:letters and (?:numbers|digits)|(?:numbers|digits) and letters)\b|\b(?:letters and (?:numbers|digits)|alphanumeric(?: characters)?) only\b|\binvalid characters?\b/.test(text);
  if (listed && !/\b(?:at least one|one of|include|contain|containing)\b[^.]*$/.test(text.slice(0, listed.index))) {
    const allowed = new Set(listed[1]);
    checks.push((p) => [...p].every((c) => /[a-z0-9]/i.test(c) || allowed.has(c)));
  } else if (noSymbols) {
    checks.push((p) => /^[a-z0-9]+$/i.test(p));
  } else if (/\b(?:at least one|one|a|must (?:contain|include|have)) (?:\w+ )?(?:special characters?|symbols?)\b/.test(text)) {
    checks.push((p) => /[^a-z0-9]/i.test(p));
  }
  if (/\b(?:at least one|one|an?|must (?:contain|include|have)) (?:\w+ )?(?:numbers?|digits?)\b/.test(text)) checks.push((p) => /\d/.test(p));
  if (/\b(?:at least one|one|an?|must (?:contain|include|have)) (?:\w+ )?(?:upper ?case|capital)/.test(text)) checks.push((p) => /[A-Z]/.test(p));
  if (/\b(?:at least one|one|an?|must (?:contain|include|have)) (?:\w+ )?lower ?case/.test(text)) checks.push((p) => /[a-z]/.test(p));
  return checks.length ? (p) => checks.every((check) => check(p)) : null;
}

/**
 * The saved password to try once a site without a declared rule turned the typed one down, from
 * what it said: the first, in order, that the run hasn't typed and that fits the rule it states.
 * Null when what it said states no rule, or none fits.
 */
export function nextPassword(saved: readonly SavedPassword[], tried: ReadonlySet<PasswordVariant>, said: string): SavedPassword | null {
  const rule = ruleFromMessage(said);
  if (!rule) return null;
  return saved.find((p) => !tried.has(p.variant) && rule(p.password)) ?? null;
}
