import { platformOf, type Platform } from "../platforms";
import { siteFamilies, siteFiles } from "../sites.generated";
import type { Adapter } from "./types";

/**
 * Every site, from the generated registry of src/main/sites/ (see docs/adding-a-site.md):
 * prequalifications first, then sign-ups, each alphabetical by name.
 */
export const adapters: Adapter[] = siteFiles
  .map(([, adapter]) => adapter)
  .sort((a, b) => kindOrder(a) - kindOrder(b) || a.name.localeCompare(b.name, "en") || a.id.localeCompare(b.id, "en"));

function kindOrder(adapter: Adapter): number {
  return adapter.kind === "signup" ? 1 : 0;
}

export function findAdapter(id: string): Adapter {
  const adapter = adapters.find((a) => a.id === id);
  if (!adapter) throw new Error(`Unknown site "${id}"`);
  return adapter;
}

/** The platform a site runs on: its own `platform`, its file's family import, or its own site (platforms.ts). */
export function sitePlatform(adapter: Adapter): Platform {
  return platformOf(adapter, siteFamilies[`${adapter.id}.ts`]);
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
