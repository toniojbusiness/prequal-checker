import type { WebContents } from "electron";
import { NETWORK_ENABLE } from "./cdp";

/**
 * What a site's own requests got back while a run worked on it, for telling why a create or Next
 * button left the page where it was: the reply to the request the button sent ("Invalid phone
 * number", "reCAPTCHA verification failed"), or a reply with no error at all, where the site made
 * the account but never moved on. Only replies to requests that send something (not GET) and
 * replies with an error status are kept; of each, its method, address without the query, status,
 * and what it says about a failure (replySaid), never the rest of its body.
 */
export interface SiteReply {
  /** When the reply finished loading, in ms. */
  at: number;
  method: string;
  /** Host and path, no query. */
  url: string;
  status: number;
  /** What the reply says about a failure, or "" for none (see replySaid). */
  said: string;
  /** A JSON reply's own field names, without their values, for telling what it holds. */
  keys?: string[];
}

/** A JSON body's field names, two levels down at most, without values: "" for a body that isn't an object. */
export function replyKeys(body: string): string[] {
  try {
    const json = JSON.parse(body) as unknown;
    if (!json || typeof json !== "object" || Array.isArray(json)) return [];
    return Object.entries(json as Record<string, unknown>).slice(0, 8).map(([k, v]) =>
      v && typeof v === "object" && !Array.isArray(v) ? `${k}{${Object.keys(v as object).slice(0, 6).join(",")}}` : k);
  } catch {
    return [];
  }
}

/** Hosts that only measure or advertise: their requests never answer a form. */
const NOT_THE_SITE = /(^|\.)(google-analytics|googletagmanager|googleadservices|doubleclick|google|gstatic|facebook|fbcdn|segment|amplitude|mixpanel|hotjar|newrelic|nr-data|datadoghq|browser-intake-datadoghq|bugsnag|sentry|optimizely|adobedc|omtrdc|demdex|everesttech|tiktok|pinterest|bing|clarity|fullstory|bounceexchange|attn|attentivemobile|klaviyo|braze|criteo|quantummetric|contentsquare|glassbox|dynatrace|akstat|go-mpulse|cookielaw|onetrust|trustarc|evidon|branch|appsflyer|yottaa|medallia|kampyle|qualtrics|liveperson|zendesk|intercom|salesforceliveagent|cquotient|rlcdn|adnxs|taboola|outbrain|snapchat|twitter|linkedin|reddit|yahoo|impactradius|pepperjam|rakuten|cj|awin|tealiumiq|tiqcdn|ensighten|monetate|dynamicyield|bluecore|listrak|cordial|iterable|sailthru|emarsys|curalate|yotpo|bazaarvoice|powerreviews|riskified|forter|signifyd|siftscience|sift|px-cloud|perimeterx|px-cdn|kasada|akamaihd)\.[a-z.]+$/i;

/** Keys whose values say what went wrong, in the JSON a site answers with. */
const MESSAGE_KEY = /^(message|msg|messages|error|errors|errormessage|errormessages|error_message|error_description|errordescription|description|detail|details|reason|title|localizedmessage|usermessage|displaymessage|text|code|errorcode|error_code|faultstring|fault)$/i;

/** Keys that say the request failed, whatever the status. */
const FAILURE_KEY = /^(errors?|errormessages?|errorcode|error_code|error_description|fault|faultstring|exception)$/i;

/**
 * What a reply's body says about a failure, cut to 200 characters, or "" when it reports none. A
 * JSON body counts as one when its status is an error, or it carries an error field, `success:
 * false`, or a status or result of "error" or "fail": then the text of its message fields
 * (MESSAGE_KEY), nested ones too. An error page gives its title, a short plain-text reply its
 * text. Nothing else in the body is kept.
 */
export function replySaid(body: string, status: number): string {
  const failedStatus = status >= 400;
  const cut = (s: string) => {
    const one = s.replace(/\s+/g, " ").trim();
    return one.length <= 200 ? one : `${one.slice(0, 200).replace(/\s+\S*$/, "")} (...)`;
  };
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    if (!failedStatus) return "";
    const title = /<title[^>]*>([^<]*)<\/title>/i.exec(body)?.[1];
    if (title !== undefined) return cut(title);
    const text = body.trim();
    return text.length <= 160 && /[a-z]{3,} [a-z]/i.test(text) && !/[{}<>]/.test(text) ? cut(text) : "";
  }
  if (!json || typeof json !== "object") return failedStatus && typeof json === "string" ? cut(json) : "";
  let failed = failedStatus;
  const said: string[] = [];
  const walk = (value: unknown, key: string, depth: number): void => {
    if (depth > 5 || value === null || value === undefined) return;
    if (Array.isArray(value)) {
      value.slice(0, 10).forEach((v) => walk(v, key, depth + 1));
      return;
    }
    if (typeof value === "object") {
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (FAILURE_KEY.test(k) && v !== null && v !== false && v !== "" && !(Array.isArray(v) && !v.length) && !(typeof v === "object" && !Array.isArray(v) && !Object.keys(v as object).length)) failed = true;
        if (/^(success|succeeded|ok|valid|isvalid|issuccess)$/i.test(k) && v === false) failed = true;
        if (/^(status|result|outcome|state)$/i.test(k) && typeof v === "string" && /^(error|errors|fail|failed|failure|invalid|denied|rejected)$/i.test(v)) failed = true;
        walk(v, k, depth + 1);
      }
      return;
    }
    if (typeof value === "string" && MESSAGE_KEY.test(key) && /[a-z]/i.test(value) && value.length < 400) said.push(value);
    else if (typeof value === "number" && /^(code|errorcode|error_code)$/i.test(key)) said.push(String(value));
  };
  walk(json, "", 0);
  return failed ? cut([...new Set(said)].join("; ")) : "";
}

/** A request's address as it is kept: host and path, long tokens in the path taken out. */
export function replyAddress(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname.split("/").map((part) => (part.length > 24 || /^[0-9a-f-]{16,}$/i.test(part) ? "<x>" : part)).join("/");
    return `${u.host}${path}`.replace(/[\w.+-]+(@|%40)[\w-]+(\.[\w-]+)+/g, "<email>");
  } catch {
    return "";
  }
}

/**
 * Where a run left the page, as the log keeps it: the address without its fragment, a query
 * value kept only when it is a plain word ("registration=true", "messageType=NewAccount"), any
 * other (a member number, a name, a token) taken out.
 */
export function pageAddress(url: string): string {
  try {
    const u = new URL(url);
    const query = [...u.searchParams].map(([k, v]) => `${k}=${/^[A-Za-z_-]{1,24}$/.test(v) ? v : "<x>"}`).join("&");
    return `${u.origin}${u.pathname}${query ? `?${query}` : ""}`.replace(/[\w.+-]+(@|%40)[\w-]+(\.[\w-]+)+/g, "<email>");
  } catch {
    return "";
  }
}

interface Pending {
  method: string;
  url: string;
  status: number;
  type: string;
}

/**
 * Starts keeping the replies the page `contents` gets (see SiteReply), until stop(). The page's
 * debugger must be attached already (Cdp.attach). `since(at)` gives those that finished at or
 * after `at` (ms), oldest first. `sending()` says whether a request that could answer a form (one
 * that would be kept) is still on its way: no reply yet, or its body still loading or being read.
 */
export function watchReplies(contents: WebContents): { since(at: number): Promise<SiteReply[]>; sending(): boolean; stop(): void } {
  const pending = new Map<string, Pending>();
  const replies: SiteReply[] = [];
  /** Bodies being read: since() waits for them, so a reply just in isn't missed. */
  const reading = new Set<Promise<void>>();
  const sends = (p: Pending) => ["XHR", "Fetch", "Document"].includes(p.type) && !NOT_THE_SITE.test(new URL(p.url).hostname);
  const kept = (p: Pending) => sends(p) && (p.status >= 400 || !["GET", "HEAD", "OPTIONS"].includes(p.method));
  /** Replies kept as their headers came, by request: their bodies are read once they finish loading. */
  const answered = new Map<string, SiteReply>();
  const onMessage = (_event: unknown, method: string, params: Record<string, any>) => {
    if (method === "Network.requestWillBeSent") {
      if (!/^https?:/.test(params.request?.url ?? "")) return;
      pending.set(params.requestId, { method: params.request.method, url: params.request.url, status: 0, type: params.type ?? "" });
    } else if (method === "Network.responseReceived") {
      const p = pending.get(params.requestId);
      pending.delete(params.requestId);
      if (!p) return;
      p.status = params.response?.status ?? 0;
      p.type ||= params.type ?? "";
      if (!kept(p)) return;
      // Kept now, without what it says: a reply whose body never finishes loading still counts.
      const reply: SiteReply = { at: Date.now(), method: p.method, url: replyAddress(p.url), status: p.status, said: replySaid("", p.status) };
      replies.push(reply);
      answered.set(params.requestId, reply);
    } else if (method === "Network.loadingFinished") {
      const reply = answered.get(params.requestId);
      answered.delete(params.requestId);
      if (!reply) return;
      const read = contents.debugger
        .sendCommand("Network.getResponseBody", { requestId: params.requestId })
        .then((r: { body: string; base64Encoded: boolean }) => (r.base64Encoded ? "" : r.body.slice(0, 65_536)), () => "")
        .then((body: string) => {
          reply.said = replySaid(body, reply.status);
          const keys = replyKeys(body);
          if (keys.length) reply.keys = keys;
          reply.at = Date.now();
        });
      reading.add(read);
      void read.finally(() => reading.delete(read));
    } else if (method === "Network.loadingFailed") {
      pending.delete(params.requestId);
      answered.delete(params.requestId);
    }
  };
  contents.debugger.on("message", onMessage);
  void contents.debugger.sendCommand("Network.enable", NETWORK_ENABLE).catch(() => {});
  return {
    async since(at) {
      await Promise.all([...reading]);
      return replies.filter((r) => r.at >= at);
    },
    sending() {
      return answered.size > 0 || reading.size > 0 || [...pending.values()].some((p) => sends(p) && !["GET", "HEAD", "OPTIONS"].includes(p.method));
    },
    stop() {
      contents.debugger.removeListener("message", onMessage);
      pending.clear();
      answered.clear();
    },
  };
}

/**
 * The replies to a button's click, as a line for the log and the hand-off: those that report a
 * failure, else every request it sent with its status, at most four, e.g.
 * `POST www.example.com/api/register 400 "Invalid phone number"`. "" when it sent nothing. A
 * request sent again with the same reply is told once, with how many times (a bot sensor's
 * posts, which would otherwise crowd out the sign-up's own request, as on Madewell).
 */
export function describeReplies(replies: readonly SiteReply[]): string {
  const failed = replies.filter((r) => r.said || r.status >= 400);
  const told = (r: SiteReply) => `${r.method} ${r.url} ${r.status}${r.said ? ` "${r.said}"` : r.keys?.length ? ` {${r.keys.join(",")}}` : ""}`;
  const times = new Map<string, number>();
  for (const r of failed.length ? failed : replies) times.set(told(r), (times.get(told(r)) ?? 0) + 1);
  return [...times].slice(-4).map(([line, n]) => (n > 1 ? `${line} x${n}` : line)).join("; ");
}
