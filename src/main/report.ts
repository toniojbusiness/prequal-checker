import { closeSync, existsSync, fstatSync, openSync, readdirSync, readSync } from "node:fs";
import path from "node:path";
import type { ReportApp, ReportLog, ReportPreview } from "../shared/types";

/**
 * A problem report (docs/aws-architecture.md, "Problem reports, as built"): what the app sends when
 * the user reports a problem, from any screen: its version, platform and environment, the user's
 * note, and the last part of each of its logs (userData's logs/, and on Windows the installer's
 * install.log), each scrubbed here first. The user sees exactly what is sent before sending it.
 *
 * Scrubbing takes out what a log must never carry off the computer: every value saved in a profile
 * on it (names, addresses, numbers, passwords, its Gmail connection's), and anything shaped like an
 * email address, a code or long number, a token or key, a link's query, or the user's own folder.
 * The app's logs are its own messages and stacks, never a profile value by design (main.ts'
 * logError); this is so that one that slipped in anyway, or a site's error message echoing what was
 * typed, never leaves.
 */

/** The backend's most for a report's body (backend/src/lib/reports.ts' REPORT_BYTES), and what the app keeps under it. */
export const REPORT_BYTES = 256 * 1024;
const BUDGET_BYTES = 240 * 1024;
/** The most of each log read: its last part. */
export const LOG_TAIL_BYTES = 48 * 1024;
/** The longest note a report may hold (backend's NOTE_LENGTH). */
export const NOTE_LENGTH = 2000;
/** The most logs a report carries (backend's LOG_COUNT). */
const LOG_COUNT = 8;

/** What scrub takes out besides the shapes it knows. */
export interface ScrubContext {
  /** Values never sent: every profile's on the computer, the account's email. Any shorter than 3 characters is left alone. */
  secrets: readonly string[];
  /** The user's home folder, written as "~". */
  home: string;
}

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The secrets as one pattern, longest first so a longer one is taken whole: null for none. */
function secretsPattern(secrets: readonly string[]): RegExp | null {
  const kept = [...new Set(secrets.map((value) => value.trim()).filter((value) => value.length >= 3 && !/^\d{1,3}$/.test(value)))].sort((a, b) => b.length - a.length).slice(0, 5000);
  if (!kept.length) return null;
  // Whole words only: a saved "rent" doesn't take the "rent" out of "current".
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${kept.map(escape).join("|")})(?![\\p{L}\\p{N}])`, "giu");
}

/** A URL with its query, fragment, credentials and any id-like part of its path taken out. */
function scrubUrl(url: string): string {
  const trailing = /[.,;:!?)\]}'"]+$/.exec(url)?.[0] ?? "";
  const bare = trailing ? url.slice(0, -trailing.length) : url;
  let parsed: URL;
  try {
    parsed = new URL(bare);
  } catch {
    return `[link]${trailing}`;
  }
  const segments = parsed.pathname.split("/").map((segment) => (opaque(decodeURIComponentSafe(segment)) ? "[id]" : segment));
  return `${parsed.protocol}//${parsed.host}${segments.join("/")}${parsed.search ? "?[query]" : ""}${parsed.hash ? "#[fragment]" : ""}${trailing}`;
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Whether a link's path segment looks like an id, token or code rather than a page's or file's
 * name ("OneProfile-1.2.9-mac-universal.zip" is one, "8f3a9b2c4d" isn't): an email address, or a
 * part (between dashes and dots) of 4 or more digits, of 24 or more characters, or of 8 or more
 * letters and digits mixed.
 */
function opaque(value: string): boolean {
  if (!value) return false;
  if (value.includes("@")) return true;
  return value.split(/[-_.~+=]/).some((part) => /^\d{4,}$/.test(part) || part.length >= 24 || (part.length >= 8 && /\d/.test(part) && /[A-Za-z]/.test(part)));
}

/** Names that say their value is a secret: `token=…`, `"password": "…"`, `code: …`. */
const SECRET_NAME = String.raw`[A-Za-z_-]*(?:token|secret|password|passwd|pwd|passcode|code|otp|apikey|api_key|key|auth|session|cookie|signature|credential)[A-Za-z_-]*`;

/**
 * `text` with what must never leave the computer taken out (see the module's comment), each kind
 * replaced by a word in brackets that says what was there: [profile], [email], [token], [key],
 * [number], [phone], [ssn], [card], [date], [ip], [query], [id], [redacted]; the home folder "~".
 */
export function scrub(text: string, context: ScrubContext): string {
  // A NUL is never a log's: it marks what the digits' rule keeps, below.
  let out = text.replace(/\u0000/g, "");
  // The user's own folder, which is often their name.
  if (context.home && context.home.length > 1) {
    for (const home of new Set([context.home, context.home.replace(/\\/g, "/"), context.home.replace(/\//g, "\\")])) out = out.replace(new RegExp(escape(home), "gi"), "~");
  }
  // Every saved value, before anything else could take part of one away (a date of birth, an address's number).
  const secrets = secretsPattern(context.secrets);
  if (secrets) out = out.replace(secrets, "[profile]");
  // Any other user's folder, as theirs would be.
  const user = (_: string, start: string, name: string) => (/^(shared|public|default)$/i.test(name) ? `${start}${name}` : `${start}[user]`);
  out = out.replace(/(\/Users\/|\/home\/)([^/\s"'`:]+)/g, user);
  // A Windows profile folder's name may have spaces: up to the next backslash.
  out = out.replace(/([A-Za-z]:[\\/]Users[\\/])([^\\/\n"'`:]+?)(?=[\\/]|$|["'`])/gim, user);
  // Tokens and credentials.
  out = out.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g, "[token]");
  out = out.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [token]");
  out = out.replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, "[key]");
  out = out.replace(/\b(?:sk|pk|rk|whsec)_(?:live|test)?_?[A-Za-z0-9]{8,}\b/g, "[key]");
  // Links: their host and path, without what could be someone's (a query, a fragment, an id).
  out = out.replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>`]+/gi, scrubUrl);
  // A value that says nothing of anyone stays: one taken out already, a flag, an error's own code (ENOTFOUND), an HTTP status.
  out = out.replace(new RegExp(`(${SECRET_NAME})(\\s*["']?\\s*[:=]\\s*["']?)(\\[[a-z]+\\]|[^\\s"'&,;)}\\]]+)`, "gi"), (whole, name: string, sep: string, value: string) =>
    /^(\[[a-z]+\]|Bearer|Basic|true|false|null|undefined|[A-Z][A-Z_]+|\d{1,3})$/.test(value) ? whole : `${name}${sep}[redacted]`,
  );
  out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]");
  // Long opaque strings: base64 or hex keys and tokens. A UUID (an installation's, a request's) is an id the owner reads, and stays.
  out = out.replace(/(?<![A-Za-z0-9_\-[])[A-Za-z0-9+/_-]{32,}={0,2}(?![A-Za-z0-9_-])/g, (match) => (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(match) || !/\d/.test(match) || !/[A-Za-z]/.test(match) ? match : "[key]"));
  out = out.replace(/\b[0-9a-f]{24,}\b/gi, (match) => (/\d/.test(match) && /[a-f]/i.test(match) ? "[key]" : match));
  // Numbers a person has: an SSN, a card's, a phone's, a date written as people write them, an IP address.
  out = out.replace(/\b\d{3}-\d{2}-\d{4}\b/g, "[ssn]");
  out = out.replace(/\b(?:\d[ -]?){12,18}\d\b/g, "[card]");
  out = out.replace(/(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g, "[phone]");
  out = out.replace(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, "[date]");
  out = out.replace(/\b(?!127\.0\.0\.1\b)(?:\d{1,3}\.){3}\d{1,3}\b/g, "[ip]");
  // What is left of 4 or more digits (a code, a ZIP, an amount), but a log's own: an id, a time, a
  // date, a version, a file's line and column, a port.
  const kept: string[] = [];
  // Held by a letters-only mark, which the digits' rule can't take for a number.
  const keep = (match: string) => `\u0000${(kept.push(match) - 1).toString(26).replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 26)))}\u0000`;
  out = out.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, keep);
  out = out.replace(/\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?\b/g, keep);
  out = out.replace(/\b\d+(?:\.\d+){2,3}(?:-[0-9A-Za-z.-]+)?\b/g, keep);
  out = out.replace(/:\d{1,6}(?::\d{1,6})?(?=[)\s,]|$)/gm, keep);
  out = out.replace(/\d{4,}/g, "[number]");
  return out.replace(/\u0000([a-z]+)\u0000/g, (_, mark: string) => kept[parseInt(mark.replace(/./g, (c) => (c.charCodeAt(0) - 97).toString(26)), 26)]!);
}

/** The last `bytes` of `file`, decoded (UTF-16 with its byte order mark, as Windows' installer writes, or UTF-8), from its first whole line. Null where it can't be read. */
export function readTail(file: string, bytes = LOG_TAIL_BYTES): { text: string; truncated: boolean } | null {
  let fd: number | null = null;
  try {
    fd = openSync(file, "r");
    const size = fstatSync(fd).size;
    const head = Buffer.alloc(Math.min(2, size));
    readSync(fd, head, 0, head.length, 0);
    const utf16 = head[0] === 0xff && head[1] === 0xfe;
    // UTF-16's characters are two bytes: as many characters, from an even place.
    const want = utf16 ? bytes * 2 : bytes;
    let start = Math.max(utf16 ? 2 : 0, size - want);
    if (utf16 && start % 2) start++;
    const buffer = Buffer.alloc(size - start);
    readSync(fd, buffer, 0, buffer.length, start);
    let text = utf16 ? buffer.toString("utf16le") : buffer.toString("utf8");
    const truncated = start > (utf16 ? 2 : 0);
    if (truncated) {
      const newline = text.indexOf("\n");
      text = newline === -1 ? text : text.slice(newline + 1);
    }
    return { text: text.replace(/\r\n/g, "\n"), truncated };
  } catch {
    return null;
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

/** Where the report's logs are: the app's own (userData's logs/, each *.log in it), and the Windows installer's, where it wrote one. */
export function logFiles(userData: string, platform: string, localAppData: string | undefined, productName: string): string[] {
  const dir = path.join(userData, "logs");
  let own: string[] = [];
  try {
    own = readdirSync(dir).filter((name) => /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}\.log$/.test(name)).sort((a, b) => (a === "errors.log" ? -1 : b === "errors.log" ? 1 : a.localeCompare(b))).map((name) => path.join(dir, name));
  } catch {
    // No logs yet.
  }
  const installer = platform === "win32" && localAppData ? path.join(localAppData, productName, "install.log") : null;
  return [...own, ...(installer && existsSync(installer) ? [installer] : [])].slice(0, LOG_COUNT);
}

/** The body of POST /reports (docs/api-contract.md), as it is sent. */
export interface ReportBody {
  note: string | null;
  app: ReportApp;
  logs: ReportLog[];
  installationId?: string;
}

/**
 * The report for `note`: the app, and each of `files`' last part, scrubbed, the note scrubbed too,
 * cut to fit under the backend's most (the longest log's oldest lines go first).
 */
export function buildReport(input: { note: string; app: ReportApp; files: readonly string[]; context: ScrubContext; read?: (file: string) => { text: string; truncated: boolean } | null }): ReportBody {
  const read = input.read ?? ((file: string) => readTail(file));
  const note = scrub(input.note.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, NOTE_LENGTH), input.context).slice(0, NOTE_LENGTH);
  const logs: ReportLog[] = input.files.flatMap((file) => {
    const tail = read(file);
    return tail ? [{ name: path.basename(file), text: scrub(tail.text, input.context), truncated: tail.truncated }] : [];
  });
  const body: ReportBody = { note: note || null, app: input.app, logs };
  fit(body);
  return body;
}

/** A text's size in a JSON body: its bytes, escaped. */
const sent = (text: string) => Buffer.byteLength(JSON.stringify(text));

/** `log` cut to its newest whole lines that take up to `bytes` in the body. */
function cut(log: ReportLog, bytes: number): void {
  if (sent(log.text) <= bytes) return;
  let text = log.text.slice(-Math.max(0, bytes));
  while (text && sent(text) > bytes) text = text.slice(Math.ceil(text.length / 10));
  const newline = text.indexOf("\n");
  log.text = newline === -1 ? "" : text.slice(newline + 1);
  log.truncated = true;
}

/**
 * `body` cut to fit under BUDGET_BYTES: the room left by the rest shared out among the logs, a log
 * that needs less than its share giving the rest to the others, each keeping its newest lines.
 */
function fit(body: ReportBody): void {
  if (Buffer.byteLength(JSON.stringify(body)) <= BUDGET_BYTES) return;
  let room = BUDGET_BYTES - Buffer.byteLength(JSON.stringify({ ...body, logs: body.logs.map((log) => ({ ...log, text: "", truncated: true })) }));
  const bySize = [...body.logs].sort((a, b) => sent(a.text) - sent(b.text));
  bySize.forEach((log, i) => {
    cut(log, Math.floor(room / (bySize.length - i)) - 2);
    room -= sent(log.text);
  });
}

/** The platform's name and version, as the report says it: "macOS 15.6", "Windows 10.0.26100". */
export function osName(platform: string, version: string): string {
  const name = platform === "darwin" ? "macOS" : platform === "win32" ? "Windows" : platform === "linux" ? "Linux" : platform;
  return `${name} ${version}`.trim().slice(0, 80);
}

/** The report as the dialog shows it: what is sent, and how big each log is. */
export function previewOf(id: string, body: ReportBody, account: string | null): ReportPreview {
  return {
    id,
    note: body.note,
    app: body.app,
    account,
    logs: body.logs.map((log) => ({ name: log.name, text: log.text, truncated: log.truncated, bytes: Buffer.byteLength(log.text) })),
    bytes: Buffer.byteLength(JSON.stringify(body)),
  };
}
