import { t, msg } from "../../shared/i18n";
import { ipcMain, shell, type IpcMainEvent, type IpcMainInvokeEvent } from "electron";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, renameSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { cleanPasted, clientIdProblem, clientSecretProblem, gmailGuideUrl } from "../../shared/gmailClient";
import type { GmailConnection, GmailStatus } from "../../shared/types";
import { isAllowedUrl } from "../adapters";
import type { Adapter, EmailReader } from "../adapters/types";
import { writeAtomic } from "../files";
import { loadProfile } from "../profile";
import { activeProfileId, profileDir, profileId, profilesView, profileStore, profileVault, VAULT_UNAVAILABLE, withProfileId } from "../profiles";
import { emailKind, emailText, extractCode, extractLink, fromSender, header, messagesSearch, searchQuery, unsubscribeLink, type EmailKind, type GmailMessage, type UnsubscribeLink } from "./extract";
import { busyReply, pollUntil, unlessBusy, WAIT_MS, waitWords } from "./poll";

/**
 * Gmail access for reading the codes and links sign-ups email (docs/gmail-codes.md): OAuth 2.0
 * for installed apps, through the system browser and a loopback address, with PKCE, for the one
 * read-only scope. The client is the user's own Google Cloud "Desktop app" client, one Google app
 * for all of the account's profiles, each profile's Gmail a test user of it. Each profile connects
 * its own Gmail: the client and the refresh token are kept encrypted in the profile's folder like
 * the profile, and a profile with none saved takes another's client but no token (loadShared); the
 * access token is kept only in memory, for the profile it was given to. The sign-in names the
 * profile's own address, so Google picks that Gmail rather than whichever the browser is signed in
 * to, and the sidebar says where a profile's connected Gmail isn't the address it signs up with.
 * Nothing read from an email is kept or logged: a code is typed, a link opened, and both dropped.
 * The inbox cleanup (inboxCleanup.ts) reads its sites' emails' headers here too, to unsubscribe by
 * them, and Welcome offers (welcomeOffers.ts) its stores' emails, for the discounts they state:
 * only what those say they keep is kept.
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
  /**
   * When Google ended the connection, refusing its refresh token (ISO): `account` is kept, for the
   * sidebar to say whose it was and Reconnect to sign in as it again.
   */
  ended?: string;
  /** The address the profile signs up with that the user said forwards its mail to `account`: not another inbox (gmailForwards). */
  forwards?: string;
}

/** A run's words where the profile's Gmail can't be read: never connected, or ended by Google. */
const NOT_CONNECTED = msg("Gmail isn't connected for this profile, so your email wasn't read. Connect it on the Gmail codes card.");
const ENDED = msg("Google ended this profile's Gmail connection, so your email wasn't read. Google does this 7 days after connecting, for an app in testing mode. Click Reconnect Gmail on the Gmail codes card.");

/**
 * The inbox an address's mail reaches, as a key for comparing two: any case, a "+tag" dropped (Gmail
 * delivers it to the address without), and in gmail.com, which ignores them, its dots.
 */
export function inboxKey(address: string): string {
  const clean = address.trim().toLowerCase();
  const at = clean.lastIndexOf("@");
  if (at < 1) return clean;
  let local = clean.slice(0, at).replace(/\+.*$/, "");
  let domain = clean.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  return `${local}@${domain}`;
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

/** Another profile's saved connection as it is, or null: never set aside from here, as its own profile does (load). */
async function peek(file: string): Promise<Stored | null> {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(profileVault().decrypt(await readFile(file))) as Stored;
  } catch {
    return null;
  }
}

/** The account's profiles other than the one whose connection is `file`, by name, with theirs. */
function otherProfiles(file: string): Array<{ name: string; file: string }> {
  return profilesView().profiles.map(({ id, name }) => ({ name, file: storePath(profileStore(id).dir) })).filter((other) => other.file !== file);
}

/**
 * The profile in use's saved connection. A profile with none saved (made before Gmail was set up,
 * or synced from another computer) takes another of the account's profiles' client, without its
 * connection, as one added later does (copyGmailClient): one Google app serves every profile.
 */
async function loadShared(file = storePath()): Promise<Stored | null> {
  const stored = await load(file);
  if (stored) return stored;
  for (const other of otherProfiles(file)) {
    const theirs = await peek(other.file);
    if (!theirs?.clientId || !theirs.clientSecret) continue;
    await save(clientOf(theirs), file);
    return clientOf(theirs);
  }
  return null;
}

/**
 * The names of the account's other profiles connected to the same Gmail through the same client
 * as `stored` (the connection in `file`): Google ends a Gmail's access to an app all at once, so
 * revoking it for one profile would end theirs too.
 */
async function othersReading(stored: Stored, file: string): Promise<string[]> {
  if (!stored.account) return [];
  const names: string[] = [];
  for (const other of otherProfiles(file)) {
    const theirs = await peek(other.file);
    if (theirs?.refreshToken && theirs.clientId === stored.clientId && theirs.account && inboxKey(theirs.account) === inboxKey(stored.account)) names.push(other.name);
  }
  return names;
}

/** For a profile added while another is in use (profiles.ts addProfile): the same client, without its account. */
export function copyGmailClient(fromDir: string, toDir: string): void {
  const from = storePath(fromDir);
  if (!existsSync(from)) return;
  const stored = JSON.parse(profileVault().decrypt(readFileSync(from))) as Stored;
  writeAtomic(storePath(toDir), profileVault().encrypt(JSON.stringify(clientOf(stored))));
}

/**
 * For a profile about to be deleted, whose folder is `dir`: revokes its Gmail access with Google;
 * with `othersStay`, not where another of the account's profiles, staying, reads the same Gmail
 * through the same app (othersReading). Resolves to why it couldn't, or "" when it could or there
 * was none.
 */
export async function revokeGmailOf(dir: string, othersStay = false): Promise<string> {
  try {
    const file = storePath(dir);
    const stored = await load(file);
    if (stored?.refreshToken && !(othersStay && (await othersReading(stored, file)).length)) await revoke(stored.refreshToken, AbortSignal.timeout(10_000));
    return "";
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

/** Each profile's access token, by profile id: another's is never sent. A spool runner reads several profiles' Gmail at once. */
const accessTokens = new Map<string, { token: string; expires: number }>();
/** The sign-in waiting on Google, and the profile it is for. */
let signIn: { cancel(): void; profile: string } | null = null;
/** Where the sidebar is told its status (registerGmailIpc); none in a process without one. */
let notify: ((status: GmailStatus) => void) | null = null;

/** Signed out of OneProfile: a Gmail sign-in under way ends, and no profile's access token stays in memory. */
export function forgetGmail(): void {
  signIn?.cancel();
  accessTokens.clear();
}

/** Whether a sign-in is waiting on Google: the profile in use can't change until it ends. */
export function gmailSigningIn(): boolean {
  return !!signIn;
}

/** The address the profile in use signs up with, or "" for none saved. */
async function signUpAddress(): Promise<string> {
  return (await loadProfile().catch(() => null))?.email?.trim() ?? "";
}

/** The profile in use's connection: its client, the Gmail connected or that Google ended, and whether that is the address it signs up with. */
export async function gmailConnection(): Promise<GmailConnection> {
  const stored = await loadShared();
  const connected = !!stored?.refreshToken;
  const ended = !connected && !!stored?.ended;
  const account = connected || ended ? stored?.account ?? null : null;
  const address = await signUpAddress();
  const elsewhere = !!account && !!address && inboxKey(address) !== inboxKey(account) && inboxKey(stored?.forwards ?? "") !== inboxKey(address);
  return { clientId: stored?.clientId ?? "", connected, account, ended, address, mismatch: connected && elsewhere };
}

/**
 * The user says the address the profile signs up with forwards its mail to the Gmail connected:
 * it is no longer said to be another inbox, until either changes. Resolves with the sidebar's status.
 */
export async function gmailForwards(): Promise<GmailStatus> {
  const file = storePath();
  const stored = await load(file);
  const address = await signUpAddress();
  if (stored?.refreshToken && address) await save({ ...stored, forwards: address }, file);
  return gmailStatus();
}

/** The profile in use's connection, every profile's where there are several, and whether a sign-in is open. */
export async function gmailStatus(): Promise<GmailStatus> {
  const own = await gmailConnection();
  const { active, profiles } = profilesView();
  const listed = profiles.length < 2 ? [] : await Promise.all(profiles.map(async ({ id, name }) => ({
    id,
    name,
    inUse: id === active,
    connecting: signIn?.profile === id,
    ...(id === active ? own : await withProfileId(id, gmailConnection)),
  })));
  return { ...own, connecting: !!signIn, profiles: listed };
}

/** The sidebar's status, its profile's, whatever profile a run or a sign-in is in. */
function sidebarStatus(): Promise<GmailStatus> {
  return withProfileId(activeProfileId(), gmailStatus);
}

/** Tells the sidebar its status: one profile's connection changed, maybe not its own. */
async function pushStatus(): Promise<void> {
  if (!notify) return;
  notify(await sidebarStatus());
}

/** A profile's connection or address changed (whether its Gmail is that address's, say): the sidebar is told again. */
export function gmailChanged(): Promise<void> {
  return pushStatus().catch((err) => console.error("Could not tell the sidebar Gmail's status", err));
}

/** Saves the user's OAuth client. A different client than the connected one disconnects first. */
export async function saveGmailClient(clientId: string, clientSecret: string): Promise<GmailStatus> {
  const id = cleanPasted(clientId);
  const secret = cleanPasted(clientSecret);
  const idProblem = clientIdProblem(id);
  if (idProblem) throw new Error(idProblem);
  const stored = await loadShared();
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
    const error = new Error(msg("Google refused the request: {problem}", { problem: String(body.error_description ?? body.error ?? res.status) }));
    (error as Error & { code?: unknown }).code = body.error;
    throw error;
  }
  return body;
}

const PAGE = (message: string) =>
  `<!doctype html><meta charset="utf-8"><title>OneProfile</title><body style="font: 15px -apple-system, system-ui, sans-serif; padding: 48px; color: #1c2129"><p>${message}</p></body>`;

/** Waits for Google to send the browser back to the loopback address with the sign-in's code, for profile `profile`. */
function awaitRedirect(server: Server, state: string, profile: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error(msg("Google sign-in took longer than 5 minutes; click Connect to try again"))), SIGN_IN_MS);
    const finish = (result: string | Error) => {
      clearTimeout(timer);
      signIn = null;
      server.close();
      server.closeAllConnections();
      if (result instanceof Error) reject(result);
      else resolve(result);
    };
    signIn = { cancel: () => finish(new Error(msg("Gmail sign-in cancelled"))), profile };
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
        res.end(PAGE(t("OneProfile has your Gmail sign-in. You can close this tab and go back to the app.")));
        finish(code);
      } else {
        res.end(PAGE(t("Gmail wasn't connected. You can close this tab and try again from the app.")));
        finish(new Error(error === "access_denied" ? msg("Gmail access wasn't allowed") : msg("Google sign-in failed ({problem})", { problem: error ?? "no code" })));
      }
    });
  });
}

/**
 * Signs the profile in use in with Google in the system browser (`open`): OAuth 2.0 for installed
 * apps, redirecting to a loopback address on a free port, with PKCE and a state check. Asks for
 * gmail.readonly alone and keeps the refresh token, encrypted. Google is told the profile's own
 * address and asked for its account chooser: a browser signed in to one Google account (the one
 * the Google Cloud project was made with, say) would otherwise connect that one, every profile
 * the same Gmail. Resolves with the sidebar's status.
 */
export async function connectGmail(open: (url: string) => Promise<void> = (url) => shell.openExternal(url)): Promise<GmailStatus> {
  if (signIn) throw new Error(msg("A Gmail sign-in is already open in your browser"));
  // Saved to the profile it was started for.
  const file = storePath();
  const profile = profileId();
  const stored = await loadShared(file);
  if (!stored?.clientId || !stored.clientSecret) throw new Error(msg("Save your Google OAuth client ID and secret first"));
  const hint = (await signUpAddress()) || stored.account || "";
  const verifier = base64url(randomBytes(32));
  const state = base64url(randomBytes(16));
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const { port } = server.address() as { port: number };
  const redirectUri = `http://127.0.0.1:${port}`;
  const redirected = awaitRedirect(server, state, profile);
  // Awaited below; a sign-in that fails before then is reported by what failed.
  redirected.catch(() => undefined);
  await pushStatus();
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
      // The account chooser every time, the profile's own address picked or offered first.
      prompt: "select_account consent",
      ...(hint.includes("@") ? { login_hint: hint } : {}),
    }).toString();
    await open(url.href);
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
      throw new Error(msg("Google didn't grant read access to Gmail. Connect again and allow \"View your email messages and settings\"."));
    }
    accessTokens.set(profile, { token: String(tokens.access_token), expires: Date.now() + (Number(tokens.expires_in) || 3600) * 1000 });
    const me = await gmail<{ emailAddress?: string }>("/profile");
    await save({ clientId: stored.clientId, clientSecret: stored.clientSecret, refreshToken, account: me.emailAddress }, file);
    // The connection it replaced, of another Gmail: revoked, unless another profile reads that one too.
    const replaced = stored.refreshToken && stored.account && me.emailAddress && inboxKey(stored.account) !== inboxKey(me.emailAddress);
    if (replaced && !(await othersReading(stored, file)).length) await revoke(stored.refreshToken!).catch(() => undefined);
    return await sidebarStatus();
  } finally {
    cancelGmailConnect();
    await pushStatus();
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

/**
 * Revokes the refresh token with Google, then forgets it; the client stays saved for reconnecting.
 * Where another profile reads the same Gmail through the same app, it is only forgotten here: Google
 * would end that one's access too (othersReading).
 */
export async function disconnectGmail(): Promise<GmailStatus> {
  const file = storePath();
  const stored = await load(file);
  accessTokens.delete(profileId());
  if (!stored?.refreshToken) {
    // Ended by Google: what is left of it is forgotten.
    if (stored?.ended) await save(clientOf(stored), file);
    return gmailStatus();
  }
  let failure: unknown = null;
  if (!(await othersReading(stored, file)).length) await revoke(stored.refreshToken).catch((err) => (failure = err));
  await save(clientOf(stored), file);
  if (failure) {
    throw new Error(msg("Disconnected here, but Google couldn't be reached to revoke access ({problem}). Remove the app's access at myaccount.google.com/connections.", { problem: failure instanceof Error ? failure.message : String(failure) }));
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
  if (!stored?.refreshToken) throw new NotConnected(stored?.ended ? ENDED : NOT_CONNECTED);
  try {
    const tokens = await tokenRequest({ client_id: stored.clientId, client_secret: stored.clientSecret, refresh_token: stored.refreshToken, grant_type: "refresh_token" }, signal);
    const token = String(tokens.access_token);
    accessTokens.set(profile, { token, expires: Date.now() + (Number(tokens.expires_in) || 3600) * 1000 });
    return token;
  } catch (err) {
    // Revoked by the user, or expired: a client in testing mode gets tokens that last 7 days.
    if ((err as { code?: unknown }).code !== "invalid_grant") throw err;
    await save({ ...clientOf(stored), account: stored.account, ended: new Date().toISOString() }, file);
    await gmailChanged();
    throw new NotConnected(ENDED);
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
      const connection = await gmailConnection();
      if (!connection.connected) return { missing: connection.ended ? ENDED : NOT_CONNECTED };
      const signal = AbortSignal.any([run.signal, ...(stop ? [stop] : [])]);
      const since = run.fromStart ? run.startedAt : Math.max(run.startedAt, Date.now() - LOOK_BACK_MS);
      const waitMs = run.waitMs ?? WAIT_MS;
      const deadline = Date.now() + waitMs;
      const unread = new Set<string>();
      run.log(run.fromStart
        ? what === "link" ? msg("Looking in Gmail once more for the link {site} emailed you", { site: adapter.name }) : msg("Looking in Gmail once more for the code {site} emailed you", { site: adapter.name })
        : what === "link" ? msg("Waiting up to {@wait} for the link {site} emails you to reach Gmail. You can enter it in the panel yourself instead.", { wait: waitWords(waitMs), site: adapter.name })
        : msg("Waiting up to {@wait} for the code {site} emails you to reach Gmail. You can enter it in the panel yourself instead.", { wait: waitWords(waitMs), site: adapter.name }));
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
        if (err instanceof NotConnected) return { missing: err.message };
        return { missing: msg("Gmail couldn't be read ({problem}).", { problem: err instanceof Error ? err.message : String(err) }) };
      }
      if (run.signal.aborted) throw run.signal.reason;
      if (signal.aborted) return { missing: "" };
      // Not "No email from": its platform isn't taken to have sent none (codeQuota.ts), nor is it looked for again.
      const site = adapter.name;
      if (connection.mismatch) {
        return { missing: what === "link"
          ? msg("No link from {site} reached this profile's Gmail. The connected Gmail isn't the address this profile signs up with, so the site's email went to another inbox. Connect this profile's own Gmail on the Gmail codes card.", { site })
          : msg("No code from {site} reached this profile's Gmail. The connected Gmail isn't the address this profile signs up with, so the site's email went to another inbox. Connect this profile's own Gmail on the Gmail codes card.", { site }) };
      }
      if (run.fromStart) return { missing: what === "link" ? msg("No email from {site} with a link has reached your Gmail since the sign-up was sent.", { site }) : msg("No email from {site} with a code has reached your Gmail since the sign-up was sent.", { site }) };
      return { missing: what === "link" ? msg("No email from {site} with a link reached your Gmail in {@wait}.", { site, wait: waitWords(waitMs) }) : msg("No email from {site} with a code reached your Gmail in {@wait}.", { site, wait: waitWords(waitMs) }) };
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

/** The most of a store's messages listed for Welcome offers: Gmail lists the newest first, and the first to come are wanted. */
const WELCOME_LISTED = 100;

/**
 * For Welcome offers (welcomeOffers.ts): the first messages (at most `max`) to come from any of
 * `senders` from `since` until `until` (ms), in the order they came, each one's sender and time
 * checked again, Spam and Trash left out. Only their labels, From and Subject are fetched: the
 * caller reads the text of those whose subject may hold an offer (wholeMessage).
 */
export async function welcomeMessages(senders: readonly string[], since: number, until: number, max: number, signal: AbortSignal): Promise<GmailMessage[]> {
  const query = `${searchQuery(senders, since)} before:${Math.ceil(until / 1000)}`;
  const list = await unlessBusy(() => gmail<{ messages?: Array<{ id: string }> }>(`/messages?q=${encodeURIComponent(query)}&maxResults=${WELCOME_LISTED}`, signal), signal, sleep);
  const messages: GmailMessage[] = [];
  for (const { id } of (list.messages ?? []).slice(-max)) {
    const message = await unlessBusy(() => gmail<GmailMessage>(`/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`, signal), signal, sleep);
    const at = Number(message.internalDate);
    if (at >= since && at < until && fromSender(header(message, "From"), senders)) messages.push(message);
  }
  return messages.sort((a, b) => Number(a.internalDate) - Number(b.internalDate));
}

/** One whole message, for the inbox cleanup to find the unsubscribe link in its body, or Welcome offers the discount it states: read there and dropped. */
export function wholeMessage(id: string, signal: AbortSignal): Promise<GmailMessage> {
  return unlessBusy(() => gmail<GmailMessage>(`/messages/${encodeURIComponent(id)}?format=full`, signal), signal, sleep);
}

/** Where status changes are pushed: the sidebar's status, whichever profile's connection changed. */
export function onGmailStatus(send: ((status: GmailStatus) => void) | null): void {
  notify = send;
}

/** The sidebar's Gmail settings, from its own page only (`fromSidebar`); status changes are pushed to it. */
export function registerGmailIpc(fromSidebar: (event: IpcMainInvokeEvent | IpcMainEvent) => void, send: (status: GmailStatus) => void): void {
  onGmailStatus(send);
  ipcMain.handle("gmail:get", (event) => {
    fromSidebar(event);
    return gmailStatus();
  });
  ipcMain.handle("gmail:save-client", (event, clientId: string, clientSecret: string) => {
    fromSidebar(event);
    return saveGmailClient(String(clientId ?? ""), String(clientSecret ?? ""));
  });
  ipcMain.handle("gmail:connect", (event, profile: unknown) => {
    fromSidebar(event);
    // Another of the account's profiles, from the card's list of them: signed in in its own profile.
    return typeof profile === "string" && profile !== activeProfileId() ? withProfileId(profile, () => connectGmail()) : connectGmail();
  });
  ipcMain.on("gmail:cancel-connect", (event) => {
    fromSidebar(event);
    cancelGmailConnect();
  });
  ipcMain.handle("gmail:forwards", (event) => {
    fromSidebar(event);
    return gmailForwards();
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
