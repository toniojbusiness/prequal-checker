import { msg } from "../shared/i18n";
import type { WebContents } from "electron";
import { NETWORK_ENABLE } from "./cdp";
import { hostOf } from "./requestFilter";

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
  /** The reply shows the account made (replyMade). */
  made?: true;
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
const NOT_THE_SITE = /(^|\.)(google-analytics|googletagmanager|googleadservices|doubleclick|google|gstatic|facebook|fbcdn|segment|amplitude|mixpanel|hotjar|newrelic|nr-data|datadoghq|browser-intake-datadoghq|bugsnag|sentry|optimizely|adobedc|omtrdc|demdex|everesttech|tiktok|pinterest|bing|clarity|fullstory|bounceexchange|attn|attentivemobile|klaviyo|braze|criteo|quantummetric|contentsquare|glassbox|dynatrace|akstat|go-mpulse|cookielaw|onetrust|trustarc|evidon|branch|appsflyer|yottaa|medallia|kampyle|qualtrics|liveperson|zendesk|intercom|salesforceliveagent|cquotient|rlcdn|adnxs|taboola|outbrain|snapchat|twitter|linkedin|reddit|yahoo|impactradius|pepperjam|rakuten|cj|awin|tealiumiq|tiqcdn|ensighten|monetate|dynamicyield|bluecore|listrak|cordial|iterable|sailthru|emarsys|curalate|fullcontact|yotpo|bazaarvoice|powerreviews|riskified|forter|signifyd|siftscience|sift|px-cloud|perimeterx|px-cdn|kasada|akamaihd)\.[a-z.]+$/i;

/** Keys whose values say what went wrong, in the JSON a site answers with. */
const MESSAGE_KEY = /^(message|msg|messages|error|errors|errormessage|errormessages|error_message|error_description|errordescription|description|detail|details|reason|title|localizedmessage|usermessage|displaymessage|clienterrormessage|text|code|errorcode|error_code|faultstring|fault)$/i;

/** Keys that say the request failed, whatever the status. */
const FAILURE_KEY = /^(errors?|errormessages?|errorcode|error_code|error_description|clienterrormessage|fault|faultstring|exception)$/i;

/**
 * What a reply's body says about a failure, cut to 200 characters, or "" when it reports none. A
 * JSON body counts as one when its status is an error, or it carries an error field, `success:
 * false`, or a status or result of "error" or "fail": then the text of its message fields
 * (MESSAGE_KEY), nested ones too. An error page gives its title, a short plain-text reply its
 * text. Nothing else in the body is kept.
 */
export function replySaid(body: string, status: number): string {
  const { failed, said } = readReply(body, status);
  return failed ? said : "";
}

/**
 * Keys holding a form's errors by field (Salesforce Commerce Cloud's `fields`, World Market's
 * `{"fields": {"dwfrm_profile_customer_phone": "..."}}`): a text in them that reads as an error
 * (FIELD_ERROR, never a value the form echoes back) is a failure's message.
 */
const FIELD_ERRORS_KEY = /^(fields|fielderrors|field_errors)$/i;
const FIELD_ERROR = /\b(please|invalid|required|must|enter|valid|already|not|error|incorrect|use)\b/i;

/** Whether a reply's body reports a failure (see replySaid), and what it says about it. */
function readReply(body: string, status: number): { failed: boolean; said: string; json?: unknown } {
  const failedStatus = status >= 400;
  const cut = (s: string) => {
    const one = s.replace(/\s+/g, " ").trim();
    return one.length <= 200 ? one : `${one.slice(0, 200).replace(/\s+\S*$/, "")} (...)`;
  };
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    if (!failedStatus) return { failed: false, said: "" };
    const title = /<title[^>]*>([^<]*)<\/title>/i.exec(body)?.[1];
    if (title !== undefined) return { failed: true, said: cut(title) };
    const text = body.trim();
    return { failed: true, said: text.length <= 160 && /[a-z]{3,} [a-z]/i.test(text) && !/[{}<>]/.test(text) ? cut(text) : "" };
  }
  if (!json || typeof json !== "object") return { failed: failedStatus, said: failedStatus && typeof json === "string" ? cut(json) : "", json };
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
        // An error code of 0 is the one for no error (SAP Customer Data Cloud's `errorCode: 0`).
        const noError = /^(errorcode|error_code)$/i.test(k) && (v === 0 || v === "0");
        if (FAILURE_KEY.test(k) && !noError && v !== null && v !== false && v !== "" && !(Array.isArray(v) && !v.length) && !(typeof v === "object" && !Array.isArray(v) && !Object.keys(v as object).length)) failed = true;
        if (/^(success|succeeded|ok|valid|isvalid|issuccess)$/i.test(k) && v === false) failed = true;
        if (/^(status|result|outcome|state)$/i.test(k) && typeof v === "string" && /^(error|errors|fail|failed|failure|invalid|denied|rejected)$/i.test(v)) failed = true;
        if (FIELD_ERRORS_KEY.test(k) && v && typeof v === "object" && !Array.isArray(v)) {
          for (const message of Object.values(v as Record<string, unknown>)) {
            if (typeof message === "string" && FIELD_ERROR.test(message) && message.length < 400) {
              said.push(message);
              failed = true;
            }
          }
        }
        walk(v, k, depth + 1);
      }
      return;
    }
    if (typeof value === "string" && MESSAGE_KEY.test(key) && /[a-z]/i.test(value) && value.length < 400) said.push(value);
    else if (typeof value === "number" && /^(code|errorcode|error_code)$/i.test(key) && !(value === 0 && key.toLowerCase() !== "code")) said.push(String(value));
  };
  walk(json, "", 0);
  return { failed, said: cut([...new Set(said)].join("; ")), json };
}

/**
 * A request to make an account: a part of its path names registering, signing up, creating or
 * joining, or an account, customer, user, member or profile (Furniture Row's /v1/customer/create,
 * Ocean State Job Lot's /user/create, Natura Bissé's Account-RegistrationForm). Bot sensors post to
 * paths of random letters (Akamai's on Madewell, Dell and Papa John's, answered 201 {success}),
 * which never match.
 */
const CREATE_PATH = /(^|[/_.-])(regist\w*|sign-?up\w*|create\w*|join\w*|enrol\w*|customers?|accounts?|users?|members?|profiles?)([/_.-]|$)/i;

/** A request that only looks something up or checks it (Walgreens' register/common/PasswordCheck, Eventbrite's users/lookup), or logs. */
const NOT_A_CREATE = /check|validat|lookup|exist|unique|availab|(^|[/_.-])(log|login|signin|session|track\w*|events?|collect|metrics|pixel)([/_.-]|$)/i;

/** A reply's own field that returns the new account: the account itself, its id, or the session it signs in with. */
const ACCOUNT_KEY = /^(customer|customeraccount|user|account|member|profile|registration)$/i;
const ACCOUNT_ID_KEY = /^((customer|user|account|member|profile)_?id|(access|id|auth|refresh)_?token|jwt_?access_?token)$/i;

/**
 * Whether a reply shows the account made, where the page stays as it was (Furniture Row and Ocean
 * State Job Lot keep their create form showing): a reply to a create request (CREATE_PATH, not
 * NOT_A_CREATE, by its kept address `url`) that succeeded (2xx, a JSON object reporting no
 * failure, see replySaid) and says so: status 201 Created, `success: true`, or the new account
 * itself, its id or a session token in its own fields. Or SAP Customer Data Cloud's (Gigya's)
 * accounts.register answered `errorCode: 0` (Jeep's): one it has not finished is answered with
 * another code (206001 "Account Pending Registration", 206002 "Account Pending Verification").
 */
export function replyMade(body: string, status: number, url: string): boolean {
  if (status < 200 || status >= 300) return false;
  const path = url.slice(url.indexOf("/") + 1);
  if (!CREATE_PATH.test(path) || NOT_A_CREATE.test(path)) return false;
  const { failed, json } = readReply(body, status);
  if (failed || !json || typeof json !== "object" || Array.isArray(json)) return false;
  if (status === 201) return true;
  if (/(^|\/)accounts\.register$/i.test(path) && (json as Record<string, unknown>).errorCode === 0) return true;
  return Object.entries(json as Record<string, unknown>).some(([k, v]) =>
    (/^(success|succeeded|issuccess)$/i.test(k) && v === true) ||
    (ACCOUNT_KEY.test(k) && !!v && typeof v === "object" && Object.keys(v).length > 0) ||
    (ACCOUNT_ID_KEY.test(k) && (typeof v === "string" ? v !== "" : typeof v === "number")));
}

/**
 * A path with its tokens taken out: a segment that is long, hex, or a run of letters mixed with
 * digits as a key is (Stark Bro's /account/activate/token/<x>, an activation link's). Words,
 * slugs and short numbers stay.
 */
function maskedPath(path: string): string {
  const token = (part: string) => part.length > 24 || /^[0-9a-f-]{16,}$/i.test(part) || (/^[\w-]{12,}$/.test(part) && /\d/.test(part) && /[a-z]/i.test(part) && !/^[a-z]+(-[a-z]+)*-\d+$/i.test(part));
  return path.split("/").map((part) => (token(part) ? "<x>" : part)).join("/");
}

/** A request's address as it is kept: host and path, long tokens in the path taken out. */
export function replyAddress(url: string): string {
  try {
    const u = new URL(url);
    return `${u.host}${maskedPath(u.pathname)}`.replace(/[\w.+-]+(@|%40)[\w-]+(\.[\w-]+)+/g, "<email>");
  } catch {
    return "";
  }
}

/**
 * Where a run left the page, as the log keeps it: the address without its fragment, tokens in
 * its path taken out (maskedPath), a query value kept only when it is a plain word
 * ("registration=true", "messageType=NewAccount"), any other (a member number, a name, a token)
 * taken out.
 */
export function pageAddress(url: string): string {
  try {
    const u = new URL(url);
    const query = [...u.searchParams].map(([k, v]) => `${k}=${/^[A-Za-z_-]{1,24}$/.test(v) ? v : "<x>"}`).join("&");
    return `${u.origin}${maskedPath(u.pathname)}${query ? `?${query}` : ""}`.replace(/[\w.+-]+(@|%40)[\w-]+(\.[\w-]+)+/g, "<email>");
  } catch {
    return "";
  }
}

/**
 * The line a page's navigation that was refused is logged with: its address as pageAddress keeps
 * it, never as the page asked for it, whose query can carry an email, a code or a sign-in's token
 * (an emailed link, a redirect off the site). A file's address is never logged at all.
 */
export function blockedNavigation(url: string): string {
  if (/^file:/i.test(url)) return msg("Blocked navigation to a file on this computer");
  return pageAddress(url) ? msg("Blocked navigation to {address}", { address: pageAddress(url) }) : msg("Blocked navigation to an address that isn't one");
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
 * `hosts()` gives every host the page asked anything of, and those with a request that failed
 * outright (refused, blocked or unreachable, not cancelled): a security filter's pop-up names a
 * host, often a CDN of the site's, that the run's own log never shows.
 */
export function watchReplies(contents: WebContents): { since(at: number): Promise<SiteReply[]>; sending(): boolean; hosts(): { asked: string[]; failed: string[] }; stop(): void } {
  const pending = new Map<string, Pending>();
  const asked = new Set<string>();
  const failed = new Set<string>();
  const replies: SiteReply[] = [];
  /** Bodies being read: since() waits for them, so a reply just in isn't missed. */
  const reading = new Set<Promise<void>>();
  const sends = (p: Pending) => {
    const host = hostOf(p.url);
    return ["XHR", "Fetch", "Document"].includes(p.type) && host !== null && !NOT_THE_SITE.test(host);
  };
  const kept = (p: Pending) => sends(p) && (p.status >= 400 || !["GET", "HEAD", "OPTIONS"].includes(p.method));
  /** Replies kept as their headers came, by request: their bodies are read once they finish loading. */
  const answered = new Map<string, SiteReply>();
  const onMessage = (_event: unknown, method: string, params: Record<string, any>) => {
    if (method === "Network.requestWillBeSent") {
      // Null for data: and the like, and for an address that doesn't parse ("https://we%20need%20this%20info/",
      // Advance Auto Parts' analytics), which Chromium fails by itself: a throw here would stop the app.
      const host = hostOf(params.request?.url ?? "");
      if (host === null) return;
      asked.add(host);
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
          if (replyMade(body, reply.status, reply.url)) reply.made = true;
          reply.at = Date.now();
        });
      reading.add(read);
      void read.finally(() => reading.delete(read));
    } else if (method === "Network.loadingFailed") {
      const p = pending.get(params.requestId);
      const host = p ? hostOf(p.url) : null;
      if (host !== null && !params.canceled) failed.add(host);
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
    hosts() {
      return { asked: [...asked].sort(), failed: [...failed].sort() };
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
