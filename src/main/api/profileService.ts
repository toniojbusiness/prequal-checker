import type { ApiClient } from "./apiClient";
import { backendNeeded } from "./backendNeeded";
import type { ProfileClaimed } from "./contract";

/**
 * The plan's limit on people (docs/api-contract.md, Phase 6): a profile is claimed by a fingerprint
 * of its identity the app derives (scrypt, with the account's salt from GET /me), never its name,
 * date of birth or SSN, which stay on the computer.
 */
export class ProfileService {
  constructor(private readonly api: ApiClient | null) {}

  /** Claims the profile whose fingerprint (base64url) is `fingerprint`: 409 profile_limit_reached past the plan's. */
  async claim(fingerprint: string): Promise<ProfileClaimed> {
    return backendNeeded(this.api).post("/profiles/claim", { fingerprint });
  }
}
