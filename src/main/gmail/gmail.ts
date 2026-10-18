import { ipcMain, shell, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { cleanPasted, clientIdProblem, clientSecretProblem, gmailGuideUrl } from "../../shared/gmailClient";
import type { GmailStatus } from "../../shared/types";
import { isAllowedUrl } from "../adapters";
import type { Adapter, EmailReader } from "../adapters/types";
import { writeAtomic } from "../files";
import { profileDir, profileId, profileVault, VAULT_UNAVAILABLE } from "../profiles";
import { emailKind, emailText, extractCode, extractLink, fromSender, header, messagesSearch, searchQuery, unsubscribeLink, type EmailKind, type GmailMessage, type UnsubscribeLink } from "./extract";
import { busyReply, pollUntil, unlessBusy, WAIT_MS, waitWords } from "./poll";

/**
 * Gmail access for reading the codes and links sign-ups email (docs/gmail-codes.md): OAuth 2.0
 * for installed apps, through the system browser and a loopback address, with PKCE, for the one
 * read-only scope. The client is the user's own Google Cloud "Desktop app" client. Each profile
 * connects its own Gmail: the client and the refresh token are kept encrypted in the profile's
 * folder like the profile, and a profile added later starts with the client but no token; the
 * access token is kept only in memory, for the profile it was given to. Nothing read from an
 * email is kept or logged: a code is typed, a link opened, and both dropped. The inbox cleanup
 * (inboxCleanup.ts) reads its sites' emails' headers here too, to unsubscribe by them.
 */

const SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const API = "https://gmail.googleapis.com/gmail/v1/users/me";

/** How long a sign-in in the browser may take. */
const SIGN_IN_MS = 5 * 60_000;
/** How far back a run's search reaches: the site sent the email moments before its code step. */
const LOOK_BACK_MS = 3 * 60_000;

interface Stored {
  clientId: string;
  clientSecret: string;
  refreshToken?: string;
  account?: string;
}

/** The profile in use's Gmail access, or that of the profile whose folder is `dir`. */
function storePath(dir = profileDir()): string {
  return path.join(dir, "gmail.bin");
}

/** The saved connection; a damaged one is set aside as not connected, for Connect to make again. */
async function load(file = storePath()): Promise<Stored | null> {
  if (!existsSync(file)) return null;
  const data = await readFile(file);
  try {
    return JSON.parse(profileVault().decrypt(data)) as Stored;
  } catch (err) {
    if ((err as { code?: unknown }).code === VAULT_UNAVAILABLE) throw err;
    console.error("Could not read the Gmail connection; setting it aside", err);
    renameSync(file, `${file}.unreadable-${Date.now()}`);
    return null;
  }
}

/** The client alone, without the account it was connected to. */
function clientOf({ clientId, clientSecret }: Stored): Stored {
  return { clientId, clientSecret };
}

/** Written whole or not at all. */
async function save(stored: Stored, file = storePath()): Promise<void> {
  writeAtomic(file, profileVault().encrypt(JSON.stringify(stored)));
}

/** For a profile added while another is in use (profiles.ts addProfile): the same client, without its account. */
export function copyGmailClient(fromDir: string, toDir: string): void {
  const from = storePath(fromDir);
  if (!existsSync(from)) return;
  const stored = JSON.parse(profileVault().decrypt(readFileSync(from))) as Stored;
  writeAtomic(storePath(toDir), profileVault().encrypt(JSON.stringify(clientOf(stored))));
}

/**
 * For a profile about to be deleted, whose folder is `dir`: revokes its Gmail access with Google.
 * Resolves to why it couldn't, or "" when it could or there was none.
 */
export async function revokeGmailOf(dir: string): Promise<string> {
  try {
    const stored = await load(storePath(dir));
    if (stored?.refreshToken) await revoke(stored.refreshToken, AbortSignal.timeout(10_000));
    return "";
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

/** Each profile's access token, by profile id: another's is never sent. A spool runner reads several profiles' Gmail at once. */
const accessTokens = new Map<string, { token: string; expires: number }>();
let signIn: { cancel(): void } | null = null;
let notify: (status: GmailStatus) => void = () => undefined;

/** Signed out of OneProfile: a Gmail sign-in under way ends, and no profile's access token stays in memory. */
export function forgetGmail(): void {
  signIn?.cancel();
  accessTokens.clear();
}

/** Whether a sign-in is waiting on Google: the profile in use can't change until it ends. */
export function gmailSigningIn(): boolean {
  return !!signIn;
}

export async function gmailStatus(): Promise<GmailStatus> {
  const stored = await load();
  return { clientId: stored?.clientId ?? "", connected: !!stored?.refreshToken, account: stored?.account ?? null, connecting: !!signIn };
}

/** Saves the user's OAuth client. A different client than the connected one disconnects first. */
export async function saveGmailClient(clientId: string, clientSecret: string): Promise<GmailStatus> {
  const id = cleanPasted(clientId);
  const secret = cleanPasted(clientSecret);
  const idProblem = clientIdProblem(id);
  if (idProblem) throw new Error(idProblem);
  const stored = await load();
  const secretProblem = clientSecretProblem(secret, stored?.clientId === id);
  if (secretProblem) throw new Error(secretProblem);
  if (stored?.refreshToken && stored.clientId !== id) await disconnectGmail();
  const kept = stored?.clientId === id ? stored : null;
  await save({ ...kept, clientId: id, clientSecret: secret || kept?.clientSecret || "" });
  return gmailStatus();
}

function base64url(bytes: Buffer): string {
  return bytes.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Google's answer from the token address, or its error in words. */
async function tokenRequest(form: Record<string, string>, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const res = await fetch(TOKEN_URL, { method: "POST", body: new URLSearchParams(form), signal });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const error = new Error(`Google refused the request: ${String(body.error_description ?? body.error ?? res.status)}`);
    (error as Error & { code?: unknown }).code = body.error;
    throw error;
  }
  return body;
}

const PAGE = (message: string) =>
  `<!doctype html><meta charset="utf-8"><title>OneProfile</title><body style="font: 15px -apple-system, system-ui, sans-serif; padding: 48px; color: #1c2129"><p>${message}</p></body>`;

/** Waits for Google to send the browser back to the loopback address with the sign-in's code. */
function awaitRedirect(server: Server, state: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error("Google sign-in took longer than 5 minutes; click Connect to try again")), SIGN_IN_MS);
    const finish = (result: string | Error) => {
      clearTimeout(timer);
      signIn = null;
      server.close();
      server.closeAllConnections();
      if (result instanceof Error) reject(result);
      else resolve(result);
    };
    signIn = { cancel: () => finish(new Error("Gmail sign-in cancelled")) };
    server.on("request", (req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      // Only Google's redirect for this sign-in: the browser also asks for /favicon.ico.
      if (url.pathname !== "/" || url.searchParams.get("state") !== state) {
        res.writeHead(404).end();
        return;
      }
      const code = url.searchParams.get("code");
      const error = url.searchParams.get("error");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      if (code) {
        res.end(PAGE("OneProfile has your Gmail sign-in. You can close this tab and go back to the app."));
        finish(code);
      } else {
        res.end(PAGE("Gmail wasn't connected. You can close this tab and try again from the app."));
        finish(new Error(error === "access_denied" ? "Gmail access wasn't allowed" : `Google sign-in failed (${error ?? "no code"})`));
      }
    });
  });
}

/**
 * Signs in with Google in the system browser: OAuth 2.0 for installed apps, redirecting to a
 * loopback address on a free port, with PKCE and a state check. Asks for gmail.readonly alone and
 * keeps the refresh token, encrypted.
 */
export async function connectGmail(): Promise<GmailStatus> {
  if (signIn) throw new Error("A Gmail sign-in is already open in your browser");
  // Saved to the profile it was started for.
  const file = storePath();
  const profile = profileId();
  const stored = await load(file);
  if (!stored?.clientId || !stored.clientSecret) throw new Error("Save your Google OAuth client ID and secret first");
  const verifier = base64url(randomBytes(32));
  const state = base64url(randomBytes(16));
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const { port } = server.address() as { port: number };
  const redirectUri = `http://127.0.0.1:${port}`;
  const redirected = awaitRedirect(server, state);
  // Awaited below; a sign-in that fails before then is reported by what failed.
  redirected.catch(() => undefined);
  notify(await gmailStatus());
  try {
    const url = new URL(AUTH_URL);
    url.search = new URLSearchParams({
      client_id: stored.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: SCOPE,
      code_challenge: base64url(createHash("sha256").update(verifier).digest()),
      code_challenge_method: "S256",
      state,
      // A refresh token, so later runs need no sign-in; "consent" gives one on every sign-in.
      access_type: "offline",
      prompt: "consent",
    }).toString();
    await shell.openExternal(url.href);
    const code = await redirected;
    const tokens = await tokenRequest({
      code,
      client_id: stored.clientId,
      client_secret: stored.clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      code_verifier: verifier,
    });
    const refreshToken = typeof tokens.refresh_token === "string" ? tokens.refresh_token : "";
    const granted = String(tokens.scope ?? "").split(" ");
    if (!refreshToken || !granted.includes(SCOPE)) {
      if (refreshToken) await revoke(refreshToken).catch(() => undefined);
      throw new Error("Google didn't grant read access to Gmail. Connect again and allow \"View your email messages and settings\".");
    }
    accessTokens.set(profile, { token: String(tokens.access_token), expires: Date.now() + (Number(tokens.expires_in) || 3600) * 1000 });
    const me = await gmail<{ emailAddress?: string }>("/profile");
    await save({ ...stored, refreshToken, account: me.emailAddress }, file);
    return await gmailStatus();
  } finally {
    cancelGmailConnect();
    notify(await gmailStatus());
  }
}

export function cancelGmailConnect(): void {
  signIn?.cancel();
}

async function revoke(token: string, signal?: AbortSignal): Promise<void> {
  const res = await fetch(REVOKE_URL, { method: "POST", body: new URLSearchParams({ token }), signal });
  // An unknown token (already revoked, or expired) needs nothing more.
  if (!res.ok && res.status !== 400) throw new Error(`Google answered ${res.status}`);
}

/** Revokes the refresh token with Google, then forgets it; the client stays saved for reconnecting. */
export async function disconnectGmail(): Promise<GmailStatus> {
  const stored = await load();
  accessTokens.delete(profileId());
  if (!stored?.refreshToken) return gmailStatus();
  let failure: unknown = null;
  await revoke(stored.refreshToken).catch((err) => (failure = err));
  await save(clientOf(stored));
  if (failure) {
    throw new Error(`Disconnected here, but Google couldn't be reached to revoke access (${failure instanceof Error ? failure.message : failure}). Remove the app's access at myaccount.google.com/connections.`);
  }
  return gmailStatus();
}

/** Thrown when Gmail can't be read until the user connects it (again). */
class NotConnected extends Error {}

async function token(signal?: AbortSignal): Promise<string> {
  const profile = profileId();
  const kept = accessTokens.get(profile);
  if (kept && kept.expires > Date.now() + 60_000) return kept.token;
  const file = storePath();
  const stored = await load(file);
  if (!stored?.refreshToken) throw new NotConnected("Gmail isn't connected");
  try {
    const tokens = await tokenRequest({ client_id: stored.clientId, client_secret: stored.clientSecret, refresh_token: stored.refreshToken, grant_type: "refresh_token" }, signal);
    const token = String(tokens.access_token);
    accessTokens.set(profile, { token, expires: Date.now() + (Number(tokens.expires_in) || 3600) * 1000 });
    return token;
  } catch (err) {
    // Revoked by the user, or expired: a client in testing mode gets tokens that last 7 days.
    if ((err as { code?: unknown }).code !== "invalid_grant") throw err;
    await save(clientOf(stored), file);
    notify(await gmailStatus());
    throw new NotConnected("Gmail access has expired or was removed, so connect Gmail again");
  }
}

/**
 * A GET from the Gmail API for the signed-in user, with one retry on an expired token. Gmail
 * saying it is asked too often throws a GmailBusy (poll.ts).
 */
async function gmail<T>(pathAndQuery: string, signal?: AbortSignal, retried = false): Promise<T> {
  const res = await fetch(`${API}${pathAndQuery}`, { headers: { Authorization: `Bearer ${await token(signal)}` }, signal });
  if (res.status === 401 && !retried) {
    accessTokens.delete(profileId());
    return gmail(pathAndQuery, signal, true);
  }
  if (!res.ok) throw busyReply(res.status, await res.text().catch(() => ""), res.headers.get("retry-after")) ?? new Error(`Gmail answered ${res.status}`);
  return (await res.json()) as T;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
  });
}

/**
 * The reader for a run of `adapter` (AdapterContext.email), or undefined for a site without an
 * `emailed` declaration. Each read searches only for messages from the declared senders received
 * since the run started, or the last 3 minutes if that is later, checking each one's sender and
 * time again; reads the newest that holds a code (or link) first, and never one already used.
 * Each read waits `waitMs` (WAIT_MS) at most; with `fromStart`, it searches from `startedAt`
 * however long ago (a sweep at a run's end for an email that came after the site's own wait).
 */
export function gmailReader(adapter: Adapter, run: { signal: AbortSignal; startedAt: number; log(message: string): void; waitMs?: number; fromStart?: boolean }): EmailReader | undefined {
  const declared = adapter.emailed;
  if (!declared) return undefined;
  const used = new Set<string>();
  const what = "link" in declared ? ("link" as const) : ("code" as const);
  return {
    kind: what,
    confirm: "confirm" in declared ? declared.confirm : undefined,
    async read(stop) {
      if (!(await gmailStatus()).connected) return { missing: "Gmail isn't connected, so your email wasn't read." };
      const signal = AbortSignal.any([run.signal, ...(stop ? [stop] : [])]);
      const since = run.fromStart ? run.startedAt : Math.max(run.startedAt, Date.now() - LOOK_BACK_MS);
      const waitMs = run.waitMs ?? WAIT_MS;
      const deadline = Date.now() + waitMs;
      const unread = new Set<string>();
      run.log(run.fromStart
        ? `Looking in Gmail once more for the ${what} ${adapter.name} emailed you`
        : `Waiting up to ${waitWords(waitMs)} for the ${what} ${adapter.name} emails you to reach Gmail. You can enter it in the panel yourself instead.`);
      try {
        const found = await pollUntil(async () => {
          const list = await gmail<{ messages?: Array<{ id: string }> }>(messagesSearch(declared.from, since, 10), signal);
          const fresh: GmailMessage[] = [];
          for (const { id } of list.messages ?? []) {
            if (used.has(id) || unread.has(id)) continue;
            const message = await gmail<GmailMessage>(`/messages/${encodeURIComponent(id)}?format=full`, signal);
            if (Number(message.internalDate) >= since && fromSender(header(message, "From"), declared.from)) fresh.push(message);
            else unread.add(id);
          }
          fresh.sort((a, b) => Number(b.internalDate) - Number(a.internalDate));
          for (const message of fresh) {
            const email = emailText(message);
            const found = "link" in declared ? extractLink(email, declared.link, declared.linkPattern) : extractCode(email, declared.code);
            // Read once: a message without what is wanted is not read again.
            used.add(message.id);
            if (found && ("link" in declared ? isAllowedUrl(adapter, found) : true)) return found;
          }
          return undefined;
        }, deadline, signal, sleep);
        if (found !== undefined) return { found };
      } catch (err) {
        if (run.signal.aborted) throw run.signal.reason;
        if (signal.aborted) return { missing: "" };
        if (err instanceof NotConnected) return { missing: `${err.message}.` };
        return { missing: `Gmail couldn't be read (${err instanceof Error ? err.message : String(err)}).` };
      }
      if (run.signal.aborted) throw run.signal.reason;
      if (signal.aborted) return { missing: "" };
      return { missing: run.fromStart ? `No email from ${adapter.name} with a ${what} has reached your Gmail since the sign-up was sent.` : `No email from ${adapter.name} with a ${what} reached your Gmail in ${waitWords(waitMs)}.` };
    },
  };
}

/**
 * How many messages Gmail has from any of `senders` (addresses or domains) received since `since`
 * (ms), at most 50, spam included, and how many of them welcome the user, send a code or link, or
 * are anything else, by their subject alone (emailKind), and how many Gmail put in spam: for
 * checking that a sign-up's welcome or confirmation email came. Only the subject header and the
 * labels are fetched, and nothing of the subject is kept.
 */
export async function countMessagesFrom(senders: readonly string[], since: number): Promise<{ count: number; kinds: Record<EmailKind, number>; spam: number }> {
  const list = await gmail<{ messages?: Array<{ id: string }> }>(messagesSearch(senders, since, 50));
  const kinds: Record<EmailKind, number> = { welcome: 0, code: 0, other: 0 };
  let spam = 0;
  for (const { id } of list.messages ?? []) {
    const message = await gmail<GmailMessage>(`/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=Subject`);
    kinds[emailKind(header(message, "Subject"))]++;
    if (message.labelIds?.includes("SPAM")) spam++;
  }
  return { count: list.messages?.length ?? 0, kinds, spam };
}

/**
 * The unsubscribe link (unsubscribeLink) of the newest message from any of `senders` received since
 * `since` (ms), spam included, or null when none has one. Nothing else of any message is kept.
 */
export async function newestUnsubscribeLink(senders: readonly string[], since: number): Promise<UnsubscribeLink | null> {
  const list = await gmail<{ messages?: Array<{ id: string }> }>(messagesSearch(senders, since, 10));
  const messages: GmailMessage[] = [];
  for (const { id } of list.messages ?? []) {
    const message = await gmail<GmailMessage>(`/messages/${encodeURIComponent(id)}?format=full`);
    if (Number(message.internalDate) >= since && fromSender(header(message, "From"), senders)) messages.push(message);
  }
  messages.sort((a, b) => Number(b.internalDate) - Number(a.internalDate));
  for (const message of messages) {
    const link = unsubscribeLink(message);
    if (link) return link;
  }
  return null;
}

/** The headers the inbox cleanup reads of an email: never its body, unless it has no https unsubscribe address there (cleanupMessage). */
const CLEANUP_HEADERS = ["From", "Subject", "List-Unsubscribe", "List-Unsubscribe-Post"];

/**
 * For the inbox cleanup (inboxCleanup.ts): the newest messages (at most `max`) from any of
 * `senders` received since `since` (ms), newest first, each one's sender and time checked again,
 * Spam and Trash left out (unsubscribing by a spam email tells its sender the address reads it).
 * Only their labels and CLEANUP_HEADERS are fetched. Gmail saying it is asked too often waits.
 */
export async function cleanupMessages(senders: readonly string[], since: number, max: number, signal: AbortSignal): Promise<GmailMessage[]> {
  const list = await unlessBusy(() => gmail<{ messages?: Array<{ id: string }> }>(`/messages?q=${encodeURIComponent(searchQuery(senders, since))}&maxResults=${max}`, signal), signal, sleep);
  const headers = CLEANUP_HEADERS.map((name) => `&metadataHeaders=${encodeURIComponent(name)}`).join("");
  const messages: GmailMessage[] = [];
  for (const { id } of list.messages ?? []) {
    const message = await unlessBusy(() => gmail<GmailMessage>(`/messages/${encodeURIComponent(id)}?format=metadata${headers}`, signal), signal, sleep);
    if (Number(message.internalDate) >= since && fromSender(header(message, "From"), senders)) messages.push(message);
  }
  return messages.sort((a, b) => Number(b.internalDate) - Number(a.internalDate));
}

/** One whole message, for the inbox cleanup to find the unsubscribe link in its body: read there and dropped. */
export function cleanupMessage(id: string, signal: AbortSignal): Promise<GmailMessage> {
  return unlessBusy(() => gmail<GmailMessage>(`/messages/${encodeURIComponent(id)}?format=full`, signal), signal, sleep);
}

/** The sidebar's Gmail settings, from its own page only (`fromSidebar`); status changes are pushed to it. */
export function registerGmailIpc(fromSidebar: (event: IpcMainInvokeEvent | IpcMainEvent) => void, send: (status: GmailStatus) => void): void {
  notify = send;
  ipcMain.handle("gmail:get", (event) => {
    fromSidebar(event);
    return gmailStatus();
  });
  ipcMain.handle("gmail:save-client", (event, clientId: string, clientSecret: string) => {
    fromSidebar(event);
    return saveGmailClient(String(clientId ?? ""), String(clientSecret ?? ""));
  });
  ipcMain.handle("gmail:connect", (event) => {
    fromSidebar(event);
    return connectGmail();
  });
  ipcMain.on("gmail:cancel-connect", (event) => {
    fromSidebar(event);
    cancelGmailConnect();
  });
  ipcMain.handle("gmail:disconnect", (event) => {
    fromSidebar(event);
    return disconnectGmail();
  });
  // The setup guide's Google pages, by name: no other address opens from the sidebar.
  ipcMain.on("gmail:open-guide-link", (event, name: unknown) => {
    fromSidebar(event);
    const url = gmailGuideUrl(name);
    if (url) void shell.openExternal(url);
  });
}
