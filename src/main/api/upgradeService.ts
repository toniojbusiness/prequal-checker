import { msg, msgn } from "../../shared/i18n";
import type { PlanView, SwitchQuoteView, UpgradeAction, UpgradeView } from "../../shared/types";
import { ApiError, type ApiClient } from "./apiClient";
import type { BillingLink, Plan, SwitchQuote } from "./contract";
import type { SubscriptionService } from "./subscriptionService";

/** In a build with no backend (none deployed for its environment), the buttons say this in their place. */
export const SUBSCRIPTIONS_SOON: UpgradeView = { open: false, message: msg("Subscriptions open soon") };

/** How long a billing request may take: the backend makes a few of Stripe's calls in a row. */
const BILLING_TIMEOUT_MS = 30_000;

/**
 * When GET /me is asked again after Stripe's page opened, ms after the last ask: every 5 seconds
 * for 2 minutes, then every 20 seconds up to 10 minutes, or until the plan changes. Stripe's
 * webhook usually tells the backend within seconds of a payment.
 */
export const WATCH_SCHEDULE: readonly number[] = [...Array<number>(24).fill(5_000), ...Array<number>(24).fill(20_000)];

export interface UpgradeOptions {
  api: ApiClient | null;
  signedIn: () => boolean;
  /** Opens a page in the system's browser (Electron's shell.openExternal). */
  openUrl: (url: string) => Promise<void>;
  subscription: Pick<SubscriptionService, "current" | "refresh" | "onChange">;
  /** Stripe's page where a run's payment is to be confirmed, while there is one (RunService.confirmationUrl). */
  runConfirmation?: () => string | null;
  /** When to ask the plan again while Stripe's page is open (WATCH_SCHEDULE). */
  schedule?: readonly number[];
  /** Runs `work` after `ms`; tests run it at once. */
  later?: (work: () => void, ms: number) => void;
}

/**
 * Where every Subscribe, Switch, Resubscribe, Fix payment, Manage, Update card and Confirm payment
 * button leads: Stripe Checkout to subscribe to Pro, monthly or yearly, or Business (an account the
 * owner invited) or save a card for Run, or to move to the other
 * plan (POST /billing/checkout, which sends an account already on the plan, moving to it, or with
 * a payment to fix, to the customer portal instead, and Pro's move between monthly and yearly to
 * the portal's confirmation of it); the customer portal to change the card, renew
 * or cancel (POST /billing/portal); and for a run whose card's bank asked the customer to confirm
 * its payment, Stripe's page for that run (RunService's), all opened in the
 * browser. Payment never happens in the app, and nothing
 * here unlocks anything: the backend's GET /me says what the account has once Stripe's webhook
 * told it, which is asked again every few seconds for a while after Stripe's page opens, and as the
 * window comes back (the Account card does that), so the card shows it soon after.
 */
export class UpgradeService {
  /** The watch after Stripe's page opened: the plan as it was, and whether an answer since differs. */
  private watching: { before: PlanView | null; changed: boolean } | null = null;

  constructor(private readonly options: UpgradeOptions) {
    options.subscription.onChange((view) => {
      if (this.watching?.before && differs(view, this.watching.before)) this.watching.changed = true;
    });
  }

  /** Whether the buttons can do anything: in a build with a backend, yes. */
  view(): UpgradeView {
    return this.options.api ? { open: true, message: null } : SUBSCRIPTIONS_SOON;
  }

  /**
   * Opens Stripe's page for `action` (for `plan`, where it buys one: the trial's Pro by default,
   * billed each `interval` for Pro: monthly by default) in the browser, and says so, or says in
   * words why it couldn't.
   */
  async start(action: UpgradeAction, plan?: Plan, interval?: "month" | "year"): Promise<UpgradeView> {
    const { api } = this.options;
    if (!api) return SUBSCRIPTIONS_SOON;
    if (!this.options.signedIn()) return { open: true, message: msg("Sign in to your OneProfile account first.") };
    if (action === "confirm-payment") {
      const url = this.options.runConfirmation?.() ?? null;
      if (!url) return { open: true, message: msg("There's no payment to confirm now. Start the run again.") };
      await this.options.openUrl(url);
      return { open: true, message: msg("Stripe's page opened in your browser. Once you've confirmed the payment there, start the run again.") };
    }
    const checkout = action === "subscribe" || action === "switch";
    let link: BillingLink;
    let before: PlanView | null;
    try {
      [link, before] = await Promise.all([
        checkout ? api.post<BillingLink>("/billing/checkout", { plan: plan ?? "pro", ...(interval ? { interval } : {}) }, { timeoutMs: BILLING_TIMEOUT_MS }) : api.post<BillingLink>("/billing/portal", {}, { timeoutMs: BILLING_TIMEOUT_MS }),
        this.options.subscription.current({ timeoutMs: 5000, retries: 1 }).catch(() => null),
      ]);
    } catch (err) {
      return { open: true, message: problemOf(err) };
    }
    if (!link?.url || !/^https:\/\//.test(link.url)) return { open: true, message: problemOf(null) };
    await this.options.openUrl(link.url);
    this.watch(before);
    const portal = !checkout || link.opens === "portal";
    return {
      open: true,
      message: action === "update-card"
        ? msg("Stripe's billing page opened in your browser. Once your card is updated there, start the run again.")
        : portal && action === "switch" && interval
        ? interval === "year" ? msg("Stripe's billing page opened in your browser. Confirm the move to yearly billing there, and it shows here within a minute.") : msg("Stripe's billing page opened in your browser. Confirm the move to monthly billing there, and it shows here within a minute.")
        : portal
        ? msg("Stripe's billing page opened in your browser. What you change there shows here within a minute.")
        : plan === "run"
          ? msg("Stripe Checkout opened in your browser. Your plan shows here once your card is saved.")
          : msg("Stripe Checkout opened in your browser. Your plan shows here once your payment goes through."),
    };
  }

  /**
   * What Pro's move to its other interval comes to now (GET /billing/switch), for the Account
   * card's Switch to say before Stripe's portal confirms it; null where there's no move to make
   * (409 no_switch), offline, or an answer that doesn't say: the Switch then says no amount.
   */
  async quote(): Promise<SwitchQuoteView | null> {
    const { api } = this.options;
    if (!api || !this.options.signedIn()) return null;
    try {
      return quoteOf(await api.get<SwitchQuote | undefined>("/billing/switch", { timeoutMs: 10_000, retries: 1 }));
    } catch {
      return null;
    }
  }

  /** Asks GET /me again on the schedule (each answer goes to the card), until it says something other than `before`, or another watch starts. */
  private watch(before: PlanView | null): void {
    const schedule = this.options.schedule ?? WATCH_SCHEDULE;
    const later = this.options.later ?? ((work, ms) => void setTimeout(work, ms).unref?.());
    const watching = { before, changed: false };
    this.watching = watching;
    const tick = (step: number) => {
      if (this.watching !== watching) return;
      if (watching.changed || step >= schedule.length) {
        this.watching = null;
        return;
      }
      later(() => void this.options.subscription.refresh().then(() => tick(step + 1)), schedule[step] ?? 0);
    };
    tick(0);
  }
}

/** The quote as GET /billing/switch answered it; null for an answer that isn't one. */
function quoteOf(answer: SwitchQuote | undefined): SwitchQuoteView | null {
  const cents = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  const time = (value: unknown): value is string => typeof value === "string" && !Number.isNaN(Date.parse(value));
  if (!answer || (answer.interval !== "month" && answer.interval !== "year")) return null;
  const { priceCents, unusedCents, dueCents, creditCents, renewsAt, at } = answer;
  if (![priceCents, unusedCents, dueCents, creditCents].every(cents) || !time(renewsAt) || !time(at)) return null;
  return { interval: answer.interval, priceCents, unusedCents, dueCents, creditCents, renewsAt, at };
}

/** Whether the account's plan, state or billing changed between two answers. */
function differs(a: PlanView, b: PlanView): boolean {
  return a.state !== "unknown" && (a.state !== b.state || a.plan !== b.plan || a.periodEnd !== b.periodEnd || a.cancelAtPeriodEnd !== b.cancelAtPeriodEnd || a.graceEndsAt !== b.graceEndsAt || a.followedBy !== b.followedBy || a.interval !== b.interval);
}

/** Why a billing request didn't open Stripe's page, in words. */
function problemOf(err: unknown): string {
  if (err instanceof ApiError && (err.kind === "network" || err.kind === "timeout")) return msg("Can't reach OneProfile's server. Check your internet connection and try again.");
  if (err instanceof ApiError && err.code === "terms_required") return msg("Accept the Terms of Service and Privacy Policy first.");
  if (err instanceof ApiError && err.code === "account_disabled") return msg("This account is turned off, so it can't subscribe.");
  if (err instanceof ApiError && err.code === "no_billing_account") return msg("There's no subscription to manage yet: subscribe first.");
  if (err instanceof ApiError && err.code === "billing_exempt") return msg("This account isn't billed: there's nothing to pay.");
  if (err instanceof ApiError && err.code === "business_not_invited") return msg("OneProfile Business is by invitation only.");
  if (err instanceof ApiError && err.code === "business_invited") return msg("This account is invited to OneProfile Business: subscribe to Business instead.");
  if (err instanceof ApiError && err.code === "device_removed") return msg("This computer was removed from your account.");
  if (err instanceof ApiError && err.code === "plan_too_small") {
    const { plan, maxDevices, maxProfiles, devices, profiles } = err.details;
    const name = plan === "pro" ? "OneProfile Pro" : plan === "business" ? "OneProfile Business" : "OneProfile Run";
    // People can't be removed: an account with more than the plan's stays on Run, which takes any number.
    if (typeof maxProfiles === "number" && typeof profiles === "number" && profiles > maxProfiles) {
      return msg("{plan} allows {max} people's profiles, and this account has {count}, so it stays on OneProfile Run, which allows any number.", { plan: name, max: maxProfiles, count: profiles });
    }
    const computers = typeof maxDevices === "number" ? msgn(maxDevices, "{n} computer", "{n} computers") : msg("fewer computers");
    return typeof devices === "number"
      ? msg("{plan} allows {@computers}, and this account has {count}. Remove a computer from your account first, then switch.", { plan: name, computers, count: devices })
      : msg("{plan} allows {@computers}. Remove a computer from your account first, then switch.", { plan: name, computers });
  }
  return msg("Stripe's page couldn't be opened. Try again in a moment.");
}
