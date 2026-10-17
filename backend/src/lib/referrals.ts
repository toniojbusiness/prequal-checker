import { randomInt } from "node:crypto";
import type { AccountRecord, Accounts } from "./accounts.ts";
import { timestamp } from "./http.ts";
import type { Log } from "./log.ts";
import type { PaymentProvider, ProviderInvoice } from "./payments.ts";
import type { CreditUse, Rewards } from "./rewards.ts";

/**
 * Refer a friend (docs/aws-architecture.md, "Promo codes and referrals"): every account has a
 * referral code, and a link to give a friend with it. A new account enters a friend's code before
 * it chooses a plan (POST /referrals/claim); once it makes its first payment (a Pro or Business
 * invoice paid, or a OneProfile Run run whose first site started), the friend's account is credited
 * REFERRAL_CREDIT_CENTS, recorded here and taken from its next charges: each Run charge before it
 * is made, and a Pro or Business invoice before it is paid (credits.ts). Credits are never paid out
 * as cash. One credit a referred account, and none where the two accounts share a computer (the
 * backend's HMAC of a machine key, computers.ts) or a card (Stripe's fingerprint of it): a referral
 * of oneself is refused when the code is entered and again when the payment comes.
 */

/** What a referral earns the friend whose code it was: $50. */
export const REFERRAL_CREDIT_CENTS = 5000;

/** The letters a referral code is made of: no 0, 1, I, L or O, so none can be read as another. */
export const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 8;

/** A new referral code: CODE_LENGTH of CODE_LETTERS, random. */
export function newReferralCode(): string {
  return Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("");
}

/** A referral code as a person types it ("k7q2-m9xd"), as it is kept; null for one that can't be a code. */
export function referralCodeOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.toUpperCase().replace(/[\s-]+/g, "");
  return code.length === CODE_LENGTH && [...code].every((letter) => CODE_LETTERS.includes(letter)) ? code : null;
}

/** The page a referral link opens: the environment's downloads distribution's, published by scripts/billing-pages.mjs, which says the code to enter. */
export function referralLink(code: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const base = env.DOWNLOADS_URL?.replace(/\/+$/, "");
  return base ? `${base}/billing/refer.html?code=${encodeURIComponent(code)}` : null;
}

/** The computers an account was used on: those GET /me saw, and its trial's. */
export function computersOf(record: Pick<AccountRecord, "account" | "trial">): Set<string> {
  const seen = record.account?.computers;
  const computers = new Set<string>(seen instanceof Set ? seen : Array.isArray(seen) ? seen : []);
  if (record.trial?.computer) computers.add(record.trial.computer);
  return computers;
}

/** Whether two sets share anything. */
export function overlaps(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  for (const value of a) if (b.has(value)) return true;
  return false;
}

/** Whether the account may still enter a friend's code: none entered yet, and no plan chosen (never a subscription, nor a card saved for Run). */
export function mayEnterCode(record: Pick<AccountRecord, "referred" | "subscription">): boolean {
  return !record.referred && !record.subscription;
}

/** The account's referral, as GET /me answers it (docs/api-contract.md). */
export function referralView(record: AccountRecord, code: string | null, env: NodeJS.ProcessEnv = process.env) {
  return {
    code,
    link: code ? referralLink(code, env) : null,
    referrals: Number(record.credits?.referrals ?? 0),
    earnedCents: Number(record.credits?.earnedCents ?? 0),
    creditCents: Math.max(0, Number(record.credits?.balanceCents ?? 0)),
    referredBy: record.referred ? { code: record.referred.code, state: record.referred.state } : null,
    canEnterCode: mayEnterCode(record),
  };
}

/** What crediting a referral works with: the accounts, the table's rewards, the payment provider (for the two accounts' cards), the clock and the log. */
export interface ReferralDeps {
  accounts: Pick<Accounts, "record">;
  rewards: Pick<Rewards, "markReferralPaid" | "settleReferral">;
  provider: Pick<PaymentProvider, "cardFingerprints">;
  now: () => Date;
  log: Log;
}

/**
 * The account `userId` made a payment that is kept: where it entered a friend's code that is still
 * PENDING, its first payment is marked (and owed, for the sweep), and the friend credited
 * (creditReferral). Said again, nothing more happens. Resolves to how the referral stands.
 */
export async function referralPaid(deps: ReferralDeps, userId: string, record?: Pick<AccountRecord, "referred">): Promise<"none" | "CREDITED" | "REFUSED" | "settled"> {
  const referred = (record ?? (await deps.accounts.record(userId))).referred;
  if (referred?.state !== "PENDING") return "none";
  if (!referred.paidAt) await deps.rewards.markReferralPaid(userId, timestamp(deps.now()));
  return creditReferral(deps, userId);
}

/**
 * Settles the referral of the account `userId` whose first payment was kept (its REFERRED item
 * PENDING with `paidAt`): its referrer credited REFERRAL_CREDIT_CENTS, unless the two accounts
 * share a computer or a card, or the referrer's account was deleted, when it is REFUSED; either
 * way once. "none" for an account with no such referral, "settled" where another request settled
 * it first.
 */
export async function creditReferral(deps: ReferralDeps, userId: string): Promise<"none" | "CREDITED" | "REFUSED" | "settled"> {
  const record = await deps.accounts.record(userId);
  const referred = record.referred;
  if (referred?.state !== "PENDING" || !referred.paidAt) return "none";
  const referrer = await deps.accounts.record(referred.referrerId);
  let reason: string | null = null;
  // The friend deleted their account (its mark, or nothing left of it): a credit ends with the account, as the terms say.
  if (!referrer.account || referrer.account.deletedAt) reason = "referrer_deleted";
  else if (referred.referrerId === userId) reason = "own_code";
  else if (overlaps(computersOf(record), computersOf(referrer))) reason = "same_computer";
  else {
    const [mine, theirs] = await Promise.all([cardsOf(deps, record), cardsOf(deps, referrer)]);
    if (overlaps(mine, theirs)) reason = "same_payment_method";
  }
  const state = reason ? "REFUSED" : "CREDITED";
  const written = await deps.rewards.settleReferral(userId, { state, ...(reason ? { reason } : {}), at: timestamp(deps.now()), paidAt: referred.paidAt, referrerId: referred.referrerId, cents: REFERRAL_CREDIT_CENTS });
  if (written === "conflict") return "settled";
  deps.log.info(reason ? "referral refused" : "referral credited", { ...(reason ? { reason } : { cents: REFERRAL_CREDIT_CENTS }) });
  return state;
}

/** The fingerprints of the cards an account's Stripe customer has saved; none without a customer. */
async function cardsOf(deps: Pick<ReferralDeps, "provider">, record: Pick<AccountRecord, "account">): Promise<Set<string>> {
  const customerId = record.account?.providerCustomerId;
  return new Set(customerId ? await deps.provider.cardFingerprints(customerId) : []);
}

/** What putting credits on an invoice works with: the table's credits, the payment provider, the clock and the log. */
export interface InvoiceCreditDeps {
  rewards: Pick<Rewards, "credits" | "creditUse" | "useCredit" | "creditApplied">;
  provider: Pick<PaymentProvider, "creditCustomer">;
  now: () => Date;
  log: Log;
}

/**
 * A Pro or Business invoice drafted for the account `userId` (`invoice`, as Stripe has it now: a
 * renewal's, a draft for an hour): as much of the account's referral credits as its total taken from
 * the account's balance and put on its Stripe customer's balance, which the invoice takes once
 * Stripe finalizes it. Once an invoice: said again, the credits taken for it are put on the balance
 * where they aren't yet, and nothing more is taken. Resolves to the credits it was given, in US cents.
 */
export async function creditInvoice(deps: InvoiceCreditDeps, userId: string, invoice: ProviderInvoice): Promise<number> {
  if (invoice.status !== "draft" || !invoice.subscriptionId || !invoice.customerId || invoice.totalCents <= 0) return 0;
  let use: CreditUse | null = await deps.rewards.creditUse(userId, invoice.id);
  // Again only where a run took the credits at the same moment.
  for (let round = 0; !use && round < 4; round++) {
    const balance = Math.max(0, Math.floor(Number((await deps.rewards.credits(userId))?.balanceCents ?? 0)));
    if (!balance) return 0;
    const taken: CreditUse = { invoiceId: invoice.id, customerId: invoice.customerId, cents: Math.min(balance, invoice.totalCents), at: timestamp(deps.now()) };
    use = (await deps.rewards.useCredit(userId, taken)) === "written" ? taken : await deps.rewards.creditUse(userId, invoice.id);
  }
  if (!use) throw new Error("The account's credits kept changing under the request");
  if (!use.balanceTransactionId) {
    const transaction = await deps.provider.creditCustomer({ customerId: use.customerId, cents: use.cents, invoiceId: invoice.id });
    await deps.rewards.creditApplied(userId, invoice.id, transaction);
    deps.log.info("credits put on an invoice", { cents: use.cents });
  }
  return use.cents;
}
