import { app, BrowserWindow, ipcMain, type IpcMainInvokeEvent } from "electron";
import { execFile } from "node:child_process";
import path from "node:path";
import { language, msg } from "../shared/i18n";
import type { KeychainView } from "../shared/types";
import { PRODUCT_NAME, STORAGE_NAME } from "./identity";
import type { KeychainAnswer } from "./keychain";
import { followTheme, windowBackground } from "./theme";

/**
 * The Keychain screen (keychain.ts): a Mac's window of its own before the app opens, while the
 * Keychain helper hasn't given the key to the saved data, which nothing of the app can open
 * without. It says what macOS will ask before it asks (Continue), and after a Deny the steps to
 * let OneProfile Keychain read the key, with Try again, which asks again without a restart.
 * Nothing else of the app runs meanwhile: its IPC is this page's three channels. Closing it quits.
 */

/** Where the item is, as Keychain Access lists it: safeStorage's name (identity.ts). */
const ITEM = `${STORAGE_NAME} Safe Storage`;

/** What a problem other than a Deny says, by what the helper answered. */
function problemText(answer: Exclude<KeychainAnswer, { key: Buffer }>): string {
  if (answer.problem === "refused") return msg("This copy of {app} isn't signed as {app}'s own downloads are, so OneProfile Keychain won't give it the key. Download {app} again and open the new copy.", { app: PRODUCT_NAME });
  if (/-25307\b/.test(answer.detail)) return msg("macOS has no keychain set up for this account to keep the key in. Open Keychain Access to see the keychains this Mac has, then try again.");
  return msg("macOS couldn't read the key ({@detail}). Try again; if it keeps happening, restart the Mac and open {app} again.", { detail: answer.detail || msg("no reason given"), app: PRODUCT_NAME });
}

function viewOf(answer: Exclude<KeychainAnswer, { key: Buffer }>, helper: string): KeychainView {
  const step = answer.problem === "ask" || answer.problem === "denied" ? answer.problem : "problem";
  return { step, item: ITEM, helper: path.basename(helper), folder: `${path.dirname(helper)}/`, detail: step === "problem" ? problemText(answer) : null };
}

export interface KeychainScreenOptions {
  /** The Keychain helper (keychain.ts' helperOf). */
  helper: string;
  /** Its silent answer, which wasn't the key. */
  first: Exclude<KeychainAnswer, { key: Buffer }>;
  /** Asks it again, letting macOS ask the user. */
  ask(): Promise<KeychainAnswer>;
  /** The page and its preload, as main.ts builds them. */
  page: string;
  preload: string;
  log(line: string): void;
}

/** The screen showing, to bring to the front at a second launch (main.ts' second-instance). */
let shown: BrowserWindow | null = null;

export function focusKeychainScreen(): boolean {
  if (!shown || shown.isDestroyed()) return false;
  if (shown.isMinimized()) shown.restore();
  shown.show();
  app.focus({ steal: true });
  return true;
}

/**
 * Shows the Keychain screen until the helper gives the key: then `key`, and `close` to call once
 * the app's own window is up (the app quits when its last window closes). The user closing it ends
 * the app: null.
 */
export function keychainScreen(options: KeychainScreenOptions): Promise<{ key: Buffer; close(): void } | null> {
  const { helper, log } = options;
  let view = viewOf(options.first, helper);
  log(`KEYCHAIN ${options.first.problem}${options.first.detail ? `: ${options.first.detail}` : ""}`);
  const window = new BrowserWindow({
    width: 680,
    height: 780,
    minWidth: 520,
    minHeight: 600,
    title: PRODUCT_NAME,
    backgroundColor: windowBackground(),
    show: false,
    webPreferences: { preload: options.preload, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  shown = window;
  followTheme(window);
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.once("ready-to-show", () => window.show());

  return new Promise((resolve) => {
    let settled = false;
    const own = (event: IpcMainInvokeEvent) => event.sender === window.webContents && event.senderFrame?.parent === null;
    const send = () => {
      if (!window.isDestroyed()) window.webContents.send("keychain:view", view);
    };
    const finish = (result: { key: Buffer; close(): void } | null) => {
      if (settled) return;
      settled = true;
      for (const channel of ["keychain:view", "keychain:ask", "keychain:open-access"]) ipcMain.removeHandler(channel);
      resolve(result);
    };

    ipcMain.handle("keychain:view", (event) => (own(event) ? view : null));
    ipcMain.handle("keychain:ask", async (event) => {
      if (!own(event) || view.step === "asking") return view;
      view = { ...view, step: "asking", detail: null };
      send();
      const answer = await options.ask();
      if ("key" in answer) {
        log("KEYCHAIN read");
        finish({
          key: answer.key,
          close: () => {
            shown = null;
            if (!window.isDestroyed()) window.destroy();
          },
        });
        return view;
      }
      log(`KEYCHAIN ${answer.problem}${answer.detail ? `: ${answer.detail}` : ""}`);
      // A wait that ended in "ask" (only a silent read says it) is a Deny all the same.
      view = viewOf(answer.problem === "ask" ? { problem: "denied", detail: answer.detail } : answer, helper);
      send();
      return view;
    });
    ipcMain.handle("keychain:open-access", (event) => {
      if (!own(event)) return;
      // By its id: Keychain Access left Utilities in macOS 15.
      execFile("/usr/bin/open", ["-b", "com.apple.keychainaccess"], (err) => {
        if (err) log(`KEYCHAIN Keychain Access didn't open: ${err.message}`);
      });
    });
    window.on("closed", () => {
      if (shown === window) shown = null;
      finish(null);
    });
    // In the app's language, which the page reads from its address.
    void window.loadFile(options.page, { query: { language: language() } });
  });
}
