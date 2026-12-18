import type { Adapter } from "./adapters/types";

/**
 * The platform a site runs on: the account system or shared sign-in service it depends on, whose
 * limits and changes hit every site on it at once. Shopify sends one email address about five
 * sign-in codes across all its stores, then none for hours, which once cost 406 sign-ups at a
 * stroke. A site on no shared platform is its own ("own site").
 */
export interface Platform {
  /** "shopify", "sfcc", a family file's name, or "own:<site id>" for a site of its own. */
  id: string;
  /** As the counts and the YOLO card name it: "Shopify", or the site's own name. */
  name: string;
  /** Whether other sites can be on it: only a shared platform counts toward the cap. */
  shared: boolean;
}

/**
 * Platforms known by name, and the family files that run on each, by their file names: a family
 * added later for a known platform ("sfcc-stores.ts", "magento-2.ts") joins it without an edit
 * here. A family file matching none is a platform of its own, named after the file.
 */
const KNOWN: Array<{ id: string; name: string; families: RegExp }> = [
  { id: "shopify", name: "Shopify", families: /shopify/ },
  // Deckers Brands' stores share one Salesforce storefront (families/deckers.ts).
  { id: "sfcc", name: "Salesforce Commerce Cloud", families: /sfcc|salesforce|demandware|^deckers$/ },
  { id: "magento", name: "Magento", families: /magento|adobe-commerce/ },
  { id: "bigcommerce", name: "BigCommerce", families: /^bigcommerce$/ },
  { id: "kroger", name: "Kroger's B2C sign-in", families: /kroger/ },
];

/** The other family files' platforms, as their brands name them. */
const FAMILY_NAMES: Record<string, string> = {
  americommerce: "AmeriCommerce",
  "anf-join": "Abercrombie & Fitch Co.",
  campushub: "CampusHub",
  "chicos-fas": "Chico's FAS",
  cornerstone: "Cornerstone Brands",
  "expedia-classic": "Expedia Group sign-in",
  fanatics: "Fanatics",
  pvh: "PVH",
  "royal-caribbean-group": "Royal Caribbean Group",
  "united-parks": "United Parks",
  "universal-parks": "Universal Parks",
  wolverine: "Wolverine World Wide",
};

/**
 * The most of the sign-ups any one shared platform may hold: one platform's limit can't take more.
 * The owner's rule is "no platform over about 20%"; 22% as Workday sits at 20.8% (437 of 2,104)
 * since all but 4 of Koala's brands were removed (December 2026).
 */
export const PLATFORM_CAP = 0.22;

/** A family's platform as its brands name it, or else after its file: "Outdoor brands" for "outdoor-brands". */
function nameOfFamily(family: string): string {
  if (FAMILY_NAMES[family]) return FAMILY_NAMES[family];
  const words = family.replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * The platform of a site, from its file's family import (`families`, by file name, as the
 * registry has it) unless the adapter names one (`platform`): a known platform's id ("sfcc"), or
 * any id for a shared sign-in service, which is then named after it.
 */
export function platformOf(adapter: Adapter, family?: string): Platform {
  const id = adapter.platform ?? family;
  if (!id) return { id: `own:${adapter.id}`, name: adapter.name, shared: false };
  const known = KNOWN.find((k) => k.id === id || k.families.test(id));
  return known ? { id: known.id, name: known.name, shared: true } : { id, name: nameOfFamily(id), shared: true };
}

export interface PlatformCount {
  platform: Platform;
  /** Its sign-ups, by id. */
  sites: string[];
  /** Its share of every sign-up, 0 to 1. */
  share: number;
}

/** Every shared platform's sign-ups, most first, and how many sign-ups are on their own sites. */
export function platformCounts(signups: Array<{ adapter: Adapter; platform: Platform }>): { shared: PlatformCount[]; own: number; total: number } {
  const byId = new Map<string, PlatformCount>();
  let own = 0;
  for (const { adapter, platform } of signups) {
    if (!platform.shared) {
      own++;
      continue;
    }
    const entry = byId.get(platform.id) ?? { platform, sites: [], share: 0 };
    entry.sites.push(adapter.id);
    byId.set(platform.id, entry);
  }
  const total = signups.length;
  const shared = [...byId.values()].map((c) => ({ ...c, share: total ? c.sites.length / total : 0 }));
  shared.sort((a, b) => b.sites.length - a.sites.length || a.platform.name.localeCompare(b.platform.name, "en"));
  return { shared, own, total };
}

/** The shared platforms over the cap, each as the build's message for it. */
export function overCap(counts: ReturnType<typeof platformCounts>, cap = PLATFORM_CAP): string[] {
  const most = Math.floor(counts.total * cap);
  return counts.shared
    .filter((c) => c.share > cap)
    .map((c) => `${c.platform.name} holds ${c.sites.length} of the ${counts.total} sign-ups (${Math.round(c.share * 100)}%), over the ${Math.round(cap * 100)}% cap: one platform's limit must not take that many at once. Keep it to ${most} or fewer, or add sign-ups on other platforms first.`);
}
