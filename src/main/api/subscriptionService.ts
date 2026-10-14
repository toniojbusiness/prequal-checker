import type { PlanView } from "../../shared/types";
import type { ApiClient, RequestOptions } from "./apiClient";
import type { AuthService } from "./authService";
import { ACCOUNT_STATES, type Me, PLANS } from "./contract";

/** No answer to show: signed out, offline, or a backend that doesn't say. */
export const UNKNOWN_PLAN: PlanView = { state: "unknown", plan: null, role: null, testerEndsAt: null, allowed: false, reason: null, trialEndsAt: null, trialEnd: null, periodEnd: null, cancelAtPeriodEnd: false, graceEndsAt: null };

/**
 * The signed-in account's plan and state, from GET /me. Only a display of the backend's answer:
 * what the app may do is the backend's to decide, for every request, and nothing in the app waits
 * on it or unlocks anything by it.
 */
export class SubscriptionService {
  private readonly listeners = new Set<(view: PlanView) => void>();
  private refreshing: Promise<void> | null = null;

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
    const reason: unknown = account.access?.reason;
    const testerEnd: unknown = account.tester?.endsAt;
    return {
      state: account.state as PlanView["state"],
      plan: (PLANS as readonly unknown[]).includes(account.plan) ? (account.plan as PlanView["plan"]) : null,
      role: account.role === "owner" || account.role === "tester" ? account.role : null,
      testerEndsAt: typeof testerEnd === "string" && !Number.isNaN(Date.parse(testerEnd)) ? testerEnd : null,
      allowed: account.access?.allowed === true,
      reason: typeof reason === "string" ? reason : null,
      trialEndsAt: typeof remaining === "number" && Number.isFinite(remaining) && remaining >= 0 ? answered + remaining * 1000 : null,
      trialEnd: time(account.trial?.endsAt),
      periodEnd: time(account.subscription?.currentPeriodEnd),
      cancelAtPeriodEnd: account.subscription?.cancelAtPeriodEnd === true,
      graceEndsAt: time(account.subscription?.graceEndsAt),
    };
  }

  /** Tells `listener` of the account as a refresh found it. */
  onChange(listener: (view: PlanView) => void): void {
    this.listeners.add(listener);
  }

  /**
   * Asks GET /me again and tells the listeners: after a request was refused for the account's state
   * (403 account_expired, say), so the card says what the backend now says. Asks at most once at a
   * time; offline, nothing is told, and the card keeps what it showed.
   */
  refresh(): Promise<void> {
    this.refreshing ??= this.current({ timeoutMs: 5000, retries: 1 })
      .then(
        (view) => {
          for (const listener of this.listeners) listener(view);
        },
        () => undefined,
      )
      .finally(() => (this.refreshing = null));
    return this.refreshing;
  }
}

/** A time the backend gave, as it gave it; null for none, or one that isn't a time. */
function time(value: unknown): string | null {
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null;
}
