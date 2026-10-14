import { readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { adoptSite, type SiteRegistry } from "./adapters";
import type { Adapter } from "./adapters/types";
import { BUILD } from "./buildMode";
import { registryOf } from "./catalog";

/** Each checkout's registry last loaded, by its file, with the size and time it was loaded at. */
const loaded = new Map<string, { stamp: string; registry: SiteRegistry }>();


/**
 * Why `file`, a checkout's built registry (its real path), isn't to be loaded, or null when it may
 * be: it must be in `home`, the user's home folder, and on macOS it and its folder must be this
 * user's (`uid`) and writable by no one else. Windows has no owner or mode bits in a stat (uid 0,
 * mode 0o666): there the user's own profile folder, which other users can't write to by default,
 * is the check, its drive letter and names in any case.
 */
export function untrusted(
  file: string,
  home: string,
  statOf: (at: string) => { uid: number; mode: number },
  platform = process.platform,
  uid = process.getuid?.(),
): string | null {
  const paths = platform === "win32" ? path.win32 : path.posix;
  const inside = paths.relative(home, file);
  if (!inside || inside === ".." || inside.startsWith(`..${paths.sep}`) || paths.isAbsolute(inside)) return `${file} is outside the home folder`;
  if (platform === "win32") return null;
  for (const at of [file, paths.dirname(file)]) {
    const stat = statOf(at);
    if (stat.uid !== uid) return `${at} isn't this user's`;
    if (stat.mode & 0o022) return `${at} can be written by other users`;
  }
  return null;
}

/**
 * Site `id` from the build of another checkout of this app (`checkout`, an absolute path): its
 * dist/sites.js, which its `node build.mjs` writes, holding every site of that checkout. For a spool
 * runner (spool.ts), which runs master's app, so that a builder's new site runs through it before it
 * is on master. Only read, and only a file of this user's, in their home folder, that no one else
 * may write; loaded again once that build changes. The site runs on this app's own engine (stepFiller,
 * guards) with its own file's kit helpers.
 */
export function siteFrom(checkout: string, id: string): Adapter {
  // A customer build runs the signed catalog's sites alone: never code from a folder.
  if (BUILD === "customer") throw new Error("This build of the app runs only the sites of its signed catalog, not a checkout's");
  if (!path.isAbsolute(checkout)) throw new Error(`The job's sites folder must be an absolute path, not "${checkout}"`);
  const file = realpathSync(path.join(checkout, "dist", "sites.js"));
  const why = untrusted(file, realpathSync(homedir()), statSync);
  if (why) throw new Error(why);
  const stat = statSync(file);
  const stamp = `${stat.size}:${stat.mtimeMs}`;
  let entry = loaded.get(file);
  if (entry?.stamp !== stamp) {
    const registry = registryOf(readFileSync(file, "utf8"), file, "rebuild that checkout with node build.mjs");
    entry = { stamp, registry };
    loaded.set(file, entry);
    for (const [name, adapter] of registry.siteFiles) adoptSite(adapter, registry.siteFamilies[name]);
  }
  const found = entry.registry.siteFiles.find(([, adapter]) => adapter.id === id);
  if (!found) throw new Error(`The build in ${checkout} has no site "${id}": add its file and run node build.mjs there`);
  return found[1];
}
