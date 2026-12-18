import type { NoticeView } from "../shared/types";

/**
 * The owner's notice (docs/deployment.md, "The notice"): a line of plain text, and optionally a
 * link, that the app shows across the top of its window, the sign-in screen's too. It is a file on
 * the environment's downloads, `<downloadsUrl>/notice.json`, which `npm run notice` publishes and
 * clears, so changing or removing it needs no release (src/shared/contact.ts has the Telegram one):
 *
 *   {"text": "Questions or problems? Message me on Telegram: @keionlv", "url": "https://t.me/keionlv"}
 *
 * It is asked for with no credentials of any kind, as the update feed is. A file that is missing,
 * empty or not as above means no notice; a link that isn't https:// is left out, as the app opens
 * nothing else.
 */

/** Where the notice is, under the downloads URL. */
export const NOTICE_FILE = "notice.json";

/** The longest text shown: a line across the window, not a page. */
export const NOTICE_MAX_TEXT = 300;

/** A file larger than this is not a notice. */
const MAX_BYTES = 16 * 1024;

/** The first check soon after the start; the next this often (the file is cached a minute). */
const FIRST_CHECK_MS = 3000;
const EVERY_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 15_000;

/** The notice in `body` (the file's text), or null where there is none. */
export function parseNotice(body: string): NoticeView {
  if (body.length > MAX_BYTES) return null;
  let file: unknown;
  try {
    file = JSON.parse(body);
  } catch {
    return null;
  }
  if (!file || typeof file !== "object" || Array.isArray(file)) return null;
  const { text, url } = file as { text?: unknown; url?: unknown };
  if (typeof text !== "string") return null;
  // One line of plain text: control characters and runs of spaces become a space, and
  // direction overrides, which could make it read other than it is, go.
  const line = text.replace(/[\u202a-\u202e\u2066-\u2069]/g, "").replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, " ").trim();
  if (!line || line.length > NOTICE_MAX_TEXT) return null;
  return { text: line, url: httpsUrl(url) };
}

/** `value` as an https:// URL, or null. */
function httpsUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

/** Whether two notices are the same: what a dismissal is kept for. */
export function sameNotice(a: NoticeView, b: NoticeView): boolean {
  return a?.text === b?.text && a?.url === b?.url;
}

export interface NoticesOptions {
  /** The build's environment's downloads (config/backend.json). */
  downloadsUrl: string;
  /** The notice changed: the sidebar is sent it. */
  changed: (view: NoticeView) => void;
  log: (line: string) => void;
  fetch?: typeof fetch;
  firstCheckMs?: number;
  everyMs?: number;
}

/** The notice: fetched now and then, and kept as last read. A check that fails keeps the one before. */
export class Notices {
  private view: NoticeView = null;
  private timers: NodeJS.Timeout[] = [];
  readonly url: string;

  constructor(private readonly options: NoticesOptions) {
    this.url = `${options.downloadsUrl.replace(/\/+$/, "")}/${NOTICE_FILE}`;
  }

  start(): void {
    const first = setTimeout(() => void this.check(), this.options.firstCheckMs ?? FIRST_CHECK_MS);
    const every = setInterval(() => void this.check(), this.options.everyMs ?? EVERY_MS);
    for (const timer of [first, every]) timer.unref();
    this.timers.push(first, every);
  }

  stop(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers = [];
  }

  current(): NoticeView {
    return this.view;
  }

  /** Reads the file; never throws. Missing (S3 answers 403 or 404) is no notice; offline keeps the last. */
  async check(): Promise<void> {
    let next: NoticeView;
    try {
      const response = await (this.options.fetch ?? fetch)(this.url, { credentials: "omit", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (response.status === 403 || response.status === 404) next = null;
      else if (!response.ok) throw new Error(`answers ${response.status}`);
      else next = parseNotice(await response.text());
    } catch (err) {
      this.options.log(`The notice couldn't be read from ${this.url}: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    if (sameNotice(next, this.view)) return;
    this.view = next;
    this.options.log(next ? `Notice: ${next.text}${next.url ? ` (${next.url})` : ""}` : "No notice");
    this.options.changed(next);
  }
}
