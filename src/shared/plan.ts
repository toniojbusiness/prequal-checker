import type { PlanView, UpgradeAction } from "./types";

const NAMES = { starter: "Starter", pro: "Pro" } as const;

/**
 * The plans' prices, as the terms of service give them (legal/terms-of-service.md, section 4): for
 * saying what subscribing costs. Stripe charges what its prices say (backend/scripts/stripeSetup.ts
 * makes them); a test keeps these the terms'.
 */
export const PLAN_PRICES = { starter: "$39.99", pro: "$59.95" } as const;

/** Where the terms say to reach us (legal/terms-of-service.md, section 3). */
export const SUPPORT = "message us on Reddit: u/tonioreign";

/**
 * A button of the card's: what it asks for (UpgradeService), and for a purchase, the plan and
 * what it covers (the button's tooltip and, with its label, its accessible name).
 */
export interface PlanAction {
  kind: UpgradeAction;
  label: string;
  plan?: "starter" | "pro";
  detail?: string;
}

/** Subscribe to either plan, each button saying what it costs and covers: Starter first, Pro the main one. */
const SUBSCRIBE_ACTIONS: readonly PlanAction[] = [
  { kind: "subscribe", label: `Starter · ${PLAN_PRICES.starter}/mo · 1 computer`, plan: "starter", detail: `${PLAN_PRICES.starter} a month for 1 computer and 1 person` },
  { kind: "subscribe", label: `Pro · ${PLAN_PRICES.pro}/mo · 2 computers`, plan: "pro", detail: `${PLAN_PRICES.pro} a month for 2 computers and 2 people` },
];

/**
 * What the Account card says about the account, from the backend's answer (PlanView): a panel
 * with a title, what it means and what to do, a time counted down to, and the buttons that help
 * (a plan to subscribe to, Resubscribe, Fix payment); or, for a paid plan in good standing (with
 * Manage), the owner's account or a tester's, a line ("Pro plan · renews Nov 13", "Owner ·
 * unrestricted, never billed", "Pro tester · through Nov 30"). An explanation only: the backend decides what the
 * account may do, at every request.
 */
export interface PlanStatus {
  kind: "trial" | "active" | "past-due" | "paused" | "cancelled" | "trial-ended" | "trial-used" | "unidentified" | "no-plan" | "subscription-ended" | "disabled" | "owner" | "tester" | "tester-ended";
  /** Its colour: info (the trial, a cancelled plan still on), ok (paid), warn (act soon), danger (not usable). */
  tone: "info" | "ok" | "warn" | "danger";
  /** The card's pill. */
  pill: string;
  title: string;
  text: string;
  /** When the time shown counts down to, on this computer's clock (countdown()): the trial's end, or the payment's grace. */
  until: number | null;
  /** Its buttons, the main one last: the last is drawn as the primary one. */
  actions: readonly PlanAction[];
  /** A line in the folded card, not a panel. */
  line: boolean;
}

/** How dates are written: the computer's own locale and time zone, but in tests. */
export interface DateFormat {
  locale?: string;
  timeZone?: string;
}

/**
 * The card's account status for `view`, or null when there is nothing to say yet: no answer, or
 * the terms to accept first (the card's terms form says that). A reason the app doesn't know is
 * said by the state alone.
 */
export function planStatus(view: PlanView, now: number = Date.now(), format: DateFormat = {}): PlanStatus | null {
  if (view.state === "unknown" || view.reason === "terms_required") return null;
  const name = view.plan ? NAMES[view.plan] : null;
  const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(format.locale, { month: "short", day: "numeric", timeZone: format.timeZone }) : null);
  const at = (iso: string | null) => (iso ? `${day(iso)} at ${new Date(iso).toLocaleTimeString(format.locale, { hour: "numeric", minute: "2-digit", timeZone: format.timeZone })}` : null);
  const base = { until: null, actions: [], line: false } as const;
  switch (view.state) {
    case "TRIAL": {
      const ends = at(view.trialEnd);
      return {
        ...base,
        kind: "trial",
        tone: "info",
        pill: "Trial",
        title: `${name ?? "Free"} trial`,
        text: `All of ${name ?? "OneProfile"}, free${ends ? ` until ${ends}` : " for now"}. Subscribe to keep using it after that.`,
        until: view.trialEndsAt,
        actions: SUBSCRIBE_ACTIONS,
      };
    }
    case "ACTIVE": {
      const renews = day(view.periodEnd);
      return { ...base, kind: "active", tone: "ok", pill: "Signed in", title: `${name ?? "Your"} plan`, text: renews ? (view.cancelAtPeriodEnd ? `ends ${renews}` : `renews ${renews}`) : "active", line: true, actions: [{ kind: "manage", label: "Manage" }] };
    }
    case "PAST_DUE": {
      const fix = [{ kind: "fix-payment", label: "Fix payment" }] as const;
      if (!view.allowed) {
        return { ...base, kind: "paused", tone: "danger", pill: "Paused", title: `${name ?? "Your plan"} is paused`, text: "Your payment is more than 3 days late, so OneProfile is paused on this account. Update your payment method to turn it back on.", actions: fix };
      }
      const grace = at(view.graceEndsAt);
      const graceEndsAt = view.graceEndsAt ? Date.parse(view.graceEndsAt) : null;
      return {
        ...base,
        kind: "past-due",
        tone: "warn",
        pill: "Payment issue",
        title: "Payment didn't go through",
        text: `We couldn't take this month's payment for ${name ?? "your plan"}. OneProfile keeps working ${grace ? `until ${grace}` : "for 3 days"} while you update your payment method.`,
        until: graceEndsAt,
        actions: fix,
      };
    }
    case "CANCELLED": {
      const ends = day(view.periodEnd);
      if (!view.allowed) return ended(base, name, ends);
      return {
        ...base,
        kind: "cancelled",
        tone: "info",
        pill: "Cancelled",
        title: "Subscription cancelled",
        text: `${name ?? "Your plan"} stays on ${ends ? `until ${ends}` : "until the end of the month you paid for"}, and you won't be charged again. Resubscribe to keep it after that.`,
        actions: [{ kind: "resubscribe", label: "Resubscribe" }],
      };
    }
    case "EXPIRED": {
      const expired = { ...base, tone: "warn", pill: "Expired", actions: SUBSCRIBE_ACTIONS } as const;
      if (view.reason === "trial_ended") {
        const ended = at(view.trialEnd);
        return { ...expired, kind: "trial-ended", title: "Your free trial has ended", text: `It ended${ended ? ` on ${ended}` : ""}. Subscribe to keep using OneProfile.` };
      }
      if (view.reason === "subscription_ended") return ended(base, name, day(view.periodEnd));
      if (view.reason === "trial_used_on_this_computer") {
        return { ...expired, kind: "trial-used", title: "No free trial on this computer", text: "This computer already had OneProfile's free trial, on another account, and each computer gets one. Subscribe to use OneProfile." };
      }
      if (view.reason === "computer_unidentified") {
        return { ...expired, kind: "unidentified", title: "Your free trial couldn't start", text: "OneProfile couldn't identify this computer, which the free trial needs. Restart OneProfile to try again, or subscribe." };
      }
      if (view.reason === "tester_ended") {
        return { ...expired, kind: "tester-ended", title: "Your tester access has ended", text: "Thanks for testing OneProfile. To keep using it, subscribe." };
      }
      return { ...expired, kind: "no-plan", title: "No plan yet", text: "Subscribe to use OneProfile." };
    }
    case "DISABLED":
      return { ...base, kind: "disabled", tone: "danger", pill: "Turned off", title: "This account is turned off", text: `OneProfile can't be used with it. If you think that's a mistake, ${SUPPORT}.` };
    case "OWNER":
      return { ...base, kind: "owner", tone: "ok", pill: "Owner", title: "Owner", text: "unrestricted, never billed", line: true };
    case "TESTER":
      return { ...base, kind: "tester", tone: "ok", pill: "Tester", title: `${name ?? "Pro"} tester`, text: view.testerEndsAt ? `through ${lastDay(view.testerEndsAt, now, format)}` : "no end date", line: true };
  }
}

/**
 * The last day an access that ends at `endsAt` covers: "Nov 30" for an end at the first moment of
 * Dec 1 (as the Admin view's Testers panel sets them), with the year when it isn't `now`'s.
 */
export function lastDay(endsAt: string, now: number = Date.now(), format: DateFormat = {}): string {
  const at = new Date(Date.parse(endsAt) - 1);
  if (Number.isNaN(at.getTime())) return "its end";
  const year = (date: Date) => date.toLocaleDateString(format.locale, { year: "numeric", timeZone: format.timeZone });
  return at.toLocaleDateString(format.locale, { month: "short", day: "numeric", timeZone: format.timeZone, ...(year(at) === year(new Date(now)) ? {} : { year: "numeric" }) });
}

/** A subscription whose time is over: cancelled, or ended. */
function ended(base: Pick<PlanStatus, "until" | "line">, name: string | null, ends: string | null): PlanStatus {
  return { ...base, kind: "subscription-ended", tone: "warn", pill: "Expired", title: "Your subscription has ended", text: `${name ?? "Your plan"} ended${ends ? ` on ${ends}` : ""}. Subscribe again to keep using OneProfile.`, actions: SUBSCRIBE_ACTIONS };
}

/** The time left until `until`: "1 day 4 h left", "23 h 12 min left", "12 min 05 s left", "40 s left", or "Ending now" once it is up (until the backend says what it is then). */
export function countdown(until: number, now: number = Date.now()): string {
  const s = Math.ceil((until - now) / 1000);
  if (s <= 0) return "Ending now";
  const days = Math.floor(s / 86_400);
  const hours = Math.floor((s % 86_400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = s % 60;
  if (days) return `${days} day${days === 1 ? "" : "s"}${hours ? ` ${hours} h` : ""} left`;
  if (hours) return `${hours} h ${minutes} min left`;
  if (minutes) return `${minutes} min ${String(seconds).padStart(2, "0")} s left`;
  return `${seconds} s left`;
}
