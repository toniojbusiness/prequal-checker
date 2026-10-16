import type { CreditsItem, PromotionItem } from "./accounts.ts";
import { isTime, timestamp } from "./http.ts";

/**
 * Promo codes (docs/aws-architecture.md, "Promo codes and referrals"): the owner makes them in the
 * Admin view's Promotions panel (the /admin/promotions routes), each a Stripe coupon (a percent or
 * an amount off, once or for some months) with a promotion code of the owner's words, which may
 * expire and be redeemed a most number of times. Stripe holds them, and takes them at Pro's and
 * Business's checkouts itself; OneProfile Run's runs are charged by the backend, so a Run account
 * redeems a code in the app (POST /promotions/redeem), which takes it off its runs as each is
 * charged: once, one run; repeating, every run for its months. No charge is ever less than
 * MIN_CHARGE_CENTS, Stripe's least, whatever a code or credit takes off. Pure: the routes and the
 * runs write what these decide.
 */

/** Stripe's least charge in US dollars: no run is charged less, whatever a code or credit takes off. */
export const MIN_CHARGE_CENTS = 50;

/** The metadata that marks Stripe's coupons and promotion codes as OneProfile's, made by the owner's routes: no other is listed, ended or redeemed. */
export const PROMOTION_METADATA_KEY = "oneprofile_promotion";

/** A promo code as people type it: letters, digits and dashes, 3 to 20, kept in capitals (Stripe's codes ignore case). */
export const PROMO_CODE = /^[A-Z0-9][A-Z0-9-]{1,18}[A-Z0-9]$/;
/** The most months a repeating code may run. */
export const MAX_MONTHS = 36;
/** The most an amount off may be: Stripe's most for one price in US dollars, $999,999.99. */
export const MAX_AMOUNT_OFF_CENTS = 99_999_999;
/** The most times a code may be redeemed. */
export const MAX_REDEMPTIONS = 1_000_000;

/** A promo code as the owner asks for one (POST /admin/promotions), checked. */
export interface PromotionRequest {
  code: string;
  percentOff: number | null;
  amountOffCents: number | null;
  duration: "once" | "repeating";
  months: number | null;
  expiresAt: string | null;
  maxRedemptions: number | null;
}

/** A promo code as Stripe has it now: its promotion code, and the coupon it gives. */
export interface ProviderPromotion {
  id: string;
  code: string;
  couponId: string;
  percentOff: number | null;
  amountOffCents: number | null;
  duration: "once" | "repeating" | "forever";
  months: number | null;
  expiresAt: string | null;
  maxRedemptions: number | null;
  /** Stripe's own redemptions: at checkouts, Pro's and Business's. */
  timesRedeemed: number;
  /** Stripe's word: off once ended, expired, used up, or its coupon no longer valid. */
  active: boolean;
  createdAt: string;
}

/** How a promo code stands, as the owner's list says it. */
export type PromotionState = "ACTIVE" | "EXPIRED" | "USED_UP" | "ENDED";

/** A whole number from `least` to `most`; null for anything else. */
const whole = (value: unknown, least: number, most: number): number | null => (typeof value === "number" && Number.isSafeInteger(value) && value >= least && value <= most ? value : null);

/** A promo code as the routes take one, in capitals; null for one that can't be. */
export function promoCodeOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return PROMO_CODE.test(code) ? code : null;
}

/**
 * The owner's promo code as POST /admin/promotions takes it (docs/api-contract.md), checked at `now`:
 * a code; a percent off (1 to 100) or an amount off (in US cents), not both; once, or repeating for
 * 1 to MAX_MONTHS months; and, if given, when it expires (ahead of now) and how many times it may
 * be redeemed. For anything else, what is wrong with it.
 */
export function promotionRequestOf(body: Record<string, unknown> | undefined, now: Date): PromotionRequest | { problem: string } {
  const code = promoCodeOf(body?.code);
  if (!code) return { problem: "code: 3 to 20 letters, digits or dashes" };
  const given = (name: string) => body?.[name] !== undefined && body[name] !== null;
  const percentOff = given("percentOff") ? whole(body?.percentOff, 1, 100) : null;
  const amountOffCents = given("amountOffCents") ? whole(body?.amountOffCents, 1, MAX_AMOUNT_OFF_CENTS) : null;
  if (given("percentOff") === given("amountOffCents") || (percentOff ?? amountOffCents) === null) return { problem: "percentOff (1 to 100) or amountOffCents (US cents), one of them" };
  const duration = body?.duration;
  if (duration !== "once" && duration !== "repeating") return { problem: 'duration: "once" or "repeating"' };
  const months = duration === "repeating" ? whole(body?.months, 1, MAX_MONTHS) : null;
  if (duration === "repeating" ? months === null : given("months")) return { problem: `months: 1 to ${MAX_MONTHS}, for a repeating code alone` };
  const expiresAt = given("expiresAt") ? body?.expiresAt : null;
  if (expiresAt !== null && (!isTime(expiresAt) || Date.parse(expiresAt) <= now.getTime())) return { problem: "expiresAt: a time ahead, ISO 8601 in UTC" };
  const maxRedemptions = given("maxRedemptions") ? whole(body?.maxRedemptions, 1, MAX_REDEMPTIONS) : null;
  if (given("maxRedemptions") && maxRedemptions === null) return { problem: `maxRedemptions: 1 to ${MAX_REDEMPTIONS}` };
  return { code, percentOff, amountOffCents, duration, months, expiresAt: expiresAt === null ? null : timestamp(new Date(expiresAt)), maxRedemptions };
}

/** How `promotion` stands at `now`, with `runRedemptions` of OneProfile Run's (PromotionState). */
export function promotionState(promotion: ProviderPromotion, runRedemptions: number, now: Date): PromotionState {
  if (promotion.expiresAt && Date.parse(promotion.expiresAt) <= now.getTime()) return "EXPIRED";
  if (promotion.maxRedemptions !== null && promotion.timesRedeemed + runRedemptions >= promotion.maxRedemptions) return "USED_UP";
  return promotion.active ? "ACTIVE" : "ENDED";
}

/** A promo code as the owner's routes answer it (docs/api-contract.md, GET /admin/promotions). */
export function promotionView(promotion: ProviderPromotion, runRedemptions: number, now: Date) {
  const { id, code, percentOff, amountOffCents, duration, months, expiresAt, maxRedemptions, createdAt } = promotion;
  return { id, code, percentOff, amountOffCents, duration, months, expiresAt, maxRedemptions, redemptions: promotion.timesRedeemed + runRedemptions, runRedemptions, state: promotionState(promotion, runRedemptions, now), createdAt };
}

/** `iso` plus `months` calendar months (UTC). */
export function monthsAfter(iso: string, months: number): string {
  const at = new Date(iso);
  const day = at.getUTCDate();
  at.setUTCDate(1);
  at.setUTCMonth(at.getUTCMonth() + months);
  // The same day of the month, or the month's last where it has fewer days.
  at.setUTCDate(Math.min(day, new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0)).getUTCDate()));
  return timestamp(at);
}

/** The account's PROMOTION# item for redeeming `promotion` at `at`: once, one run; repeating, its runs until `months` after now. */
export function promotionItemOf(promotion: ProviderPromotion, at: string): PromotionItem {
  const repeating = promotion.duration !== "once";
  // A code that is Stripe's forever (none the owner's routes make) takes off a year of runs.
  const months = promotion.duration === "repeating" ? (promotion.months ?? 1) : 12;
  return {
    promotionCodeId: promotion.id,
    code: promotion.code,
    ...(promotion.percentOff !== null ? { percentOff: promotion.percentOff } : {}),
    ...(promotion.amountOffCents !== null ? { amountOffCents: promotion.amountOffCents } : {}),
    duration: repeating ? "repeating" : "once",
    ...(repeating ? { months, until: monthsAfter(at, months) } : {}),
    redeemedAt: at,
  };
}

/** Whether a redeemed code still takes something off at `now`: once, until a run used it; repeating, until its end. */
export function promotionGives(item: PromotionItem, now: Date): boolean {
  if (item.duration === "once") return !item.usedBy;
  return now.getTime() < Date.parse(item.until ?? "");
}

/** The code the account's runs are charged with at `now`: of those that still take something off, the one redeemed last; null for none. */
export function activePromotion(promotions: readonly PromotionItem[], now: Date): PromotionItem | null {
  return [...promotions].filter((item) => promotionGives(item, now)).sort((a, b) => b.redeemedAt.localeCompare(a.redeemedAt))[0] ?? null;
}

/** The account's code as GET /me and POST /promotions/redeem answer it; null for none that takes anything off. */
export function accountPromotionView(item: PromotionItem | null) {
  if (!item) return null;
  return { code: item.code, percentOff: item.percentOff ?? null, amountOffCents: item.amountOffCents ?? null, duration: item.duration, months: item.months ?? null, until: item.until ?? null };
}

/**
 * What a OneProfile Run charge is, for a run whose price is `listCents`: what is charged, what the
 * account's code takes off (and whether that uses it up: a once code), and what its credits pay.
 * The code first, then the credits, and never less than MIN_CHARGE_CENTS charged.
 */
export interface RunPrice {
  amountCents: number;
  listCents: number;
  promotion: { promotionCodeId: string; code: string; offCents: number; once: boolean } | null;
  creditCents: number;
}

/** The charge of a run of `listCents` at `now`, with the account's promo codes and credits (RunPrice). */
export function runPrice(listCents: number, wallet: { credits: CreditsItem | null; promotions: readonly PromotionItem[] }, now: Date): RunPrice {
  const floor = Math.min(listCents, MIN_CHARGE_CENTS);
  const item = activePromotion(wallet.promotions, now);
  const off = !item ? 0 : item.percentOff !== undefined ? Math.round((listCents * item.percentOff) / 100) : (item.amountOffCents ?? 0);
  const afterCode = Math.max(floor, listCents - Math.max(0, off));
  const promotion = item && afterCode < listCents ? { promotionCodeId: item.promotionCodeId, code: item.code, offCents: listCents - afterCode, once: item.duration === "once" } : null;
  const balance = Math.max(0, Math.floor(Number(wallet.credits?.balanceCents ?? 0)));
  const creditCents = Math.min(balance, afterCode - floor);
  return { amountCents: afterCode - creditCents, listCents, promotion, creditCents };
}
