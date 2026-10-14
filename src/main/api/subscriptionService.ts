import type { ApiClient, RequestOptions } from "./apiClient";
import type { AuthService } from "./authService";
import { ACCOUNT_STATES, type AccountState, type Me } from "./contract";

/** The account as the backend says it is, or "unknown" while no one is signed in or the backend doesn't say. */
export type Subscription = { status: "unknown" } | { status: AccountState; plan: string | null };

const UNKNOWN: Subscription = { status: "unknown" };

/**
 * The signed-in account's subscription, from GET /me. Only a display of the backend's answer:
 * what the app may do is the backend's to decide, for every request.
 */
export class SubscriptionService {
  constructor(
    private readonly api: ApiClient | null,
    private readonly auth: AuthService,
  ) {}

  async current(request: RequestOptions = {}): Promise<Subscription> {
    if (!this.api || !this.auth.signedIn()) return UNKNOWN;
    const me = await this.api.get<Me | undefined>("/me", request);
    const status: unknown = me?.account?.status;
    if (!(ACCOUNT_STATES as readonly unknown[]).includes(status)) return UNKNOWN;
    const plan: unknown = me?.account?.plan;
    return { status: status as AccountState, plan: typeof plan === "string" ? plan : null };
  }
}
