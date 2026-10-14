import { platformOf, type Platform } from "../platforms";
import { siteFamilies, siteFiles } from "../sites.generated";
import type { Adapter } from "./types";

/** A registry of sites, as scripts/sites.mjs writes it (sites.generated.ts) and a catalog's script exports it (catalog.ts). */
export interface SiteRegistry {
  /** Every site file and its adapter, by file name ("chase.ts"). */
  siteFiles: Array<[file: string, adapter: Adapter]>;
  /** The family file each site file imports, by file name: the platform it runs on. */
  siteFamilies: Record<string, string>;
}

/**
 * Every site the app runs, prequalifications first, then sign-ups, each alphabetical by name. An
 * internal build's are its own, the generated registry of src/main/sites/ (docs/adding-a-site.md);
 * a customer build has none until the backend's signed catalog is loaded (useSites, from
 * api/sitesService.ts), and none again once the catalog may no longer be used. Replaced whole,
 * never changed in place: read it again rather than keeping it.
 */
export let adapters: readonly Adapter[] = sorted(siteFiles);

/** The family file of each site of `adapters`, by file name. */
let families: Record<string, string> = siteFamilies;

/** Runs `registry`'s sites from now on, in place of those before: a run going on keeps its own site. */
export function useSites(registry: SiteRegistry): void {
  adapters = sorted(registry.siteFiles);
  families = registry.siteFamilies;
}

function sorted(files: SiteRegistry["siteFiles"]): readonly Adapter[] {
  return files.map(([, adapter]) => adapter).sort((a, b) => kindOrder(a) - kindOrder(b) || a.name.localeCompare(b.name, "en") || a.id.localeCompare(b.id, "en"));
}

function kindOrder(adapter: Adapter): number {
  return adapter.kind === "signup" ? 1 : 0;
}

export function findAdapter(id: string): Adapter {
  const adapter = adapters.find((a) => a.id === id);
  if (!adapter) throw new Error(`Unknown site "${id}"`);
  return adapter;
}

/** The family file of each site loaded from another checkout's build (siteBundles.ts), whose registry isn't this one. */
const loadedFamilies = new WeakMap<Adapter, string | undefined>();

/** Takes in a site from another checkout's build, with the family file its registry has for it. */
export function adoptSite(adapter: Adapter, family: string | undefined): void {
  loadedFamilies.set(adapter, family);
}

/** The platform a site runs on: its own `platform`, its file's family import, or its own site (platforms.ts). */
export function sitePlatform(adapter: Adapter): Platform {
  return platformOf(adapter, loadedFamilies.has(adapter) ? loadedFamilies.get(adapter) : families[`${adapter.id}.ts`]);
}

export function isAllowedUrl(adapter: Pick<Adapter, "allowedDomains">, url: string): boolean {
  let host: string;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    host = parsed.hostname;
  } catch {
    return false;
  }
  return adapter.allowedDomains.some((domain) => host === domain || host.endsWith(`.${domain}`));
}
