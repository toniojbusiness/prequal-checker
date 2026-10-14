import type { ApiClient } from "./apiClient";
import { backendNeeded } from "./backendNeeded";
import type { Lease } from "./contract";

/**
 * The account's one session at a time (docs/api-contract.md, Phase 5): a lease this installation
 * takes when the app starts and renews while it runs. Held by another computer, taking it fails
 * with 409 session_in_use, which says which one.
 */
export class SessionService {
  constructor(private readonly api: ApiClient | null) {}

  /** Takes the session, or with `sessionId` (the lease's own), renews it. */
  async lease(sessionId?: string): Promise<Lease> {
    return backendNeeded(this.api).post("/sessions/lease", sessionId ? { sessionId } : {});
  }

  /** Gives the session up, as the app quits. */
  async release(): Promise<void> {
    return backendNeeded(this.api).delete("/sessions/lease");
  }
}
