import { readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { adoptSite } from "./adapters";
import type { Adapter } from "./adapters/types";

/** A checkout's built registry (dist/sites.js, from src/main/sites.generated.ts), as build.mjs writes it. */
interface Registry {
  siteFiles: Array<[file: string, adapter: Adapter]>;
  siteFamilies: Record<string, string>;
}

/** Each checkout's registry last loaded, by its file, with the size and time it was loaded at. */
const loaded = new Map<string, { stamp: string; registry: Registry }>();

/**
 * Site `id` from the build of another checkout of this app (`checkout`, an absolute path): its
 * dist/sites.js, which its `node build.mjs` writes, holding every site of that checkout. For a spool
 * runner (spool.ts), which runs master's app, so that a builder's new site runs through it before it
 * is on master. Only read, and only a file of this user's, in their home folder, that no one else
 * may write; loaded again once that build changes. The site runs on this app's own engine (stepFiller,
 * guards) with its own file's kit helpers.
 */
export function siteFrom(checkout: string, id: string): Adapter {
  if (!path.isAbsolute(checkout)) throw new Error(`The job's sites folder must be an absolute path, not "${checkout}"`);
  const file = realpathSync(path.join(checkout, "dist", "sites.js"));
  const home = realpathSync(homedir());
  if (!file.startsWith(`${home}${path.sep}`)) throw new Error(`${file} is outside the home folder`);
  // Windows has no owner or mode bits in a stat (uid 0, mode 0o666): there the user's own profile
  // folder, which other users can't write to by default, is the check.
  for (const at of process.platform === "win32" ? [] : [file, path.dirname(file)]) {
    const stat = statSync(at);
    if (stat.uid !== process.getuid?.()) throw new Error(`${at} isn't this user's`);
    if (stat.mode & 0o022) throw new Error(`${at} can be written by other users`);
  }
  const stat = statSync(file);
  const stamp = `${stat.size}:${stat.mtimeMs}`;
  let entry = loaded.get(file);
  if (entry?.stamp !== stamp) {
    const module = { exports: {} as Partial<Registry> };
    // Its own copy of what it bundles; `require` only for Electron and Node's own modules.
    new Function("module", "exports", "require", readFileSync(file, "utf8"))(module, module.exports, require);
    const { siteFiles, siteFamilies } = module.exports;
    if (!Array.isArray(siteFiles) || !siteFamilies) throw new Error(`${file} isn't a site registry: rebuild that checkout with node build.mjs`);
    entry = { stamp, registry: { siteFiles, siteFamilies } };
    loaded.set(file, entry);
    for (const [name, adapter] of siteFiles) adoptSite(adapter, siteFamilies[name]);
  }
  const found = entry.registry.siteFiles.find(([, adapter]) => adapter.id === id);
  if (!found) throw new Error(`The build in ${checkout} has no site "${id}": add its file and run node build.mjs there`);
  return found[1];
}
