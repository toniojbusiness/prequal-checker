import type { NewPromotion, PromotionRow, PromotionsPanelView } from "../../shared/types";
import { ApiError, type ApiClient } from "./apiClient";
import { backendNeeded } from "./backendNeeded";
import type { CreatePromotion, Promotion, PromotionList, PromotionMade } from "./contract";
import { promoCodeOf } from "./rewardsService";

/** Nothing known: not asked yet, or not the owner's account. */
export const UNKNOWN_PROMOTIONS: PromotionsPanelView = { state: "unknown", promotions: [], problem: null, notice: null };

/** The most months a repeating code may run, and the most times a code may be redeemed, as the backend takes them. */
export const MAX_MONTHS = 36;
export const MAX_REDEMPTIONS = 1_000_000;

/** How long a request that makes Stripe's calls may take. */
const STRIPE_TIMEOUT_MS = 30_000;

/**
 * The owner's promo codes (docs/api-contract.md, the /admin/promotions routes), for the Admin view's
 * Promotions panel: listed, made (a percent or an amount off, once or for some months, with a last
 * day and a most, if given) and ended. Stripe holds them: its checkouts of Pro and Business take
 * them, and a OneProfile Run account redeems one in the app. A display of the backend's answers:
 * the backend refuses every one of these for any account but the owner's, so nothing here decides
 * who may.
 */
export class PromotionService {
  private view: PromotionsPanelView = UNKNOWN_PROMOTIONS;
  private readonly listeners = new Set<(view: PromotionsPanelView) => void>();

  constructor(
    private readonly api: ApiClient | null,
    private readonly signedIn: () => boolean = () => true,
  ) {}

  onChange(listener: (view: PromotionsPanelView) => void): void {
    this.listeners.add(listener);
  }

  /** The codes as the backend lists them now. Never throws: offline, or refused, the view says so. */
  async current(): Promise<PromotionsPanelView> {
    if (!this.api || !this.signedIn()) return this.set(UNKNOWN_PROMOTIONS);
    try {
      const { promotions } = await backendNeeded(this.api).get<PromotionList>("/admin/promotions", { timeoutMs: STRIPE_TIMEOUT_MS, retries: 1 });
      return this.set({ ...UNKNOWN_PROMOTIONS, state: "ready", promotions: rowsOf(promotions) });
    } catch (err) {
      return this.set({ ...this.view, state: this.view.state === "ready" ? "ready" : "offline", problem: problemOf(err), notice: null });
    }
  }

  /** Makes a promo code. A refusal throws, in words. */
  async create(asked: NewPromotion): Promise<PromotionsPanelView> {
    const request = requestOf(asked);
    let answer: PromotionMade;
    try {
      answer = await backendNeeded(this.api).post<PromotionMade>("/admin/promotions", request, { timeoutMs: STRIPE_TIMEOUT_MS });
    } catch (err) {
      throw new Error(problemOf(err));
    }
    return this.refreshed(answer.promotion, `${answer.promotion.code} made. Customers enter it at Pro's or Business's checkout, or under OneProfile Run on their Account card.`);
  }

  /** Ends a promo code. A refusal throws, in words. */
  async end(id: string): Promise<PromotionsPanelView> {
    let answer: PromotionMade;
    try {
      answer = await backendNeeded(this.api).post<PromotionMade>(`/admin/promotions/${encodeURIComponent(id)}/end`, {}, { timeoutMs: STRIPE_TIMEOUT_MS });
    } catch (err) {
      throw new Error(problemOf(err));
    }
    return this.refreshed(answer.promotion, `${answer.promotion.code} ended. Discounts it already gave run their course.`);
  }

  /** Forgets what was known: signed out. */
  reset(): void {
    this.set(UNKNOWN_PROMOTIONS);
  }

  /** The list asked again after a change, with `changed` as the answer gave it. */
  private async refreshed(changed: Promotion, notice: string): Promise<PromotionsPanelView> {
    const listed = await this.current();
    const promotions = [...rowsOf([changed]), ...listed.promotions.filter((row) => row.id !== changed.id)].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return this.set({ ...listed, state: "ready", promotions, problem: null, notice });
  }

  private set(view: PromotionsPanelView): PromotionsPanelView {
    this.view = view;
    for (const listener of this.listeners) listener(view);
    return view;
  }
}

/** The owner's code as POST /admin/promotions takes it, checked as the backend checks it; what is wrong thrown, in words. */
export function requestOf(asked: NewPromotion): CreatePromotion {
  const code = promoCodeOf(asked?.code ?? "");
  if (!code) throw new Error("Enter a code of 3 to 20 letters, numbers or dashes, such as FIRSTMONTH20.");
  const whole = (value: unknown, least: number, most: number) => typeof value === "number" && Number.isSafeInteger(value) && value >= least && value <= most;
  const percent = asked.percentOff !== null && asked.percentOff !== undefined;
  if (percent ? !whole(asked.percentOff, 1, 100) : !whole(asked.amountOffCents, 1, 99_999_999)) throw new Error(percent ? "Enter a percent off from 1 to 100." : "Enter an amount off of at least $0.01.");
  if (asked.duration === "repeating" && !whole(asked.months, 1, MAX_MONTHS)) throw new Error(`Enter how many months it lasts, 1 to ${MAX_MONTHS}.`);
  if (asked.maxRedemptions !== null && asked.maxRedemptions !== undefined && !whole(asked.maxRedemptions, 1, MAX_REDEMPTIONS)) throw new Error("Enter how many times it may be used, 1 or more, or leave it empty for no limit.");
  let expiresAt: string | undefined;
  if (asked.lastDay) {
    const [year, month, day] = asked.lastDay.split("-").map(Number);
    // The end of its last day here: the first moment of the next.
    const end = year && month && day ? new Date(year, month - 1, day + 1) : null;
    if (!end || Number.isNaN(end.getTime()) || end.getTime() <= Date.now()) throw new Error("Choose a last day from today on, or none.");
    expiresAt = end.toISOString().replace(/\.\d{3}Z$/, "Z");
  }
  return {
    code,
    ...(percent ? { percentOff: asked.percentOff as number } : { amountOffCents: asked.amountOffCents as number }),
    duration: asked.duration === "repeating" ? "repeating" : "once",
    ...(asked.duration === "repeating" ? { months: asked.months as number } : {}),
    ...(expiresAt ? { expiresAt } : {}),
    ...(asked.maxRedemptions ? { maxRedemptions: asked.maxRedemptions } : {}),
  };
}

/** The listed codes the panel can show. */
function rowsOf(promotions: Promotion[] | undefined): PromotionRow[] {
  const time = (value: unknown) => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null);
  const count = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null);
  return (Array.isArray(promotions) ? promotions : []).flatMap((promotion) =>
    typeof promotion?.id === "string" && typeof promotion.code === "string" && ["ACTIVE", "EXPIRED", "USED_UP", "ENDED"].includes(promotion.state) && typeof promotion.createdAt === "string"
      ? [
          {
            id: promotion.id,
            code: promotion.code,
            percentOff: count(promotion.percentOff),
            amountOffCents: count(promotion.amountOffCents),
            duration: promotion.duration === "repeating" || promotion.duration === "forever" ? promotion.duration : "once",
            months: count(promotion.months),
            expiresAt: time(promotion.expiresAt),
            maxRedemptions: count(promotion.maxRedemptions),
            redemptions: count(promotion.redemptions) ?? 0,
            state: promotion.state,
            createdAt: promotion.createdAt,
          },
        ]
      : [],
  );
}

/** A refusal, in words. */
function problemOf(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.kind === "network" || err.kind === "timeout") return "Can't reach OneProfile's server. Check your internet connection and try again.";
    if (err.code === "owner_required") return "Only the owner's account can manage promo codes.";
    if (err.code === "promotion_code_taken") return "A promo code that's still active has that code already. Choose another.";
    if (err.code === "promotion_not_found") return "That promo code isn't on the list any more.";
    if (err.code === "device_unregistered") return "This computer isn't added to your account yet. Open the Account card to add it, then try again.";
    if (err.code === "bad_request") return "Check the code, its discount, how long it lasts and its limits.";
  }
  return "That didn't work. Try again in a moment.";
}
