/**
 * The app's one translation layer: every word a customer reads, the desktop app's, its main
 * process's and the phone app's, written in English in the code and looked up here in the
 * language chosen (Settings › Language, or the sign-in screen's), the computer's by default.
 *
 * English is the source: a string is its own key, so the code reads as the app does, and a
 * language without an entry shows the English. The catalogs (src/shared/locales/) give each
 * English string in every other language; a test (test/i18n.test.ts) finds every string the code
 * passes here and fails on one a language lacks, on a placeholder a translation drops or adds, and
 * on an entry nothing uses.
 *
 * - `t("Save changes")`, `t("Ends in {last4}", { last4 })`: a string, its `{name}`s filled in.
 * - `tn(count, "{n} site", "{n} sites")`: a count's string, in each language's plural forms.
 * - `tf("From {file}, exported {date}", { file: strong, date })`: a string with nodes in it, to append.
 * - `mark("Not run")`: an English string to translate later with `tr(value)`, for a table of them.
 * - `msg(...)`, `msgn(...)`: the main process's messages, kept in English (they are logged, saved,
 *   matched and reported in English) and translated where they are shown with `localize(message)`,
 *   which finds the message's template and fills the translation with what it captured.
 *
 * In a template, `{name}` is a value kept as it is (a site's name, a button's own text), and
 * `{@name}` a message of its own, translated in turn. Site recipes and site names stay as they are.
 */

export const LANGUAGES = [
  { code: "en", name: "English" },
  { code: "es", name: "Español" },
  { code: "zh", name: "简体中文" },
  { code: "vi", name: "Tiếng Việt" },
  { code: "tl", name: "Tagalog" },
  { code: "ko", name: "한국어" },
  { code: "fr", name: "Français" },
  { code: "pt", name: "Português (Brasil)" },
  { code: "ru", name: "Русский" },
] as const;

export type AppLanguage = (typeof LANGUAGES)[number]["code"];
/** The languages a catalog gives: every one but English, the source. */
export type Translated = Exclude<AppLanguage, "en">;
export const TRANSLATED: readonly Translated[] = LANGUAGES.map((l) => l.code).filter((c): c is Translated => c !== "en");

/** Each language's locale, for numbers, dates and money: the US's for English and Spanish, the language's own country otherwise. */
export const LOCALES: Record<AppLanguage, string> = {
  en: "en-US",
  es: "es-US",
  zh: "zh-CN",
  vi: "vi-VN",
  tl: "fil-PH",
  ko: "ko-KR",
  fr: "fr-FR",
  pt: "pt-BR",
  ru: "ru-RU",
};

/** A count's forms in a language, by its plural category (Intl.PluralRules): `other` always. */
export type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };
/** An English string in every other language: a plural string's forms where its key is one. */
export type Entry = Readonly<Record<Translated, string | PluralForms>>;
export type Catalog = Readonly<Record<string, Entry>>;

/** What fills a `{name}`: a number is written in the language's way. */
export type Params = Readonly<Record<string, string | number>>;

export function isLanguage(value: unknown): value is AppLanguage {
  return LANGUAGES.some((l) => l.code === value);
}

/**
 * The app's language for the computer's preferred languages (BCP 47 tags, most preferred first):
 * the first the app has, else English. Chinese is Simplified Chinese's alone (a Traditional
 * Chinese computer goes on to its next language), and Filipino is Tagalog.
 */
export function languageFor(preferred: readonly string[]): AppLanguage {
  for (const tag of preferred) {
    const [base = "", ...rest] = tag.toLowerCase().replace(/_/g, "-").split("-");
    if (base === "zh") {
      if (rest.some((part) => part === "hant" || part === "tw" || part === "hk" || part === "mo")) continue;
      return "zh";
    }
    if (base === "fil") return "tl";
    if (isLanguage(base)) return base;
  }
  return "en";
}

let current: AppLanguage = "en";
const entries = new Map<string, Entry>();
/** localize's answers, by language and message: a list renders the same reasons again and again. */
const localized = new Map<string, string>();
let templates: Template[] | null = null;
let plurals: Intl.PluralRules | null = null;
let numbers: Intl.NumberFormat | null = null;

/** Adds a catalog's entries: each part of the app adds the catalogs it shows. */
export function addCatalog(catalog: Catalog): void {
  for (const [english, entry] of Object.entries(catalog)) entries.set(english, entry);
  templates = null;
  localized.clear();
}

export function setLanguage(language: AppLanguage): void {
  current = language;
  plurals = null;
  numbers = null;
  localized.clear();
}

export function language(): AppLanguage {
  return current;
}

/** The language's locale, for Intl. */
export function locale(): string {
  return LOCALES[current];
}

function pluralRules(): Intl.PluralRules {
  return (plurals ??= new Intl.PluralRules(locale()));
}

export function formatNumber(n: number, options?: Intl.NumberFormatOptions): string {
  if (options) return n.toLocaleString(locale(), options);
  return (numbers ??= new Intl.NumberFormat(locale())).format(n);
}

/** Dollars from cents: "$1,234.50", whole dollars without cents where `whole` (US dollars always, in the language's way). */
export function formatMoney(cents: number, whole = false): string {
  const digits = whole ? 0 : 2;
  return (cents / 100).toLocaleString(locale(), { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function formatDate(date: Date, options: Intl.DateTimeFormatOptions): string {
  return date.toLocaleDateString(locale(), options);
}

export function formatDateTime(date: Date, options: Intl.DateTimeFormatOptions): string {
  return date.toLocaleString(locale(), options);
}

/** A time of day: "3:05 PM", "15:05", its parts never split over two lines. */
export function formatTime(date: Date, options: Intl.DateTimeFormatOptions = {}): string {
  return date.toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit", ...options }).replace(/[ \u202f]/g, "\u00a0");
}

/** Items as a list in the language's way: "a, b and c" (the app's English has no comma before "and"). */
export function formatList(items: readonly string[], type: "conjunction" | "disjunction" = "conjunction"): string {
  if (current === "en") return items.length > 1 ? `${items.slice(0, -1).join(", ")} ${type === "conjunction" ? "and" : "or"} ${items.at(-1)}` : items[0] ?? "";
  return new Intl.ListFormat(locale(), { style: "long", type }).format(items);
}

const PLACEHOLDER = /\{@?([A-Za-z][A-Za-z0-9]*)\}/g;

function fill(text: string, params: Params | undefined): string {
  if (!params) return text;
  return text.replace(PLACEHOLDER, (whole, name: string) => {
    const value = params[name];
    return value === undefined ? whole : typeof value === "number" ? formatNumber(value) : value;
  });
}

/** `text` in the language, its `{name}`s filled from `params`. */
export function t(text: string, params?: Params): string {
  const translated = current === "en" ? undefined : entries.get(text)?.[current];
  return fill(typeof translated === "string" ? translated : text, params);
}

/** A value `mark` marked, in the language: a table's English, looked up as `t` does. */
export function tr(text: string, params?: Params): string {
  return t(text, params);
}

/** Marks an English string for translation where it is shown (`tr`): it is returned as it is. */
export function mark<T extends string>(text: T): T {
  return text;
}

/** The key a plural string is kept under: its two English forms. */
export function pluralKey(one: string, other: string): string {
  return `${one}|${other}`;
}

function pluralText(count: number, one: string, other: string): string {
  const translated = current === "en" ? undefined : entries.get(pluralKey(one, other))?.[current];
  if (translated === undefined) return count === 1 ? one : other;
  if (typeof translated === "string") return translated;
  return translated[pluralRules().select(count)] ?? translated.other;
}

/** A count's string: English's `one` for 1 and `other` for the rest, and each language's own forms. `{n}` is the count. */
export function tn(count: number, one: string, other: string, params?: Params): string {
  return fill(pluralText(count, one, other), { n: count, ...params });
}

/** A string with nodes in it, as parts to append: `{name}`s filled from `params`, a node kept whole. */
export function tf<N>(text: string, params: Readonly<Record<string, string | number | N>>): Array<string | N> {
  return fragments<N>(t(text), params);
}

/** tf for a count: tn's forms, with nodes. */
export function tfn<N>(count: number, one: string, other: string, params: Readonly<Record<string, string | number | N>>): Array<string | N> {
  return fragments<N>(pluralText(count, one, other), { n: count, ...params });
}

function fragments<N>(text: string, params: Readonly<Record<string, string | number | N>>): Array<string | N> {
  const parts: Array<string | N> = [];
  let at = 0;
  for (const match of text.matchAll(PLACEHOLDER)) {
    const value = params[match[1]!];
    if (value === undefined) continue;
    if (match.index > at) parts.push(text.slice(at, match.index));
    parts.push(typeof value === "number" ? formatNumber(value) : value);
    at = match.index + match[0].length;
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

/** English numbers in a message: 1,234. */
const englishNumber = (n: number) => n.toLocaleString("en-US");

function fillEnglish(text: string, params: Params | undefined): string {
  if (!params) return text;
  return text.replace(PLACEHOLDER, (whole, name: string) => {
    const value = params[name];
    return value === undefined ? whole : typeof value === "number" ? englishNumber(value) : value;
  });
}

/**
 * A message of the main process, in English: kept as it is where it is logged, saved or matched,
 * and translated by `localize` where it is shown. Its `{name}`s are filled from `params`.
 */
export function msg(text: string, params?: Params): string {
  return fillEnglish(text, params);
}

/** msg for a count: English's `one` for 1, `other` for the rest, `{n}` the count. */
export function msgn(count: number, one: string, other: string, params?: Params): string {
  return fillEnglish(count === 1 ? one : other, { n: count, ...params });
}

type Part = { literal: string } | { name: string; message: boolean };

interface Template {
  parts: Part[];
  /** The English key, and whether the entry has a count's forms. */
  key: string;
  plural: boolean;
  /** The literal the message must start and end with: most templates are ruled out by them. */
  head: string;
  tail: string;
}

function compile(english: string, key: string, plural: boolean): Template {
  const parts: Part[] = [];
  let at = 0;
  for (const match of english.matchAll(PLACEHOLDER)) {
    if (match.index > at) parts.push({ literal: english.slice(at, match.index) });
    parts.push({ name: match[1]!, message: match[0].startsWith("{@") });
    at = match.index + match[0].length;
  }
  if (at < english.length) parts.push({ literal: english.slice(at) });
  const first = parts[0];
  const last = parts.at(-1);
  return { parts, key, plural, head: first && "literal" in first ? first.literal : "", tail: last && "literal" in last && parts.length > 1 ? last.literal : "" };
}

function allTemplates(): Template[] {
  if (templates) return templates;
  const list: Template[] = [];
  for (const key of entries.keys()) {
    const bar = key.indexOf("|");
    const forms = bar === -1 ? [key] : [key.slice(0, bar), key.slice(bar + 1)];
    for (const form of forms) if (form.includes("{")) list.push(compile(form, key, bar !== -1));
  }
  // The longest literals first: the most particular template wins.
  const literalLength = (template: Template) => template.parts.reduce((sum, part) => sum + ("literal" in part ? part.literal.length : 0), 0);
  return (templates = list.sort((a, b) => literalLength(b) - literalLength(a)));
}

/** A message's translation, or null where no entry has it: an exact one, then a template's. */
function translateMessage(message: string): string | null {
  const exact = entries.get(message)?.[current as Translated];
  if (typeof exact === "string") return exact;
  for (const template of allTemplates()) {
    if (!message.startsWith(template.head) || !message.endsWith(template.tail) || message.length < template.head.length + template.tail.length) continue;
    // Each message in it translated where one can be; else the first way it matches, a message the catalogs lack kept as it is.
    const captured = match(message, template.parts, 0, 0, {}, true) ?? match(message, template.parts, 0, 0, {}, false);
    if (!captured) continue;
    const params: Record<string, string | number> = {};
    for (const [name, value] of Object.entries(captured)) params[name] = value;
    let text: string;
    if (template.plural) {
      const count = Number(String(captured.n ?? "").replace(/,/g, ""));
      const translated = entries.get(template.key)?.[current as Translated];
      if (translated === undefined || !Number.isFinite(count)) return null;
      text = typeof translated === "string" ? translated : translated[pluralRules().select(count)] ?? translated.other;
      if (captured.n !== undefined) params.n = count;
    } else {
      const translated = entries.get(template.key)?.[current as Translated];
      if (typeof translated !== "string") return null;
      text = translated;
    }
    return fill(text, params);
  }
  return null;
}

/** A message placeholder's value, translated, its spaces around kept: null where it is no message the catalogs have and `strict`, else as it is. */
function subMessage(value: string, strict: boolean): string | null {
  const trimmed = value.trim();
  if (!trimmed) return value;
  const translated = translateMessage(trimmed);
  if (translated === null) return strict ? null : value;
  const start = value.slice(0, value.indexOf(trimmed));
  return start + translated + value.slice(start.length + trimmed.length);
}

/**
 * Matches `message` against a template's parts from `index`, at `at`: the values captured, a
 * message placeholder's already translated, or null. A value is never empty; a message may be,
 * and where `strict` must be one the catalogs have.
 */
function match(message: string, parts: Part[], index: number, at: number, captured: Record<string, string>, strict: boolean): Record<string, string> | null {
  if (index === parts.length) return at === message.length ? captured : null;
  const part = parts[index]!;
  if ("literal" in part) return message.startsWith(part.literal, at) ? match(message, parts, index + 1, at + part.literal.length, captured, strict) : null;
  const next = parts[index + 1];
  const take = (end: number) => {
    const value = message.slice(at, end);
    if (!part.message && !value) return null;
    const shown = part.message ? subMessage(value, strict) : value;
    return shown === null ? null : match(message, parts, index + 1, end, { ...captured, [part.name]: shown }, strict);
  };
  if (!next) return take(message.length);
  if ("literal" in next) {
    for (let end = message.indexOf(next.literal, at); end !== -1; end = message.indexOf(next.literal, end + 1)) {
      const found = take(end);
      if (found) return found;
    }
    return null;
  }
  for (let end = at; end <= message.length; end++) {
    const found = take(end);
    if (found) return found;
  }
  return null;
}

/**
 * A message from the main process or the backend, in English (msg's), as the language says it:
 * the catalogs' entry for it, or its template's filled with what it captured; English where none has it.
 */
export function localize(message: string): string {
  if (current === "en" || !message) return message;
  const key = `${current}\u0000${message}`;
  const known = localized.get(key);
  if (known !== undefined) return known;
  const text = translateMessage(message) ?? message;
  if (localized.size > 5000) localized.clear();
  localized.set(key, text);
  return text;
}
