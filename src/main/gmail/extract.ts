// Reading a site's code or link out of an email, with no Electron or network: what the Gmail
// client fetches is handed here, and nothing read is kept.

/** A Gmail API message part (users.messages.get, format "full"), as far as it is read. */
export interface MessagePart {
  mimeType?: string;
  headers?: Array<{ name: string; value: string }>;
  body?: { data?: string };
  parts?: MessagePart[];
}

export interface GmailMessage {
  id: string;
  /** When Gmail received it, in milliseconds since 1970, as a string. */
  internalDate?: string;
  /** Gmail's labels for it, e.g. "INBOX" or "SPAM". */
  labelIds?: string[];
  payload?: MessagePart;
}

/** What an email holds, as text: its subject, its plain text, and its HTML. */
export interface EmailText {
  subject: string;
  text: string;
  html: string;
}

/**
 * A code in an email: 4 to 8 digits, or two groups of 3 or 4 split by a space or hyphen
 * ("123 456"), standing alone. Not part of a longer number, a word, an amount, a time, a date
 * or an address.
 */
const CANDIDATE = /(?<![\w$#£€.,:/@+-]|\d[ -]|\)\s?)(\d{4,8}|\d{3,4}[ -]\d{3,4})(?![\w%@/:]|[.,]\d|[ -]\d)/g;

/** Words that sit near a code: "Your verification code is", "Enter this passcode". */
const KEYWORD = /\b(?:codes?|verification|verify|passcode|one[- ]?time|otp|pin)\b/gi;

/** How far from those words, in characters, a code may be; one on a line of its own, further. */
const NEAR = 80;
const NEAR_ALONE = 200;

/** The value of the header `name` (any case), or "". */
export function header(message: GmailMessage, name: string): string {
  const wanted = name.toLowerCase();
  return message.payload?.headers?.find((h) => h.name.toLowerCase() === wanted)?.value ?? "";
}

/** Gmail's base64url body data as text (UTF-8). */
function decode(data: string): string {
  return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

/** The subject and the text and HTML bodies, from every part (attachments have no inline data). */
export function emailText(message: GmailMessage): EmailText {
  const text: string[] = [];
  const html: string[] = [];
  const walk = (part: MessagePart | undefined) => {
    if (!part) return;
    const data = part.body?.data;
    if (data && part.mimeType === "text/plain") text.push(decode(data));
    else if (data && part.mimeType === "text/html") html.push(decode(data));
    part.parts?.forEach(walk);
  };
  walk(message.payload);
  return { subject: header(message, "Subject"), text: text.join("\n"), html: html.join("\n") };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", zwnj: "", zwj: "" };

/** HTML entities as their characters: "&amp;" "&#39;" "&#x2F;". */
function unescapeHtml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === "#") {
      const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

/** An HTML body's visible words, a line per block: no styles, scripts or tags. */
export function htmlToText(html: string): string {
  return unescapeHtml(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(style|script|head|title)\b[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<br\s*\/?>|<\/(p|div|tr|td|th|li|h[1-6]|table|center)\s*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, "")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

/**
 * What a code is read from: the subject first, then the plain text, or else the HTML's words.
 * Runs of blank space count as one, so a code is as near its words as it reads; a plain-text part
 * that carries HTML tags (Harris Teeter's) is read for its words too.
 */
function readable(email: EmailText): string {
  const plain = email.text.trim();
  const body = !plain ? htmlToText(email.html)
    : /<[a-z][^>]*>/i.test(plain) ? htmlToText(plain)
    : plain.replace(/[ \t\u00a0]+/g, " ").replace(/\s*\n\s*/g, "\n");
  return [email.subject, body].join("\n");
}

/**
 * The code in an email, or null. With `pattern`, its first group (or whole match) in the
 * subject or body. Without, the default: the 4 to 8 digit number closest to a word like "code"
 * or "verification", within 80 characters, one after the word winning a tie. Spaces and hyphens
 * inside it are dropped ("123 456" is typed as "123456").
 */
export function extractCode(email: EmailText, pattern?: RegExp): string | null {
  const found = codeIn(readable(email), pattern);
  // A plain-text part can leave the code out, for the HTML to show it (Tractor Supply's).
  if (found || !email.text.trim() || !email.html.trim()) return found;
  return codeIn([email.subject, htmlToText(email.html)].join("\n"), pattern);
}

/** The code in `text` (see extractCode), or null. */
function codeIn(text: string, pattern?: RegExp): string | null {
  if (pattern) {
    const match = new RegExp(pattern.source, pattern.flags.replace("g", "")).exec(text);
    const code = match?.[1] ?? match?.[0];
    return code ? code.replace(/[\s-]/g, "") : null;
  }
  const keywords = [...text.matchAll(KEYWORD)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
  let best: { code: string; distance: number } | null = null;
  for (const m of text.matchAll(CANDIDATE)) {
    const start = m.index;
    const end = start + m[0].length;
    for (const k of keywords) {
      // A code after its word ("code: 123456") reads closer than one before it ("123456 is your code").
      const distance = k.end <= start ? start - k.end : k.start >= end ? (k.start - end) * 1.5 : 0;
      // A code on a line of its own reads as the code from further off (MyDisney's, under two
      // sentences about how long it lasts).
      const alone = /(^|\n)\s*$/.test(text.slice(Math.max(0, start - 4), start)) && /^\s*(\n|$)/.test(text.slice(end, end + 4));
      if (distance <= (alone ? NEAR_ALONE : NEAR) && (!best || distance < best.distance)) best = { code: m[0].replace(/[\s-]/g, ""), distance };
    }
  }
  return best?.code ?? null;
}

/** Links that are about everything but the account: unsubscribing, settings, policies, help. */
const NOT_THE_LINK = /unsubscribe|opt-?out|preferences|privacy|terms|policy|help|support|contact|faq|view.?(in|as).?browser|webview|facebook|instagram|twitter|youtube|pinterest|tiktok/i;

/** What a verification link says, in its words or its address. */
const LINK_WORDS = /verif|confirm|activat|validat|complete|finish|set.?(up|password)|create.?(your.?)?(account|password)|get.?started|sign.?in|log.?in|token|magic/i;

/** Whether `host` is `domain` or under it. */
function onDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/**
 * The link in an email that finishes the account, or null: an https address on `domain` (or under
 * it). With `pattern`, the first such address it matches. Without, the first one whose words or
 * address read like a verification ("Verify your email", /account/confirm?token=...), never an
 * unsubscribe, settings, policy or social link.
 */
export function extractLink(email: EmailText, domain: string, pattern?: RegExp): string | null {
  const links: Array<{ href: string; words: string }> = [];
  for (const m of email.html.matchAll(/<a\b[^>]*?\bhref\s*=\s*("([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a\s*>/gi)) {
    links.push({ href: unescapeHtml((m[2] ?? m[3] ?? "").trim()), words: htmlToText(m[4] ?? "") });
  }
  for (const m of email.text.matchAll(/https:\/\/[^\s<>"')\]]+/g)) {
    // The words on the line before the address, as plain-text emails put it: "Verify here:\nhttps://...".
    const before = email.text.slice(Math.max(0, m.index - 80), m.index);
    links.push({ href: m[0], words: before.split("\n").filter(Boolean).at(-1) ?? "" });
  }
  const allowed = links.filter(({ href }) => {
    try {
      const url = new URL(href);
      return url.protocol === "https:" && onDomain(url.hostname, domain);
    } catch {
      return false;
    }
  });
  if (pattern) return allowed.find((l) => pattern.test(l.href))?.href ?? null;
  const looks = allowed.find((l) => !NOT_THE_LINK.test(l.words) && !NOT_THE_LINK.test(new URL(l.href).pathname) && (LINK_WORDS.test(l.words) || LINK_WORDS.test(l.href)));
  return looks?.href ?? null;
}

/** Where an email says to unsubscribe from its list: an https address, and whether it takes RFC 8058's one-click POST. */
export interface UnsubscribeLink {
  href: string;
  oneClick: boolean;
}

/**
 * Where an email says to unsubscribe, or null: the https address in its List-Unsubscribe header
 * (RFC 2369: "<https://...>, <mailto:...>"), else the first https link in its body whose words or
 * address say "unsubscribe" or "opt out". For undoing a sign-up's marketing subscription, as the
 * user would with the email's own link.
 */
export function unsubscribeLink(message: GmailMessage): UnsubscribeLink | null {
  const oneClick = /list-unsubscribe=one-click/i.test(header(message, "List-Unsubscribe-Post"));
  const listed = [...header(message, "List-Unsubscribe").matchAll(/<\s*(https:\/\/[^>\s]+)\s*>/gi)].map((m) => m[1]!);
  if (listed[0]) return { href: listed[0], oneClick };
  const email = emailText(message);
  for (const m of email.html.matchAll(/<a\b[^>]*?\bhref\s*=\s*("([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a\s*>/gi)) {
    const href = unescapeHtml((m[2] ?? m[3] ?? "").trim());
    if (href.startsWith("https://") && /unsubscribe|opt.?out/i.test(`${htmlToText(m[4] ?? "")} ${href}`)) return { href, oneClick: false };
  }
  const plain = email.text.match(/https:\/\/[^\s<>"')\]]*unsubscribe[^\s<>"')\]]*/i);
  return plain ? { href: plain[0], oneClick: false } : null;
}

/** The address in a From header: "Costco <no-reply@costco.com>" is "no-reply@costco.com". */
export function senderAddress(from: string): string {
  const angled = /<([^<>@\s]+@[^<>\s]+)>/.exec(from);
  const bare = /[^\s<>"(),;:]+@[^\s<>"(),;:]+/.exec(from);
  return (angled?.[1] ?? bare?.[0] ?? "").toLowerCase();
}

/**
 * Whether a From header is one of `senders`: an address exactly, or a domain, which takes its
 * subdomains ("costco.com" takes email.costco.com, never notcostco.com).
 */
export function fromSender(from: string, senders: readonly string[]): boolean {
  const address = senderAddress(from);
  const domain = address.split("@")[1] ?? "";
  if (!domain) return false;
  return senders.some((s) => {
    const sender = s.toLowerCase();
    return sender.includes("@") ? address === sender : onDomain(domain, sender);
  });
}

/**
 * The Gmail search for a site's email: only from its senders, and only since `since`
 * (milliseconds), a minute earlier for clocks that differ. Gmail matches a domain in from: on
 * its subdomains too; fromSender checks each message exactly.
 */
export function searchQuery(senders: readonly string[], since: number): string {
  const from = senders.map((s) => `from:${s}`).join(" OR ");
  return `${senders.length > 1 ? `(${from})` : from} after:${Math.floor(since / 1000) - 60}`;
}

/**
 * The Gmail API's message list for that search, at most `max`, Spam included: a site's code or
 * welcome can land there, and Gmail's list leaves Spam (and Trash) out unless asked.
 */
export function messagesSearch(senders: readonly string[], since: number, max: number): string {
  return `/messages?q=${encodeURIComponent(searchQuery(senders, since))}&maxResults=${max}&includeSpamTrash=true`;
}

/** What an email is about, by its subject alone, for counting a sign-up's emails without reading them. */
export type EmailKind = "welcome" | "code" | "other";

/** A subject sending a code or a link to verify the email: no account yet until it is used. */
const CODE_SUBJECT = /\b(codes?|passcode|one[- ]?time|otp|pin|verif(y|ication)|confirm (your )?(e-?mail|account|address|registration)|activate)\b/i;

/** A subject welcoming a new member or saying the account is made. */
const WELCOME_SUBJECT = /\bwelcome\b|\bthanks? (you )?for (joining|signing up|registering|creating)\b|\byou(['’]re| are) (in|now a member|all set|registered)\b|\baccount (has been |is )?(created|confirmed|activated|ready)\b|\b(registration|enrollment|sign-?up) (is )?(complete|confirmed|successful)\b|\bmember(ship)? (number|id|card)\b/i;

/**
 * Whether a subject welcomes the user or confirms the account, sends a code or a link to verify,
 * or is anything else (offers, news). A code wins over a welcome: "Welcome! Verify your email".
 */
export function emailKind(subject: string): EmailKind {
  if (CODE_SUBJECT.test(subject)) return "code";
  if (WELCOME_SUBJECT.test(subject)) return "welcome";
  return "other";
}

/**
 * A subject the inbox cleanup (inboxCleanup.ts) never unsubscribes by: the account and its
 * security, a code or link, an order and its receipt, shipping, a bill, a booking, or an
 * application and its result. Marketing whose subject says one of these words is passed by too,
 * for a later email of the same sender's that says none.
 */
const KEPT_SUBJECT = /\b(accounts?|passwords?|passcodes?|security|secure|sign[- ]?in|log[- ]?in|login|verif\w*|confirm\w*|activat\w*|codes?|one[- ]?time|otp|pin|welcome|registration|orders?|ordered|receipts?|invoices?|purchase[sd]?|payments?|paid|refunds?|returns?|ship(ped|ping|ment|s)?|deliver(y|ed|ies)?|tracking|statements?|bill(s|ing)?|due|application|applied|pre-?qualif\w*|pre-?approv\w*|approv\w*|declin\w*|decision|credit|loan|bookings?|reservations?|itinerar(y|ies)|appointments?|tickets?|membership|privacy|terms|policy)\b/i;

/** Gmail's labels of mail the cleanup leaves alone: Gmail's own "Updates" (receipts, bills, notices), Spam and Trash, and the user's own. */
const KEPT_LABELS = new Set(["CATEGORY_UPDATES", "SPAM", "TRASH", "SENT", "DRAFT", "CHAT"]);

/**
 * Whether an email is marketing the inbox cleanup may unsubscribe by: Gmail files it under
 * Promotions or it carries a List-Unsubscribe header, as a mailing list's does; it isn't in
 * Updates, Spam or Trash; and its subject (emailKind, KEPT_SUBJECT) isn't about the account, a
 * code, an order, a receipt or an application's result. Only its labels and headers are read.
 */
export function marketingEmail(message: GmailMessage): boolean {
  const labels = message.labelIds ?? [];
  if (labels.some((label) => KEPT_LABELS.has(label))) return false;
  const subject = header(message, "Subject");
  if (emailKind(subject) !== "other" || KEPT_SUBJECT.test(subject)) return false;
  return labels.includes("CATEGORY_PROMOTIONS") || !!header(message, "List-Unsubscribe").trim();
}

/** Whether an email's List-Unsubscribe header (RFC 2369) offers an https address, and whether a mailto one. */
export function listUnsubscribe(message: GmailMessage): { https: boolean; mailto: boolean } {
  const value = header(message, "List-Unsubscribe");
  return { https: /<\s*https:\/\//i.test(value), mailto: /<\s*mailto:/i.test(value) };
}
