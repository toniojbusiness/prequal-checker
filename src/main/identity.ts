import { app } from "electron";
import path from "node:path";
import { build, productName } from "../../package.json";

/** The name the user sees: window title, menus, notifications, the installed app. */
export const PRODUCT_NAME = productName;

/** The app id (package.json's build.appId): Windows' notifications and Start menu shortcut go by it. */
export const APP_ID = build.appId;

/**
 * The name the app had before it was OneProfile, which its stored data still goes by. Electron
 * names the userData folder after the app (its productName), and on macOS the Keychain key
 * safeStorage encrypts with ("<name> Safe Storage"), from the name the app has once main.ts's
 * first pass is over. Both stay on this name, so the renamed app opens the same encrypted
 * profiles, Gmail tokens, ledgers and installation id, and command-line, --isolated and spool runs
 * share them with it as before.
 */
export const STORAGE_NAME = "prequal-checker";

// main.ts imports this right after startup.ts, so every userData path it takes is this folder's.
// --snapshot and --isolated set their own later, as before.
app.setPath("userData", path.join(app.getPath("appData"), STORAGE_NAME));
app.setName(STORAGE_NAME);
// Electron has taken the Keychain key's name by the time the app is ready: from then on the app
// goes by its product name, as its menus do.
void app.whenReady().then(() => app.setName(PRODUCT_NAME));
