// A stand-in for Google, as far as the app's Gmail access goes (src/main/gmail/gmail.ts): OAuth
// clients in testing mode with their test users, the browser's sign-in (its Google sessions and
// account chooser), the token address, and each Gmail account's own mailbox through the Gmail API.
// It answers the app's fetch, so a test runs the app's own code end to end without a real account.
import { createHash } from "node:crypto";
import type { GmailMessage } from "../src/main/gmail/extract";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const API = "https://gmail.googleapis.com/gmail/v1/users/me";
const SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
/** How long Google keeps a testing-mode client's refresh token. */
export const TESTING_TOKEN_MS = 7 * 24 * 60 * 60_000;

interface Client {
  secret: string;
  testUsers: Set<string>;
}

interface Grant {
  account: string;
  clientId: string;
  issuedAt: number;
}

function base64url(bytes: Buffer): string {
  return bytes.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Whether `address` is from `sender`, as Gmail's from: matches it: the address, or its domain or a subdomain of it. */
function fromMatches(address: string, sender: string): boolean {
  const from = address.toLowerCase();
  const wanted = sender.toLowerCase();
  if (wanted.includes("@")) return from === wanted;
  const domain = from.split("@")[1] ?? "";
  return domain === wanted || domain.endsWith(`.${wanted}`);
}

export class FakeGoogle {
  /** Google's clock, which the testing-mode limit is kept by. */
  now = Date.now();
  readonly clients = new Map<string, Client>();
  /** Each Gmail account's messages, newest last. */
  readonly mailboxes = new Map<string, GmailMessage[]>();
  /** The Google accounts signed in in the browser, as its account chooser lists them. */
  sessions: string[] = [];
  /** Who the user picks when Google shows the account chooser, from those listed. */
  choose: (listed: readonly string[]) => string = (listed) => listed[0]!;
  /** What the browser showed instead of sending the sign-in back: "Access blocked", by account. */
  readonly blocked: string[] = [];
  /** Each sign-in page the app opened: its query, for checking what it asked Google for. */
  readonly signIns: URLSearchParams[] = [];
  /** Each search of a mailbox, by the account it was. */
  readonly searches: string[] = [];
  /** Each search's words (`q`), and each message fetched, by its id and how much of it ("metadata", "full"). */
  readonly queries: string[] = [];
  readonly fetched: string[] = [];
  /** Each account whose access to the app was revoked. */
  readonly revoked: string[] = [];
  private readonly codes = new Map<string, { account: string; clientId: string; redirect: string; challenge: string }>();
  private readonly refresh = new Map<string, Grant>();
  private readonly access = new Map<string, { account: string; clientId: string; expires: number }>();
  private next = 0;
  private readonly realFetch = globalThis.fetch;

  addClient(clientId: string, secret: string, testUsers: string[]): void {
    this.clients.set(clientId, { secret, testUsers: new Set(testUsers.map((u) => u.toLowerCase())) });
  }

  addAccount(address: string): void {
    this.mailboxes.set(address.toLowerCase(), []);
  }

  /** A site's email reaching `to`'s mailbox, received `at`. */
  deliver(to: string, from: string, subject: string, text: string, at = Date.now()): void {
    const id = `m${++this.next}`;
    this.mailboxes.get(to.toLowerCase())!.push({
      id,
      internalDate: String(at),
      labelIds: ["INBOX"],
      payload: {
        mimeType: "multipart/alternative",
        headers: [{ name: "From", value: from }, { name: "Subject", value: subject }],
        parts: [{ mimeType: "text/plain", body: { data: Buffer.from(text).toString("base64url") } }],
      },
    });
  }

  /** A refresh token Google gave `account` for `clientId`, as a finished sign-in leaves one saved. */
  grant(account: string, clientId: string): string {
    const token = `refresh-${++this.next}`;
    this.refresh.set(token, { account: account.toLowerCase(), clientId, issuedAt: this.now });
    return token;
  }

  /** Answers the app's requests to Google from now on, until `uninstall`. */
  install(): void {
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      // The browser coming back to the app's loopback address.
      if (url.hostname === "127.0.0.1") return this.realFetch(input, init);
      if (url.href === TOKEN_URL) return this.token(new URLSearchParams(String(init?.body ?? "")));
      if (url.href === REVOKE_URL) return this.revoke(new URLSearchParams(String(init?.body ?? "")));
      if (url.href.startsWith(API)) return this.gmail(url, new Headers(init?.headers).get("authorization") ?? "");
      throw new Error(`The fake Google doesn't answer ${url.origin}`);
    }) as typeof fetch;
  }

  uninstall(): void {
    globalThis.fetch = this.realFetch;
  }

  /**
   * The browser opening Google's sign-in page: which account signs in is as Google picks it. With
   * `prompt` asking for it, or no single account to take, the account chooser, where the user picks
   * (`choose`) from the accounts signed in and the one `login_hint` names (signed in to from there).
   * Otherwise the account `login_hint` names where it is signed in, else the one session there is,
   * with no chooser. An account that isn't a test user of the client gets "Access blocked", and
   * nothing goes back to the app.
   */
  async open(href: string): Promise<void> {
    const query = new URL(href).searchParams;
    this.signIns.push(query);
    const clientId = query.get("client_id") ?? "";
    const client = this.clients.get(clientId);
    if (!client) throw new Error("The fake Google has no such client");
    const hint = query.get("login_hint")?.toLowerCase();
    const prompts = (query.get("prompt") ?? "").split(" ");
    const hinted = hint ? this.sessions.find((s) => s.toLowerCase() === hint) : undefined;
    const taken = hinted ?? (this.sessions.length === 1 ? this.sessions[0] : undefined);
    const listed = hint && !hinted ? [...this.sessions, hint] : this.sessions;
    const account = (prompts.includes("select_account") || !taken ? this.choose(listed) : taken).toLowerCase();
    if (!client.testUsers.has(account)) {
      this.blocked.push(account);
      return;
    }
    const code = `code-${++this.next}`;
    const redirect = query.get("redirect_uri")!;
    this.codes.set(code, { account, clientId, redirect, challenge: query.get("code_challenge") ?? "" });
    const back = new URL(redirect);
    back.search = new URLSearchParams({ code, state: query.get("state") ?? "", scope: SCOPE }).toString();
    void this.realFetch(back.href).then((res) => res.text());
  }

  private json(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }

  private token(form: URLSearchParams): Response {
    const client = this.clients.get(form.get("client_id") ?? "");
    if (!client || client.secret !== form.get("client_secret")) return this.json(401, { error: "invalid_client", error_description: "The OAuth client was not found." });
    const grantType = form.get("grant_type");
    if (grantType === "authorization_code") {
      const code = this.codes.get(form.get("code") ?? "");
      this.codes.delete(form.get("code") ?? "");
      const verifier = form.get("code_verifier") ?? "";
      if (!code || code.clientId !== form.get("client_id") || code.redirect !== form.get("redirect_uri") || base64url(createHash("sha256").update(verifier).digest()) !== code.challenge) {
        return this.json(400, { error: "invalid_grant", error_description: "Bad Request" });
      }
      return this.json(200, { access_token: this.accessFor(code.account, code.clientId), expires_in: 3599, refresh_token: this.grant(code.account, code.clientId), scope: SCOPE, token_type: "Bearer" });
    }
    if (grantType === "refresh_token") {
      const grant = this.refresh.get(form.get("refresh_token") ?? "");
      // A testing-mode client's refresh tokens end 7 days after the sign-in.
      if (!grant || grant.clientId !== form.get("client_id") || this.now - grant.issuedAt >= TESTING_TOKEN_MS) {
        return this.json(400, { error: "invalid_grant", error_description: "Token has been expired or revoked." });
      }
      return this.json(200, { access_token: this.accessFor(grant.account, grant.clientId), expires_in: 3599, scope: SCOPE, token_type: "Bearer" });
    }
    return this.json(400, { error: "unsupported_grant_type" });
  }

  /** Ends the account's access to the app all at once, every token of it, as Google does. */
  private revoke(form: URLSearchParams): Response {
    const grant = this.refresh.get(form.get("token") ?? "");
    if (!grant) return this.json(400, { error: "invalid_token" });
    for (const [token, other] of this.refresh) if (other.account === grant.account && other.clientId === grant.clientId) this.refresh.delete(token);
    for (const [token, other] of this.access) if (other.account === grant.account && other.clientId === grant.clientId) this.access.delete(token);
    this.revoked.push(grant.account);
    return this.json(200, {});
  }

  private accessFor(account: string, clientId: string): string {
    const token = `access-${++this.next}`;
    this.access.set(token, { account, clientId, expires: Date.now() + 3599_000 });
    return token;
  }

  /** The Gmail API, for the account whose access token it is: its own mailbox and nothing else. */
  private gmail(url: URL, authorization: string): Response {
    const access = this.access.get(authorization.replace(/^Bearer /, ""));
    if (!access || access.expires <= Date.now()) return this.json(401, { error: { code: 401, message: "Request had invalid authentication credentials." } });
    const mailbox = this.mailboxes.get(access.account) ?? [];
    const rest = url.pathname.slice(new URL(API).pathname.length);
    if (rest === "/profile") return this.json(200, { emailAddress: access.account, messagesTotal: mailbox.length });
    if (rest === "/messages") {
      this.searches.push(access.account);
      const q = url.searchParams.get("q") ?? "";
      this.queries.push(q);
      const senders = [...q.matchAll(/from:([^\s()]+)/g)].map((m) => m[1]!);
      const after = Number(/after:(\d+)/.exec(q)?.[1] ?? 0) * 1000;
      const before = Number(/before:(\d+)/.exec(q)?.[1] ?? Infinity) * 1000;
      const max = Number(url.searchParams.get("maxResults") ?? 100);
      const found = mailbox
        .filter((m) => Number(m.internalDate) >= after && Number(m.internalDate) < before && senders.some((s) => fromMatches(/<?([^<>\s]+@[^<>\s]+)>?$/.exec(m.payload!.headers!.find((h) => h.name === "From")!.value)![1]!, s)))
        .sort((a, b) => Number(b.internalDate) - Number(a.internalDate))
        .slice(0, max);
      return this.json(200, found.length ? { messages: found.map(({ id }) => ({ id, threadId: id })), resultSizeEstimate: found.length } : { resultSizeEstimate: 0 });
    }
    const id = /^\/messages\/([^/]+)$/.exec(rest)?.[1];
    const message = id ? mailbox.find((m) => m.id === decodeURIComponent(id)) : undefined;
    if (message) {
      this.fetched.push(`${message.id} ${url.searchParams.get("format")}`);
      return this.json(200, message);
    }
    return this.json(404, { error: { code: 404, message: "Requested entity was not found." } });
  }
}
