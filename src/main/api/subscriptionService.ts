import type { PlanView } from "../../shared/types";
import type { ApiClient, RequestOptions } from "./apiClient";
import type { AuthService } from "./authService";
import { ACCOUNT_STATES, type Me, PLANS } from "./contract";

/** No answer to show: signed out, offline, or a backend that doesn't say. */
export const UNKNOWN_PLAN: PlanView = { state: "unknown", plan: null, allowed: false, reason: null, trialEndsAt: null, periodEnd: null };

/**
 * The signed-in account's plan and state, from GET /me. Only a display of the backend's answer:
 * what the app may do is the backend's to decide, for every request, and nothing in the app waits
 * on it yet.
 */
export class SubscriptionService {
  constructor(
    private readonly api: ApiClient | null,
    private readonly auth: Pick<AuthService, "signedIn">,
    private readonly now: () => number = Date.now,
  ) {}

  /** The account as GET /me says it now; "unknown" signed out, or where the answer doesn't say. A request that fails rejects. */
  async current(request: RequestOptions = {}): Promise<PlanView> {
    if (!this.api || !this.auth.signedIn()) return UNKNOWN_PLAN;
    const me = await this.api.get<Me | undefined>("/me", request);
    const answered = this.now();
    const account: Partial<NonNullable<Me["account"]>> | undefined = me?.account;
    if (!account || !(ACCOUNT_STATES as readonly unknown[]).includes(account.state)) return UNKNOWN_PLAN;
    const remaining: unknown = account.trial?.remainingSeconds;
    const periodEnd: unknown = account.subscription?.currentPeriodEnd;
    const reason: unknown = account.access?.reason;
    return {
      state: account.state as PlanView["state"],
      plan: (PLANS as readonly unknown[]).includes(account.plan) ? (account.plan as PlanView["plan"]) : null,
      allowed: account.access?.allowed === true,
      reason: typeof reason === "string" ? reason : null,
      trialEndsAt: typeof remaining === "number" && Number.isFinite(remaining) && remaining >= 0 ? answered + remaining * 1000 : null,
      periodEnd: typeof periodEnd === "string" && !Number.isNaN(Date.parse(periodEnd)) ? periodEnd : null,
    };
  }
}
