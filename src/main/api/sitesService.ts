import type { ApiClient } from "./apiClient";
import { backendNeeded } from "./backendNeeded";
import type { SiteCatalog } from "./contract";

/**
 * The site catalog the backend serves to a device holding the session (docs/api-contract.md,
 * Phase 6): its version, where to download it for a short while, and its signature, which the app
 * checks against the public key it ships with before it loads a single site from it.
 */
export class SitesService {
  constructor(private readonly api: ApiClient | null) {}

  async catalog(): Promise<SiteCatalog> {
    return backendNeeded(this.api).get("/sites");
  }
}
