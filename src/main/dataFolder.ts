import { constants, cpSync, existsSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import type { BackendEnvironment } from "./api/config";

/**
 * Where the app keeps its data (userData: the sign-in, profiles, results, the backend's last
 * answer): a folder of its environment's own, so an app built for one backend never reads or
 * rewrites another's. Prod's is the product's name, as Electron would name it; dev's and
 * staging's say which they are. Command-line, --isolated and spool runs of a build share its
 * environment's folder with the app, as they always did.
 *
 * Every build once shared one folder, LEGACY_FOLDER, so a dev build's runs and the prod app
 * signed in there each rewrote the other's last answer from the backend, and the app sat on
 * "Checking your account". An environment's first start copies that folder into its own where
 * the data is the environment's: always for dev (the folder of a computer that ran dev builds is
 * the developer's), and for staging or prod only where that environment alone was signed in
 * there (a customer's). The shared folder is left as it was.
 */

/** The folder every build used before each environment had its own. */
export const LEGACY_FOLDER = "prequal-checker";

/** What a copy leaves out: a running process's presence in the folder, and the caches Chromium makes again. */
const NOT_COPIED = new Set([
  "SingletonLock",
  "SingletonSocket",
  "SingletonCookie",
  "lockfile",
  "DevToolsActivePort",
  "background-runner.json",
  "Cache",
  "Code Cache",
  "GPUCache",
  "GPUPersistentCache",
  "DawnGraphiteCache",
  "DawnWebGPUCache",
  "GraphiteDawnCache",
  "ShaderCache",
  "GrShaderCache",
]);

/** The folder's name for `environment`'s app; a bundle that names no environment (a test's) is a development build's. */
export function dataFolderName(product: string, environment: BackendEnvironment | null): string {
  return environment === "prod" ? product : environment === "staging" ? `${product} Staging` : `${product} Dev`;
}

/** The user pools a folder has a sign-in for, by auth.json's (plaintext) keys; none where it has no readable one. */
export function signedInPools(folder: string): string[] {
  try {
    const parsed = JSON.parse(readFileSync(path.join(folder, "auth.json"), "utf8")) as { pools?: unknown };
    return parsed.pools && typeof parsed.pools === "object" ? Object.keys(parsed.pools) : [];
  } catch {
    return [];
  }
}

/** Whether the shared folder's data, signed in to `pools`, is `environment`'s, whose user pool is `pool`. */
export function legacyIsFor(environment: BackendEnvironment | null, pool: string | null, pools: readonly string[]): boolean {
  if (environment === "staging" || environment === "prod") return pool !== null && pools.length === 1 && pools[0] === pool;
  return true;
}

/**
 * The data folder in `appData` of the app built for `environment` (user pool `pool`): its own,
 * copied once from the shared one where that is its data. A copy that fails (a full disk) is
 * removed, and the shared folder is used where it is for this start; the next one tries again.
 */
export function openDataFolder(appData: string, product: string, environment: BackendEnvironment | null, pool: string | null, log: (line: string) => void = console.log): string {
  const folder = path.join(appData, dataFolderName(product, environment));
  const legacy = path.join(appData, LEGACY_FOLDER);
  if (existsSync(folder) || !existsSync(legacy) || !legacyIsFor(environment, pool, signedInPools(legacy))) return folder;
  try {
    copyFolder(legacy, folder);
    log(`DATA copied ${legacy} to ${folder}`);
    return folder;
  } catch (err) {
    log(`DATA couldn't copy ${legacy} to ${folder}, so it is used where it is: ${err instanceof Error ? err.message : String(err)}`);
    return legacy;
  }
}

/**
 * Copies `from` to `to` whole or not at all: into a folder beside it first (each file cloned where
 * the disk can, so it takes no time or room), then renamed. Two processes starting at once each
 * copy, and the one renamed second takes the first's. A copy a process left half done is removed.
 */
function copyFolder(from: string, to: string): void {
  const parent = path.dirname(to);
  const prefix = `${path.basename(to)}.copying-`;
  for (const name of readdirSync(parent)) {
    if (name.startsWith(prefix) && !alive(Number(name.slice(prefix.length)))) rmSync(path.join(parent, name), { recursive: true, force: true });
  }
  const temp = path.join(parent, `${prefix}${process.pid}`);
  try {
    cpSync(from, temp, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE, filter: (source) => !NOT_COPIED.has(path.basename(source)) });
    renameSync(temp, to);
  } catch (err) {
    rmSync(temp, { recursive: true, force: true });
    if (existsSync(to)) return;
    throw err;
  }
}

/** Whether process `pid` is running. */
function alive(pid: number): boolean {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // There, but another user's.
    return (err as { code?: unknown }).code === "EPERM";
  }
}
