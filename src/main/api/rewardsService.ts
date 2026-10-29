import { msg } from "../../shared/i18n";
import { promotionWords, REFERRAL_CREDIT } from "../../shared/plan";
import type { RewardsView } from "../../shared/types";
import { ApiError, type ApiClient } from "./apiClient";
import { backendNeeded } from "./backendNeeded";
import type { Me, PromotionRedeemed, ReferralClaimed } from "./contract";
import type { SubscriptionService } from "./subscriptionService";

/** Nothing known: not asked yet, signed out, or the owner's account, which refers no one. */
export const UNKNOWN_REWARDS: RewardsView = { state: "unknown", referral: null, referredBy: null, canEnterCode: false, promotion: null, canRedeem: false, notice: null };

/** The letters a referral code is made of (backend/src/lib/referrals.ts): no 0, 1, I, L or O. */
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** A referral code as typed ("k7q2-m9xd"), as the backend takes it; null for one that can't be a code. */
export function referralCodeOf(typed: string): string | null {
  const code = String(typed ?? "").toUpperCase().replace(/[\s-]+/g, "");
  return code.length === 8 && [...code].every((letter) => CODE_LETTERS.includes(letter)) ? code : null;
}

/** A promo code as typed, as the backend takes it: letters, digits and dashes, 3 to 20; null otherwise. */
export function promoCodeOf(typed: string): string | null {
  const code = String(typed ?? "").trim().toUpperCase();
  return /^[A-Z0-9][A-Z0-9-]{1,18}[A-Z0-9]$/.test(code) ? code : null;
}

/** How long a request that looks a code up in Stripe may take. */
const STRIPE_TIMEOUT_MS = 30_000;

/**
 * Refer a friend and promo codes (docs/aws-architecture.md, "Promo codes and referrals"), for the
 * Account card: the account's referral link and the credits its referrals earned, as each GET /me
 * answers them (SubscriptionService, whoever asked); a friend's code entered (POST
 * /referrals/claim), before the account chooses a plan, from the card or right after a sign-up that
 * typed one; and a promo code redeemed for OneProfile Run's runs (POST /promotions/redeem). A
 * display of the backend's answers: it decides what a code gives, and charges.
 */
export class RewardsService {
  private view: RewardsView = UNKNOWN_REWARDS;
  private readonly listeners = new Set<(view: RewardsView) => void>();

  constructor(
    private readonly api: ApiClient | null,
    private readonly subscription: Pick<SubscriptionService, "current" | "onMe" | "refresh">,
    private readonly signedIn: () => boolean = () => true,
  ) {
    subscription.onMe((me) => {
      if (this.signedIn()) this.set({ ...viewOf(me), notice: this.view.notice });
    });
  }

  /** Tells `listener` of each new view. */
  onChange(listener: (view: RewardsView) => void): void {
    this.listeners.add(listener);
  }

  /** The view as GET /me last said it; asked now where it hasn't yet. Never throws: offline, it stays as it was. */
  async current(): Promise<RewardsView> {
    if (!this.api || !this.signedIn()) return this.set(UNKNOWN_REWARDS);
    if (this.view.state === "unknown") await this.subscription.current({ timeoutMs: 5000, retries: 1 }).catch(() => undefined);
    return this.view;
  }

  /** The referral link, for the clipboard (main.ts): null where there is none. */
  link(): string | null {
    return this.view.referral?.link ?? null;
  }

  /** Enters a friend's referral code. Never throws: a refusal is the view's notice, in words. */
  async enterReferralCode(typed: string): Promise<RewardsView> {
    const code = referralCodeOf(typed);
    if (!code) return this.say(msg("A referral code is 8 letters and numbers, like K7Q2M9XD."));
    try {
      const answer = await backendNeeded(this.api).post<ReferralClaimed>("/referrals/claim", { code });
      await this.subscription.refresh();
      return this.say(msg("Referral code {code} entered. Your friend gets a {amount} credit once you make your first payment.", { code: answer.referral.code, amount: REFERRAL_CREDIT }));
    } catch (err) {
      return this.say(referralProblem(err, code));
    }
  }

  /** Redeems a promo code for OneProfile Run's runs. Never throws: a refusal is the view's notice, in words. */
  async redeemPromotion(typed: string): Promise<RewardsView> {
    const code = promoCodeOf(typed);
    if (!code) return this.say(msg("Enter the promo code as it was given to you."));
    try {
      const answer = await backendNeeded(this.api).post<PromotionRedeemed>("/promotions/redeem", { code }, { timeoutMs: STRIPE_TIMEOUT_MS });
      await this.subscription.refresh();
      return this.say(msg("{code} applied: {@what}.", { code: answer.promotion.code, what: promotionWords(answer.promotion) }));
    } catch (err) {
      return this.say(promotionProblem(err));
    }
  }

  /** Forgets what was known: signed out. */
  reset(): void {
    this.set(UNKNOWN_REWARDS);
  }

  /** The view with `notice`, said until the next one. */
  private say(notice: string): RewardsView {
    return this.set({ ...this.view, notice });
  }

  private set(view: RewardsView): RewardsView {
    this.view = view;
    for (const listener of this.listeners) listener(view);
    return view;
  }
}

/** The rewards `me` (GET /me's answer) says; nothing known where it doesn't say. */
function viewOf(me: Me | undefined): RewardsView {
  const referral = me?.account?.referral;
  const promotion = me?.account?.promotion;
  const usage = me?.account?.usage;
  const cents = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0);
  const shown = referral && typeof referral.code === "string" ? { code: referral.code, link: typeof referral.link === "string" ? referral.link : null, referrals: cents(referral.referrals), earnedCents: cents(referral.earnedCents), creditCents: cents(referral.creditCents) } : null;
  const by = referral?.referredBy;
  const states = ["PENDING", "CREDITED", "REFUSED"] as const;
  return {
    state: referral ? "ready" : "unknown",
    referral: shown,
    referredBy: by && typeof by.code === "string" && (states as readonly unknown[]).includes(by.state) ? { code: by.code, state: by.state } : null,
    canEnterCode: referral?.canEnterCode === true,
    promotion: promotion && typeof promotion.code === "string" ? { code: promotion.code, words: promotionWords(promotion) } : null,
    // Run's runs are charged by the backend: the account's plan is Run where GET /me counts its runs.
    canRedeem: !!usage && !promotion,
    notice: null,
  };
}

/** Why a referral code wasn't entered, in words. */
function referralProblem(err: unknown, code: string): string {
  if (err instanceof ApiError) {
    if (err.kind === "network" || err.kind === "timeout") return msg("Can't reach OneProfile's server, so the referral code wasn't entered. Check your internet connection and try again.");
    if (err.code === "referral_code_unknown") return msg("{code} isn't anyone's referral code. Check it with your friend.", { code });
    if (err.code === "referral_own_code") return msg("That's your own referral code: give it to a friend instead.");
    if (err.code === "referral_same_computer") return msg("That code's account was used on this computer, so it can't refer this one.");
    if (err.code === "referral_exists") return msg("You entered a referral code already.");
    if (err.code === "referral_mutual") return msg("That code's account was referred by yours, so it can't refer yours too.");
    if (err.code === "referral_too_late") return msg("A referral code is entered before choosing a plan, so this one can't be.");
    if (err.code === "billing_exempt") return msg("This account isn't billed, so it can't be referred.");
    if (err.code === "computer_unidentified") return msg("This computer couldn't be identified, so the referral code wasn't entered.");
  }
  return msg("The referral code couldn't be entered. Try again in a moment.");
}

/** Why a promo code wasn't redeemed, in words. */
function promotionProblem(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.kind === "network" || err.kind === "timeout") return msg("Can't reach OneProfile's server, so the promo code wasn't applied. Check your internet connection and try again.");
    if (err.code === "promotion_not_found") return msg("That promo code isn't valid. Check it and try again.");
    if (err.code === "promotion_ended") return msg("That promo code has ended.");
    if (err.code === "promotion_used_up") return msg("That promo code was used as many times as it may be.");
    if (err.code === "promotion_redeemed") return msg("You've used that promo code already.");
    if (err.code === "promotion_active") return msg("A promo code is already applied to your runs. Use it up first.");
    if (err.code === "promotion_not_for_plan") return msg("Promo codes here are for OneProfile Run. For Pro, enter yours on Stripe's checkout page.");
  }
  return msg("The promo code couldn't be applied. Try again in a moment.");
}
