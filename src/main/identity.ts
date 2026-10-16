import { app } from "electron";
import path from "node:path";
import { build, productName } from "../../package.json";
import { builtBackend } from "./api/config";
import { dataFolderName, LEGACY_FOLDER, openDataFolder } from "./dataFolder";

/** The name the user sees: window title, menus, notifications, the installed app. */
export const PRODUCT_NAME = productName;

/** The app id (package.json's build.appId): Windows' notifications and Start menu shortcut go by it. */
export const APP_ID = build.appId;

/**
 * The name the app had before it was OneProfile, which its Keychain key still goes by: on macOS
 * safeStorage encrypts with "<name> Safe Storage", from the name the app has once main.ts's first
 * pass is over. It stays on this name, so the renamed app opens the same encrypted profiles, Gmail
 * tokens, ledgers and sign-in, and a dev build's data copied to its own folder (dataFolder.ts)
 * opens there as it did.
 */
export const STORAGE_NAME = LEGACY_FOLDER;

// main.ts imports this right after startup.ts, so every userData path it takes is this folder's:
// the environment's own (dataFolder.ts), made once from the folder every build shared before.
// --snapshot and --isolated set their own later, as before; a snapshot, which never opens the
// real one, copies nothing into it.
const backend = builtBackend();
app.setPath(
  "userData",
  process.argv.includes("--snapshot")
    ? path.join(app.getPath("appData"), dataFolderName(PRODUCT_NAME, backend.environment))
    : openDataFolder(app.getPath("appData"), PRODUCT_NAME, backend.environment, backend.state === "configured" ? backend.userPoolId : null),
);
app.setName(STORAGE_NAME);
// Electron has taken the Keychain key's name by the time the app is ready: from then on the app
// goes by its product name, as its menus do.
void app.whenReady().then(() => app.setName(PRODUCT_NAME));
