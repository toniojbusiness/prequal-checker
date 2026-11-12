import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { pluralKey } from "../src/shared/i18n";

/**
 * Every string the app passes to its translation layer (src/shared/i18n.ts), found in its source as
 * the translation test reads it: t, tf, tn, tfn, msg, msgn and mark's English, which must be string
 * literals, and index.html's and keychain.html's own words (all but under translate="no").
 */

/** Where a string is used: a file and line, for a test's message. */
export interface Use {
  key: string;
  at: string;
  /** The function that took it ("t", "msg", ...), or "page" for a page's own words. */
  fn: string;
}

export interface Found {
  uses: Use[];
  /** Calls whose English isn't a string literal, which no catalog could be checked for. */
  problems: string[];
}

/** The source the app is built from, but its site recipes, which stay in English, and the translation layer itself. */
export function sourceFiles(root: string): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (entry.isDirectory()) {
        if (rel === "src/main/sites" || rel === "src/shared/locales") continue;
        walk(full);
      } else if ((entry.name.endsWith(".ts") && rel !== "src/main/sites.generated.ts" && rel !== "src/shared/i18n.ts") || entry.name.endsWith(".html")) files.push(full);
    }
  };
  walk(path.join(root, "src"));
  return files.sort();
}

// A call of its own or spread (...tf<Node>(...)), never a method of the same name (other.t(...)).
const CALL = /(?<![\w$])(?<!(?<!\.\.)\.)(t|tf|tn|tfn|msg|msgn|mark)(?:<[^<>()]*>)?\(/g;
/** How many English strings each takes, after how many other arguments. */
const SHAPES: Record<string, { skip: number; strings: number }> = {
  t: { skip: 0, strings: 1 },
  tf: { skip: 0, strings: 1 },
  msg: { skip: 0, strings: 1 },
  mark: { skip: 0, strings: 1 },
  tn: { skip: 1, strings: 2 },
  tfn: { skip: 1, strings: 2 },
  msgn: { skip: 1, strings: 2 },
};

function skipSpace(text: string, at: number): number {
  while (at < text.length) {
    if (/\s/.test(text[at]!)) at++;
    else if (text.startsWith("//", at)) at = text.indexOf("\n", at) === -1 ? text.length : text.indexOf("\n", at);
    else if (text.startsWith("/*", at)) at = text.indexOf("*/", at) + 2;
    else break;
  }
  return at;
}

/** A string literal at `at`: its value and where it ends, or null where there is none (a template with ${} is none). */
function stringAt(text: string, at: number): { value: string; end: number } | null {
  const quote = text[at];
  if (quote !== '"' && quote !== "'" && quote !== "`") return null;
  let value = "";
  for (let i = at + 1; i < text.length; i++) {
    const c = text[i]!;
    if (c === quote) return { value, end: i + 1 };
    if (quote === "`" && c === "$" && text[i + 1] === "{") return null;
    if (c === "\\") {
      const next = text[++i]!;
      if (next === "n") value += "\n";
      else if (next === "t") value += "\t";
      else if (next === "u") {
        if (text[i + 1] === "{") {
          const close = text.indexOf("}", i);
          value += String.fromCodePoint(parseInt(text.slice(i + 2, close), 16));
          i = close;
        } else {
          value += String.fromCharCode(parseInt(text.slice(i + 1, i + 5), 16));
          i += 4;
        }
      } else if (next === "\n") continue;
      else value += next;
    } else value += c;
  }
  return null;
}

/** Skips one argument, an expression, to the comma or bracket that ends it. */
function skipArgument(text: string, at: number): number {
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"' || c === "'" || c === "`") {
      if (c === "`") {
        // A template: to its closing backtick, through its ${}s.
        let nested = 0;
        for (i++; i < text.length; i++) {
          if (text[i] === "\\") i++;
          else if (text[i] === "$" && text[i + 1] === "{") nested++, i++;
          else if (text[i] === "}" && nested) nested--;
          else if (text[i] === "`" && !nested) break;
        }
        continue;
      }
      const literal = stringAt(text, i);
      i = (literal?.end ?? i + 1) - 1;
      continue;
    }
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) {
      if (!depth) return i;
      depth--;
    } else if (c === "," && !depth) return i;
  }
  return text.length;
}

function lineOf(text: string, at: number): number {
  let line = 1;
  for (let i = 0; i < at; i++) if (text[i] === "\n") line++;
  return line;
}

/** The English strings of one source file's calls. */
export function scriptKeys(text: string, file: string, found: Found): void {
  for (const call of text.matchAll(CALL)) {
    const name = call[1]!;
    const shape = SHAPES[name]!;
    let at = call.index + call[0].length;
    const where = `${file}:${lineOf(text, call.index)}`;
    for (let i = 0; i < shape.skip; i++) {
      at = skipArgument(text, skipSpace(text, at));
      at = skipSpace(text, at) + 1;
    }
    const strings: string[] = [];
    for (let i = 0; i < shape.strings; i++) {
      at = skipSpace(text, at);
      const literal = stringAt(text, at);
      if (!literal) {
        found.problems.push(`${where}: ${name}() takes its English as a string literal`);
        break;
      }
      strings.push(literal.value);
      at = skipSpace(text, literal.end);
      if (text[at] === ",") at++;
    }
    if (strings.length !== shape.strings) continue;
    const key = shape.strings === 2 ? pluralKey(strings[0]!, strings[1]!) : strings[0]!;
    found.uses.push({ key, at: where, fn: name });
  }
}

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
/** The attributes translatePage translates (src/renderer/language.ts). */
const READ_ATTRIBUTES = ["aria-label", "title", "placeholder"];

/** A page's own words, as translatePage translates them: each element's text, and its read attributes, but under translate="no". */
export function pageKeys(html: string, file: string, found: Found): void {
  const text = html.replace(/<!--[\s\S]*?-->|<![^>]*>/g, (comment) => comment.replace(/[^\n]/g, " "));
  const stack: boolean[] = [];
  const off = () => stack.includes(true);
  let at = 0;
  const words = (value: string, where: number) => {
    const trimmed = value.trim();
    if (trimmed && /\p{L}/u.test(trimmed) && !off()) found.uses.push({ key: decode(trimmed), at: `${file}:${lineOf(text, where)}`, fn: "page" });
  };
  for (const tag of text.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g)) {
    const [, closing, rawName, attributes = ""] = tag;
    const name = rawName!.toLowerCase();
    const between = text.slice(at, tag.index);
    words(between, at);
    at = tag.index + tag[0].length;
    if (closing) {
      stack.pop();
      continue;
    }
    const attribute = (attr: string) => new RegExp(`(?:^|\\s)${attr}="([^"]*)"`).exec(attributes)?.[1];
    const translateNo = attribute("translate") === "no" || name === "script" || name === "style" || name === "title" || name === "head";
    if (!VOID.has(name) && !attributes.trimEnd().endsWith("/")) stack.push(translateNo);
    if (translateNo || off()) continue;
    for (const attr of READ_ATTRIBUTES) {
      const value = attribute(attr);
      if (value && /\p{L}/u.test(value)) found.uses.push({ key: decode(value), at: `${file}:${lineOf(text, tag.index)}`, fn: "page" });
    }
  }
}

function decode(text: string): string {
  return text.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&times;/g, "×");
}

/** Every string the app's source passes to the translation layer. */
export function findKeys(root: string): Found {
  const found: Found = { uses: [], problems: [] };
  for (const file of sourceFiles(root)) {
    const text = readFileSync(file, "utf8");
    const rel = path.relative(root, file).split(path.sep).join("/");
    if (file.endsWith(".html")) pageKeys(text, rel, found);
    else scriptKeys(text, rel, found);
  }
  return found;
}

/** The catalogs a string can be in (src/shared/locales/). */
export type CatalogName = "app" | "messages" | "gmailGuide" | "releaseNotes" | "phone";

/** The Gmail setup guide's files, whose strings are its catalog's. */
const GMAIL_FILES = ["src/renderer/gmail.ts", "src/renderer/gmailGuide.ts", "src/shared/gmailClient.ts"];

/**
 * Which catalog each string belongs in, and what each catalog must hold:
 * - messages: the main process's (any string in src/main/, msg's anywhere, and mark's in src/shared/,
 *   the English it saves and sends), as both the desktop app and the phone translate them, and each
 *   hand-off's form without its clause to click Continue (`cut`: beforeContinue of it), as a parked
 *   site and the phone say it;
 * - releaseNotes: src/main/releaseNotes.ts's; gmailGuide: the Gmail guide's files' others;
 * - phone: the phone app's own (src/phone/), but those messages has;
 * - app: every other one, the sidebar's.
 */
export function catalogsFor(found: Found, cut: (key: string) => string | null): Record<CatalogName, Set<string>> {
  const sets: Record<CatalogName, Set<string>> = { app: new Set(), messages: new Set(), gmailGuide: new Set(), releaseNotes: new Set(), phone: new Set() };
  const file = (use: Use) => use.at.replace(/:\d+$/, "");
  const message = (use: Use) => (file(use).startsWith("src/main/") && file(use) !== "src/main/releaseNotes.ts") || use.fn === "msg" || use.fn === "msgn" || (use.fn === "mark" && file(use).startsWith("src/shared/"));
  for (const use of found.uses) if (message(use)) sets.messages.add(use.key);
  for (const key of [...sets.messages]) {
    const forms = key.split("|");
    const without = forms.map((form) => cut(form));
    if (without.every((w, i) => w && w !== forms[i])) sets.messages.add(without.join("|"));
  }
  for (const use of found.uses) {
    if (sets.messages.has(use.key)) continue;
    const at = file(use);
    if (at.startsWith("src/phone/")) sets.phone.add(use.key);
    else if (at === "src/main/releaseNotes.ts") sets.releaseNotes.add(use.key);
    else if (GMAIL_FILES.includes(at)) sets.gmailGuide.add(use.key);
    else sets.app.add(use.key);
  }
  // A string both the sidebar and the phone show is in each one's catalog.
  for (const key of sets.phone) if (sets.gmailGuide.has(key) || sets.releaseNotes.has(key)) sets.phone.delete(key);
  for (const key of sets.gmailGuide) sets.app.delete(key);
  return sets;
}
