import type { Profile } from "../../shared/types";

/** Profile fields that identify the person; the multiple-choice answers do not. */
export const PERSONAL_FIELDS = [
  "firstName", "middleName", "lastName", "dateOfBirth", "ssn", "email", "username", "phone", "addressLine1", "addressLine2",
  "city", "zip", "annualIncome", "monthlyHousingPayment", "occupation", "accountPassword", "accountPasswordNoSpecial", "accountPasswordLong", "accountPasswordLongSpecial",
  // Quote sites ask by it once it is typed ("How old is Max?"), and carry it in their addresses.
  "petName",
] as const satisfies ReadonlyArray<keyof Profile>;

/**
 * Page-side selector for elements whose text is a value entered or picked (a list's options, a
 * dropdown's choice, a date's parts, a slider's figure), never what a site says: messages read
 * from a page leave them out, and anything holding one.
 */
export const HOLDS_VALUE = "input, select, textarea, option, [role=combobox], [role=listbox], [role=option], [role=spinbutton], [role=slider], [contenteditable=true]";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Any email address, the profile's or not. */
const EMAIL = /[\w.+-]+(@|%40)[\w-]+(\.[\w-]+)+/g;
/** Between the parts of a number as sites write it: "(206) 555-0100", "206.555.0100", "123 45 6789". */
const SEP = "[\\s().-]*";

/**
 * The ways a site writes the date of birth back, as patterns: in any order of its numbers, with
 * any separator ("05-14-1990" under Credit One's boxes, "14.05.1990", "19900514"), with the
 * month's name ("May 14, 1990", "14 May 1990", "May 1990") and in part ("05/14", "05/1990"), then
 * the year alone, which a list of a date's parts shows on its own.
 */
function datePatterns(iso: string): RegExp[] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return [];
  const [, y, m, d] = match as unknown as [string, string, string, string];
  const month = `0?${Number(m)}`;
  const day = `0?${Number(d)}`;
  const year = `(?:${y}|${y.slice(2)})`;
  const name = MONTHS[Number(m) - 1];
  if (!name) return [];
  const named = `(?:${name}|${name.slice(0, 3)}\\.?)`;
  const ordinal = `${day}(?:st|nd|rd|th)?`;
  // Three numbers apart by spaces too; two only by a date's own separators ("05/14", not "5 14").
  const numeric = (...parts: string[]) => new RegExp(`(?<!\\d)${parts.join(parts.length === 3 ? "[-/. ]" : "[-/.]")}(?!\\d)`, "gi");
  return [
    numeric(month, day, year), numeric(day, month, year), numeric(y, month, day),
    new RegExp(`(?<!\\d)(?:${m}${d}${y}|${d}${m}${y}|${y}${m}${d})(?!\\d)`, "g"),
    new RegExp(`\\b${named},?\\s+${ordinal},?\\s+${y}\\b`, "gi"),
    new RegExp(`\\b${ordinal}\\s+(?:of\\s+)?${named},?\\s+${y}\\b`, "gi"),
    new RegExp(`\\b${named},?\\s+${y}\\b`, "gi"),
    new RegExp(`\\b${named}\\s+${ordinal}\\b`, "gi"),
    numeric(month, y), numeric(month, day),
    new RegExp(`(?<!\\d)${y}(?!\\d)`, "g"),
  ];
}

/** A run of digits as sites space it out: each digit, then any separators. */
const spacedDigits = (digits: string) => digits.split("").map(escapeRegExp).join(SEP);

/**
 * Replaces the profile's personal values in recorded text, so page shapes, logs and hand-offs
 * never hold them: each as typed, and as a site writes it back. Amounts also match with thousands
 * separators (Regions labels a checkbox "Confirm Income: $ 85,000.00" with the income just typed);
 * the date of birth in any format and in part, the year included (datePatterns); the phone and SSN
 * with any separators, the SSN's last four on their own; the street by its number and name
 * ("1 MAIN STREET" for "1 Main St"); and any email address.
 */
export function redactor(profile: Profile): (s: string) => string {
  const pattern = (value: string) => (/^\d{4,}$/.test(value) ? value.replace(/\B(?=(\d{3})+$)/g, ",?") : escapeRegExp(value));
  const exact = PERSONAL_FIELDS.map((key) => [key, String(profile[key] ?? "")] as const)
    .concat(Object.values(profile.sitePasswords ?? {}).map((value) => ["accountPassword", value] as const))
    .filter(([, value]) => value.length >= 3)
    .sort((a, b) => b[1].length - a[1].length)
    // A pet's name is often a word too ("Max"): only as a whole word, never inside "maximum".
    .map(([key, value]) => [key, new RegExp(key === "petName" ? `\\b${pattern(value)}\\b` : pattern(value), "gi")] as const);
  const phone = (profile.phone ?? "").replace(/\D/g, "");
  const ssn = (profile.ssn ?? "").replace(/\D/g, "");
  const street = /^\s*(\d+[a-z]?)\s+([a-z]{3,})\b/i.exec(profile.addressLine1 ?? "");
  const variants: Array<readonly [string, RegExp]> = [
    ...datePatterns(profile.dateOfBirth ?? "").map((re) => ["dateOfBirth", re] as const),
    ...(phone.length >= 7 ? [["phone", new RegExp(`(?<!\\d)(?:\\+?1${SEP})?\\(?${spacedDigits(phone)}(?!\\d)`, "g")] as const] : []),
    ...(ssn.length === 9 ? [["ssn", new RegExp(`(?<!\\d)${spacedDigits(ssn)}(?!\\d)`, "g")] as const, ["ssn", new RegExp(`(?<!\\d)${ssn.slice(5)}(?!\\d)`, "g")] as const] : []),
    ...(street ? [["addressLine1", new RegExp(`\\b${escapeRegExp(street[1]!)}\\s+${escapeRegExp(street[2]!)}\\b`, "gi")] as const] : []),
  ];
  return (s) => [...exact, ...variants].reduce((out, [key, re]) => out.replace(re, `<${key}>`), s).replace(EMAIL, "<email>");
}

/**
 * The date of birth's own parts, as a list of a form's values shows them one per entry (a month's
 * name or number, a day): said alone, they are the date of birth's. Not the year, which the
 * redactor takes out anywhere.
 */
function datePart(profile: Profile): (s: string) => boolean {
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(profile.dateOfBirth ?? "");
  if (!match) return () => false;
  const [, m, d] = match as unknown as [string, string, string];
  const name = MONTHS[Number(m) - 1] ?? "";
  const parts = new Set([m, String(Number(m)), d, String(Number(d)), ...(name ? [name, name.slice(0, 3)] : [])]);
  return (s) => parts.has(s.trim().toLowerCase().replace(/\.$/, ""));
}

/**
 * What a page says, as a run logs it (SITE SAYS): every text in it redacted (redactor), and an
 * entry that is only a part of the date of birth (a month list's "May", a day's "14") taken out
 * whole, as a list of an invalid form's values would give them away.
 */
export function redactValues(profile: Profile, value: unknown): unknown {
  const redact = redactor(profile);
  const part = datePart(profile);
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return part(v) ? "<dateOfBirth>" : redact(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(value);
}

/** What a page says (SITE_COMPLAINTS), as the SITE SAYS log line gives it: redacted, as JSON. */
export function siteSays(profile: Profile, complaints: unknown): string {
  return JSON.stringify(redactValues(profile, complaints));
}
