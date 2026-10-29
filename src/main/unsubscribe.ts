import { msg } from "../shared/i18n";
import { BrowserWindow, session } from "electron";
import { clickButtonIfShown } from "./adapters/kit/popups";
import { waitForSettledPage } from "./adapters/stepFiller";
import { Cdp } from "./cdp";
import type { Attempt } from "./inboxCleanup";

/**
 * Unsubscribing as an email offers, for the inbox cleanup (inboxCleanup.ts) and `--unsubscribe`:
 * RFC 8058's one-click POST, or the unsubscribe page, opened in a hidden window of its own with
 * no cookies, where it takes no sign-in and at most one confirm button. Neither ever logs or
 * keeps the address, which carries the recipient's token, or what the page says.
 */

/** How long a one-click POST, or an unsubscribe page and its confirm, may take. */
const ONE_CLICK_MS = 20_000;
const PAGE_MS = 60_000;
/** How long after its confirm button a page may take to say it is done. */
const CONFIRMED_MS = 12_000;

/** A page's words for an unsubscribe that went through. */
export const UNSUBSCRIBED = /\b(you('| ha)ve been (successfully )?(unsubscribed|removed)|you('re| are) (now )?unsubscribed|successfully unsubscribed|unsubscribed successfully|(has|have) been (unsubscribed|removed)|no longer receive|unsubscribe (was )?successful|preferences (have been )?(updated|saved))\b/i;
/** The button an unsubscribe page asks to be clicked to confirm it. */
export const CONFIRM_UNSUBSCRIBE = /^(unsubscribe( me| from all( emails)?)?|confirm( unsubscribe)?|yes,? unsubscribe( me)?|opt out|submit)$/i;

/** The browser storage unsubscribe pages open in: in memory, of no site's or profile's, emptied after each page. */
const PARTITION = "unsubscribe";

/**
 * RFC 8058's one-click unsubscribe: a POST of "List-Unsubscribe=One-Click" to the email's https
 * address, without cookies or credentials. A 2xx answer is done; anything else is a failure, tried
 * again by a later cleanup (with a newer email, whose address may not have expired).
 */
export async function oneClickUnsubscribe(href: string, signal: AbortSignal): Promise<Attempt> {
  try {
    const res = await fetch(href, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "List-Unsubscribe=One-Click",
      signal: AbortSignal.any([signal, AbortSignal.timeout(ONE_CLICK_MS)]),
    });
    if (res.ok) return { state: "unsubscribed", how: "one-click" };
    return { state: "failed", why: res.status === 404 || res.status === 410 ? msg("Its unsubscribe link had expired; a newer email's is tried.") : msg("Its sender answered {status}.", { status: String(res.status) }) };
  } catch (err) {
    signal.throwIfAborted();
    return { state: "failed", why: err instanceof Error && err.name === "TimeoutError" ? msg("Its sender couldn't be reached in time.") : msg("Its sender couldn't be reached.") };
  }
}

/** Whether a page shows a password box: it asks to sign in, which the cleanup never does. */
const ASKS_SIGN_IN = `[...document.querySelectorAll("input[type=password]")].some((el) => el.offsetParent !== null)`;

/**
 * Opens an unsubscribe page in a hidden window (`parent`'s) and reads whether it says the
 * unsubscribe went through; where it doesn't, clicks its one confirm button if it shows one and
 * reads it again. A page that asks to sign in is left to the user, and so is one that still
 * doesn't say so after its one click; one that doesn't load is a failure, tried again later. The
 * window may go only to https pages (`allowed`), opens no pop-ups, downloads nothing and is
 * granted no permission, and its storage is emptied once it closes.
 */
export async function pageUnsubscribe(href: string, signal: AbortSignal, options: { parent?: BrowserWindow; allowed?: (url: string) => boolean } = {}): Promise<Attempt> {
  const allowed = options.allowed ?? ((url: string) => url.startsWith("https://"));
  if (!allowed(href)) return { state: "needs-you", why: msg("Its unsubscribe link isn't a secure page. Unsubscribe from one of its emails.") };
  const storage = session.fromPartition(PARTITION);
  const win = new BrowserWindow({
    show: false,
    width: 1100,
    height: 800,
    ...(options.parent ? { parent: options.parent } : {}),
    webPreferences: { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  const contents = win.webContents;
  storage.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  const noDownloads = (event: { preventDefault(): void }) => event.preventDefault();
  storage.on("will-download", noDownloads);
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  const guard = (event: { preventDefault(): void }, url: string) => {
    if (!allowed(url)) event.preventDefault();
  };
  contents.on("will-navigate", guard);
  contents.on("will-redirect", guard);
  contents.on("will-prevent-unload", (event) => event.preventDefault());
  /** The HTTP status of the page's last document: an error one is a failure, never a page to read. */
  let status = 0;
  contents.on("did-navigate", (_event, _url, code) => (status = code));
  const stop = AbortSignal.any([signal, AbortSignal.timeout(PAGE_MS)]);
  const cdp = new Cdp(contents, stop, allowed);
  const says = async () => UNSUBSCRIBED.test(await cdp.evaluate<string>("document.body?.innerText ?? ''"));
  cdp.attach();
  try {
    await cdp.goto(href);
    if (status >= 400) return { state: "failed", why: msg("Its unsubscribe page answered {status}.", { status: String(status) }) };
    if (await says()) return { state: "unsubscribed", how: "page" };
    await waitForSettledPage(cdp, null, 10_000);
    if (await says()) return { state: "unsubscribed", how: "page" };
    if (await cdp.evaluate<boolean>(ASKS_SIGN_IN)) return { state: "needs-you", why: msg("Its unsubscribe page asks you to sign in. Unsubscribe from one of its emails.") };
    if (!(await clickButtonIfShown(cdp, CONFIRM_UNSUBSCRIBE, 5000))) return { state: "needs-you", why: msg("Its unsubscribe page asks for more than one click. Unsubscribe from one of its emails.") };
    // Its answer may be a page of its own or words drawn in place, with no field or button to wait for.
    for (const until = Date.now() + CONFIRMED_MS; Date.now() < until; await cdp.sleep(500)) {
      if (await says().catch(() => false)) return { state: "unsubscribed", how: "page" };
    }
    return { state: "needs-you", why: msg("Its unsubscribe page didn't say it worked. Unsubscribe from one of its emails.") };
  } catch (err) {
    signal.throwIfAborted();
    return { state: "failed", why: stop.aborted ? msg("Its unsubscribe page didn't load in time.") : msg("Its unsubscribe page didn't load.") };
  } finally {
    cdp.detach();
    storage.off("will-download", noDownloads);
    if (!win.isDestroyed()) win.destroy();
    await storage.clearStorageData().catch((err) => console.error("Could not empty the unsubscribe pages' storage", err));
  }
}
