import type { Adapter } from "./adapters/types";

// A customer build's registry, in place of src/main/sites.generated.ts (build.mjs, PQ_BUILD=customer):
// no site of its own. Its sites come from the backend's signed catalog alone (api/sitesService.ts).

export const siteFiles: Array<[file: string, adapter: Adapter]> = [];

export const siteFamilies: Record<string, string> = {};
