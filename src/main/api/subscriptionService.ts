import type { PlanView } from "../../shared/types";
import type { ApiClient, RequestOptions } from "./apiClient";
import type { AuthService } from "./authService";
import { ACCOUNT_STATES, type Me, PLANS } from "./contract";

/** No answer to show: signed out, offline, or a backend that doesn't say. */
export const UNKNOWN_PLAN: PlanView = { state: "unknown", plan: null, maxProfiles: null, profilesUsed: null, usage: null, role: null, testerEndsAt: null, businessPriceCents: null, businessEndsAt: null, allowed: false, reason: null, trialSignupsLeft: null, trialSignups: null, periodEnd: null, cancelAtPeriodEnd: false, graceEndsAt: null, followedBy: null, interval: null };

/**
 * The signed-in account's plan and state, from GET /me. A display of the backend's answer: what
 * the app may do is the backend's to decide, for every request. The window opens to the app only
 * while the last answer says the account may use it (accessGate.ts), which keeps a computer's
 * profiles from showing to an account that can't, and unlocks nothing the backend would refuse.
 */
export class SubscriptionService {
  private readonly listeners = new Set<(view: PlanView) => void>();
  private readonly answers = new Set<(view: PlanView, userId: string) => void>();
  private readonly mes = new Set<(me: Me | undefined) => void>();
  private refreshing: Promise<void> | null = null;
  /** How many times the listeners were told: a refresh whose answer was told already doesn't tell it again. */
  private told = 0;
  /** What GET /me said last; "unknown" until it answered, and again once signed out. */
  private said: PlanView = UNKNOWN_PLAN;

  constructor(
    private readonly api: ApiClient | null,
    private readonly auth: Pick<AuthService, "signedIn">,
  ) {}

  /** The account as GET /me says it now; "unknown" signed out, or where the answer doesn't say. A request that fails rejects. */
  async current(request: RequestOptions = {}): Promise<PlanView> {
    if (!this.api || !this.auth.signedIn()) return (this.said = UNKNOWN_PLAN);
    const me = await this.api.get<Me | undefined>("/me", request);
    const before = this.said;
    this.said = viewOf(me);
    for (const listener of this.answers) listener(this.said, typeof me?.userId === "string" ? me.userId : "");
    for (const listener of this.mes) listener(me);
    // An answer that changed the account (another computer's trial sign-ups, a plan the owner
    // ended), whoever asked (the access gate, every half hour), is told as a refresh's is, so the
    // Account card doesn't keep the one before.
    if (JSON.stringify(before) !== JSON.stringify(this.said)) this.tell(this.said);
    return this.said;
  }

  /** Tells `listener` of every answer GET /me gave, whoever asked: the access gate keeps the last (accessGate.ts). */
  onAnswer(listener: (view: PlanView, userId: string) => void): void {
    this.answers.add(listener);
  }

  /** Tells `listener` of every GET /me answer as it came, whoever asked: what else it says of the account (its referral, its promo code: rewardsService.ts). */
  onMe(listener: (me: Me | undefined) => void): void {
    this.mes.add(listener);
  }

  /** The account as GET /me said it last, without asking: "unknown" before an answer, and signed out. */
  last(): PlanView {
    return this.auth.signedIn() ? this.said : UNKNOWN_PLAN;
  }

  /** Tells `listener` of the account as a refresh found it, and of any answer that changed it. */
  onChange(listener: (view: PlanView) => void): void {
    this.listeners.add(listener);
  }

  /**
   * Asks GET /me again and tells the listeners: after a request was refused for the account's state
   * (403 account_expired, say), so the card says what the backend now says. Asks at most once at a
   * time; offline, nothing is told, and the card keeps what it showed.
   */
  refresh(): Promise<void> {
    const told = this.told;
    this.refreshing ??= this.current({ timeoutMs: 5000, retries: 1 })
      .then(
        (view) => {
          if (this.told === told) this.tell(view);
        },
        () => undefined,
      )
      .finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  private tell(view: PlanView): void {
    this.told++;
    for (const listener of this.listeners) listener(view);
  }
}

/** The account as `me` (GET /me's answer) says it; "unknown" where it doesn't say. */
function viewOf(me: Me | undefined): PlanView {
  const account: Partial<NonNullable<Me["account"]>> | undefined = me?.account;
  if (!account || !(ACCOUNT_STATES as readonly unknown[]).includes(account.state)) return UNKNOWN_PLAN;
  const reason: unknown = account.access?.reason;
  const testerEnd: unknown = account.tester?.endsAt;
  const businessPrice: unknown = account.business?.priceCents;
  const businessEnd: unknown = account.business?.endsAt;
  const runs: unknown = account.usage?.runs;
  const cents: unknown = account.usage?.centsPerRun;
  const charged: unknown = account.usage?.chargedCents;
  const maxProfiles: unknown = me?.profiles?.max !== undefined ? me.profiles.max : me?.entitlements?.maxProfiles;
  return {
    state: account.state as PlanView["state"],
    plan: (PLANS as readonly unknown[]).includes(account.plan) ? (account.plan as PlanView["plan"]) : null,
    maxProfiles: count(maxProfiles) ? maxProfiles : null,
    profilesUsed: count(me?.profiles?.used) ? me.profiles.used : null,
    usage: count(runs) && count(cents) ? { runs, centsPerRun: cents, ...(count(charged) ? { chargedCents: charged } : {}) } : null,
    role: account.role === "owner" || account.role === "tester" ? account.role : null,
    testerEndsAt: typeof testerEnd === "string" && !Number.isNaN(Date.parse(testerEnd)) ? testerEnd : null,
    businessPriceCents: count(businessPrice) && businessPrice > 0 ? businessPrice : null,
    businessEndsAt: time(businessEnd),
    allowed: account.access?.allowed === true,
    reason: typeof reason === "string" ? reason : null,
    trialSignupsLeft: count(account.trial?.signupsLeft) ? account.trial.signupsLeft : null,
    trialSignups: count(account.trial?.signups) ? account.trial.signups : null,
    periodEnd: time(account.subscription?.currentPeriodEnd),
    cancelAtPeriodEnd: account.subscription?.cancelAtPeriodEnd === true,
    graceEndsAt: time(account.subscription?.graceEndsAt),
    followedBy: account.subscription?.followedBy === "run" ? "run" : null,
    interval: account.subscription?.interval === "month" || account.subscription?.interval === "year" ? account.subscription.interval : null,
    ...discountOf(account.subscription),
  };
}

/**
 * The subscription's discount as the backend gave it, a percent off (above 0, to 100) or an amount
 * off, and its end, with what the next renewal charges; nothing for none, or one the app can't say.
 */
function discountOf(subscription: { discount?: unknown; nextChargeCents?: unknown } | null | undefined): Pick<PlanView, "discount" | "nextChargeCents"> {
  const discount = subscription?.discount as { percentOff?: unknown; amountOffCents?: unknown; until?: unknown } | null | undefined;
  const percentOff = typeof discount?.percentOff === "number" && discount.percentOff > 0 && discount.percentOff <= 100 ? discount.percentOff : null;
  const amountOffCents = count(discount?.amountOffCents) && discount.amountOffCents > 0 ? discount.amountOffCents : null;
  if (percentOff === null && amountOffCents === null) return {};
  return { discount: { percentOff, amountOffCents, until: time(discount?.until) }, nextChargeCents: count(subscription?.nextChargeCents) ? subscription.nextChargeCents : null };
}

/** Whether the backend gave a count: a whole number of 0 or more. */
function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** A time the backend gave, as it gave it; null for none, or one that isn't a time. */
function time(value: unknown): string | null {
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null;
}
