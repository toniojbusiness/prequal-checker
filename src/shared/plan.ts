import type { PlanView, ProfileClaimView, ProfileLimit, SwitchQuoteView, UpgradeAction } from "./types";

const NAMES = { pro: "Pro", run: "Run", business: "Business" } as const;

/**
 * The plans' prices, as the terms of service give them (legal/terms-of-service.md, section 4): for
 * saying what each costs, OneProfile Pro's a month and a year, and OneProfile Run's a run of one
 * profile. Stripe charges what the backend asks (Pro's prices, backend/scripts/stripeSetup.ts;
 * Run's amount, backend/src/lib/payments.ts); a test keeps these the terms'.
 */
export const PLAN_PRICES = { pro: "$199", proYearly: "$699", run: "$50" } as const;

/** What Pro yearly saves on twelve months of monthly Pro, in whole percent, rounded down: "70%". */
export const YEARLY_SAVING = `${Math.floor(100 - (100 * Number(PLAN_PRICES.proYearly.slice(1))) / (12 * Number(PLAN_PRICES.pro.slice(1))))}%`;

/** What a referral earns the friend whose code it was, as the terms give it (legal/terms-of-service.md, section 6): taken off their next charges. */
export const REFERRAL_CREDIT = "$50";

/** What Run charges, in a line: a button's, and the Run plan's. */
const RUN_CHARGE = `${PLAN_PRICES.run} per profile per run, charged when the run starts`;

/** What a run is, in a line under the plans' buttons: what OneProfile Run bills for (backend/src/lib/runs.ts). */
export const RUN_EXPLAINED = "One run is one YOLO pass over all sections for one profile, or one site run alone. Running its sites again within 24 hours is included.";

/** The free trial's sign-ups, as the terms give them (legal/terms-of-service.md, section 5): what's said before the backend counts them. */
export const TRIAL_SIGNUPS = 30;

/** From how many sign-ups left the trial's panel turns to the warning colour. */
const TRIAL_FEW_LEFT = 3;

/** The trial's sign-ups left, in words: "Free trial: 27 of 30 sign-ups left". */
export function trialLeft(left: number, total: number = TRIAL_SIGNUPS): string {
  return `Free trial: ${left} of ${total} sign-up${total === 1 ? "" : "s"} left`;
}

/** Why a site can't run on the free trial: it covers sign-ups and simple sign-ups. */
export const TRIAL_SIGNUPS_ONLY = "Your free trial covers sign-ups and simple sign-ups. Prequalifications and quotes need a plan: choose one from your Account.";

/** No limit known: Add profile never waits (the backend still refuses a profile past the plan's). */
export const NO_PROFILE_LIMIT: ProfileLimit = { max: null, tester: false, used: null };

/** The limit on profiles `view` (GET /me's answer) says: none on any plan, the trial's too; a tester's 2, or what the owner set (docs/profile-limits.md); and the people the account has. */
export function profileLimitOf(view: PlanView): ProfileLimit {
  return { max: view.maxProfiles, tester: view.role === "tester", used: view.profilesUsed ?? null };
}

/**
 * The people the account has, as far as is known: the backend's count (every computer's), or this
 * computer's `count` profiles with details saved where they are more (saved while it couldn't be
 * asked).
 */
export function peopleIn(limit: ProfileLimit, count: number): number {
  return Math.max(count, limit.used ?? 0);
}

/** Whether `count` profiles here, or the account's people, already take all the people `limit` covers, so another can't be added. */
export function atProfileLimit(limit: ProfileLimit, count: number): boolean {
  return limit.max !== null && peopleIn(limit, count) >= limit.max;
}

/** Whose limit it is, in words: a tester's access, or the plan's (an owner's limit on a customer's account). */
function whoseLimit(limit: { tester?: boolean }): string {
  return limit.tester ? "Your tester access" : "Your plan";
}

/** A number of people, in words: "1 person", "3 people". */
const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

/** What the limit covers, in a sentence: "Your tester access covers 3 people." (an import's note says what that leaves room for). */
export function coversNote(limit: ProfileLimit): string {
  return `${whoseLimit(limit)} covers ${people(limit.max ?? 0)}.`;
}

/**
 * What Add profile says while it waits at the limit: "Your tester access covers 3 people, and all 3
 * are in use.", or the account's people where a limit lowered below them leaves more ("and 4 are in use").
 */
export function profileLimitNote(limit: ProfileLimit): string {
  const max = limit.max ?? 0;
  const has = limit.used ?? 0;
  const inUse = has > max ? `${has} are` : max === 1 ? "it is" : max === 2 ? "both are" : `all ${max} are`;
  return `${whoseLimit(limit)} covers ${people(max)}, and ${inUse} in use.`;
}

/** The profile card's count, where the account has a limit: "Profiles: 2 of 3"; null with none. */
export function profilesCount(limit: ProfileLimit, count: number): string | null {
  return limit.max === null ? null : `Profiles: ${peopleIn(limit, count)} of ${limit.max}`;
}

/**
 * Why a profile's details weren't saved (docs/profile-limits.md): they are another person, and the
 * people the access covers are all in use (POST /profiles/claim's refusal).
 */
export function saveRefusal(view: Pick<ProfileClaimView, "max" | "tester">): string {
  const max = view.max ?? 0;
  return `These details are a different person, and ${whoseLimit(view).toLowerCase()} covers ${people(max)}, ${max === 1 ? "already in use" : max === 2 ? "both in use" : "all in use"}. They weren't saved: change the name, date of birth or SSN back.`;
}

/** The action that swaps the person a profile is for one of the plan's (POST /profiles/claim `swap`). */
export const REPLACE_PERSON = "Replace this person";

/** The person swaps a plan allows, in words: "1 of your 2 person swaps", "a person swap" with no number known. */
function swapsOf(view: Pick<ProfileClaimView, "swapsPer30Days">): string {
  const n = view.swapsPer30Days;
  return typeof n === "number" ? `1 of your ${n} person swap${n === 1 ? "" : "s"}` : "a person swap";
}

/**
 * Why the profile `view` names didn't run, as its person isn't one the access covers (a tester's: a
 * profile edited into another person, or a new one, past its people), and what helps: Replace this
 * person (one of its person swaps in 30 days), or with none left when the next is free, or with every
 * person in another profile here, removing one.
 */
export function claimRefusal(view: ProfileClaimView, format: DateFormat = {}): string {
  const max = view.max ?? 0;
  const head = `${view.tester ? "Your tester access covers" : "Your plan covers"} ${max} ${max === 1 ? "person" : "people"}, and ${view.profile} is a different person.`;
  if (!view.replaceable) return `${head} Your other profiles here are the ${max === 1 ? "person" : "people"} it covers: remove one first.`;
  if (view.swapsLeft === 0) {
    const next = view.nextSwapAt && !Number.isNaN(Date.parse(view.nextSwapAt)) ? new Date(view.nextSwapAt).toLocaleDateString(format.locale, { month: "short", day: "numeric", timeZone: format.timeZone }) : null;
    return `${head} You've used your person swaps for the last 30 days${next ? `: the next is free on ${next}` : ""}. Change the profile back first.`;
  }
  return `${head} To run them, use ${REPLACE_PERSON} on your Account: it uses ${swapsOf(view)} in 30 days.`;
}

/** What Replace this person asks before it swaps: which person it replaces, and that it uses a swap. */
export function replaceQuestion(view: ProfileClaimView): string {
  const left = typeof view.swapsLeft === "number" && typeof view.swapsPer30Days === "number" ? ` You have ${view.swapsLeft} of ${view.swapsPer30Days} left.` : "";
  return `Replace a person with ${view.profile}? ${view.profile} takes the place of the person this profile was before, or of one no other profile here is, who then can't run. It uses ${swapsOf(view)} in 30 days, and can't be undone.${left}`;
}

/** Where the terms say to reach us (legal/terms-of-service.md, section 3). */
export const SUPPORT = "message us on Telegram: @toniojx";

/**
 * A button of the card's: what it asks for (UpgradeService), and for a purchase, the plan and
 * what it covers (the button's tooltip and, with its label, its accessible name).
 */
export interface PlanAction {
  kind: UpgradeAction;
  label: string;
  plan?: "pro" | "run" | "business";
  /** How often Pro is billed: each month (where none is given) or each year. */
  interval?: "month" | "year";
  detail?: string;
}

/**
 * Subscribe to a plan, each button saying what it costs and covers, the same facts for each (the
 * terms' table): Run first, then Pro yearly beside Pro monthly, the main one.
 */
const SUBSCRIBE_ACTIONS: readonly PlanAction[] = [
  { kind: "subscribe", label: `OneProfile Run · ${RUN_CHARGE}`, plan: "run", detail: `${RUN_CHARGE}, on the card you save, for 1 computer and any number of profiles` },
  { kind: "subscribe", label: `OneProfile Pro yearly · ${PLAN_PRICES.proYearly}/yr · save ${YEARLY_SAVING}, 2 computers · unlimited profiles`, plan: "pro", interval: "year", detail: `${PLAN_PRICES.proYearly} a year, ${YEARLY_SAVING} less than monthly, for 2 computers and any number of profiles` },
  { kind: "subscribe", label: `OneProfile Pro · ${PLAN_PRICES.pro}/mo · 2 computers · unlimited profiles`, plan: "pro", detail: `${PLAN_PRICES.pro} a month for 2 computers and any number of profiles` },
];

/**
 * A move from a paid plan: to the other plan (a checkout of it), to Pro's 2 computers, monthly or
 * yearly, or to Run's runs once the Pro period paid for ends; or Pro between monthly and yearly (the
 * customer portal's confirmation of it, at once: the terms, section 6).
 */
export const SWITCH_ACTIONS: Readonly<Record<"pro" | "proYearly" | "run" | "yearly" | "monthly", PlanAction>> = {
  pro: { kind: "switch", label: "Switch to Pro", plan: "pro", detail: `${PLAN_PRICES.pro} a month for 2 computers and any number of profiles` },
  proYearly: { kind: "switch", label: "Switch to Pro yearly", plan: "pro", interval: "year", detail: `${PLAN_PRICES.proYearly} a year, ${YEARLY_SAVING} less than monthly, for 2 computers and any number of profiles` },
  run: { kind: "switch", label: "Switch to Run", plan: "run", detail: `${RUN_CHARGE}, for 1 computer and any number of profiles, from the end of the Pro month you paid for` },
  yearly: { kind: "switch", label: "Switch to yearly", plan: "pro", interval: "year", detail: `${PLAN_PRICES.proYearly} a year instead of ${PLAN_PRICES.pro} a month, ${YEARLY_SAVING} less: charged now, less the unused part of this month` },
  monthly: { kind: "switch", label: "Switch to monthly", plan: "pro", interval: "month", detail: `${PLAN_PRICES.pro} a month instead of ${PLAN_PRICES.proYearly} a year: the unused part of your year is credited to your monthly charges` },
};

/**
 * A Pro subscription's Switch to `to`, the other interval, saying what it comes to now where the
 * backend quoted it (GET /billing/switch: Stripe's preview of the move, as the portal makes it):
 * what is paid today, and what happens, at once and from today. Without a quote (asked, or the
 * backend couldn't say), the switch as SWITCH_ACTIONS says it, and the portal shows the amounts.
 * `day` writes the renewal's date.
 */
export function intervalSwitch(to: "month" | "year", quote: SwitchQuoteView | null, day: (iso: string) => string | null = () => null): PlanAction {
  const plain = to === "year" ? SWITCH_ACTIONS.yearly : SWITCH_ACTIONS.monthly;
  if (quote?.interval !== to) return plain;
  const renews = day(quote.renewsAt);
  const price = dollars(quote.priceCents);
  const unused = dollars(quote.unusedCents);
  // Credit on the account before (a referral's) pays what the move's own credit doesn't.
  const balance = quote.creditCents ? 0 : Math.max(0, quote.priceCents - quote.unusedCents - quote.dueCents);
  const andBalance = balance ? ` and ${dollars(balance)} of your account's credit` : "";
  const charged = quote.dueCents ? `${dollars(quote.dueCents)} is charged now` : "nothing is charged now";
  if (to === "year") {
    // A discount on the subscription comes off the year too: free, or less than the month's unused part, which leaves credit.
    const year = quote.priceCents ? `${price} for the year` : "the year free with your discount";
    const left = quote.creditCents ? `, and the ${dollars(quote.creditCents)} left is credit that pays your next charges (it isn't paid back as money)` : "";
    return {
      ...plain,
      label: `Switch to yearly · ${quote.dueCents ? `pay ${dollars(quote.dueCents)} today` : "nothing to pay today"}`,
      detail: `Pro yearly from today, instead of ${PLAN_PRICES.pro} a month: ${year}, less ${unused} for the unused part of this month${andBalance}, so ${charged}${left}. Your year starts today${renews ? ` and renews ${renews}` : ""}.`,
    };
  }
  // The year's unused part pays the first month, from today (free with a discount); what is left of it pays the months after.
  const pays = quote.creditCents ? (quote.priceCents ? `pays this month's ${price}, and the ${dollars(quote.creditCents)} left pays the months after` : `pays the months after, this month free with your discount`) : `pays ${unused} of this month's ${price}${andBalance}`;
  return {
    ...plain,
    label: quote.creditCents ? `Switch to monthly · ${unused} credit` : `Switch to monthly · ${quote.dueCents ? `pay ${dollars(quote.dueCents)} today` : "nothing to pay today"}`,
    detail: `Pro monthly from today, instead of ${PLAN_PRICES.proYearly} a year: the unused part of your year, ${unused}, becomes credit that ${pays}, so ${charged}. The credit isn't paid back as money.${renews ? ` Your first month renews ${renews}.` : ""}`,
  };
}

/**
 * OneProfile Business's checkout, at the monthly price the owner agreed for the account (null where
 * the backend didn't say): the one plan an invited account is offered.
 */
export function businessAction(priceCents: number | null): PlanAction {
  const price = priceCents === null ? "your agreed price" : `${dollars(priceCents)}/mo`;
  return { kind: "subscribe", label: `OneProfile Business · ${price} · unlimited computers and profiles`, plan: "business", detail: `${priceCents === null ? "The price agreed with you" : `${dollars(priceCents)} a month`} for any number of computers and profiles, several in use at once` };
}

/** A plan button's terms in lines, broken after each comma ("$50 per profile per run," over "charged when the run starts"): never mid-phrase at the sidebar's width. */
export function termLines(terms: string): string[] {
  return terms.split(/(?<=,) /);
}

/** What `cents` comes to, in dollars: "$19.98", "$1,250.00"; with `whole`, whole dollars without cents, as the plans' prices are written: "$100". */
export const dollars = (cents: number, whole = false) => {
  const digits = whole && cents % 100 === 0 ? 0 : 2;
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};

/** A Run account's runs this month and what they were charged: "2 runs this month · $100 charged"; null where the backend didn't say. */
export function runsSoFar(usage: PlanView["usage"]): string | null {
  if (!usage) return null;
  if (!usage.runs) return "No runs yet this month";
  return `${usage.runs} run${usage.runs === 1 ? "" : "s"} this month · ${dollars(usage.chargedCents ?? usage.runs * usage.centsPerRun, true)} charged`;
}

/**
 * A renewal with a discount on it, in words, for the plan's line: "free until Nov 13, 2027 · next
 * charge $0 on Nov 13", "20% off until Jan 13 · next charge $159.20 on Nov 13", "20% off · renews
 * Nov 13" (Stripe's charge unknown); null where the renewal on `renews` has none (or none left).
 */
function discountedRenewal(view: PlanView, renews: string, day: (iso: string | null) => string | null): string | null {
  const discount = view.discount;
  if (!discount || (discount.until && view.periodEnd && Date.parse(discount.until) <= Date.parse(view.periodEnd))) return null;
  const off = discount.percentOff === 100 ? "free" : discountWords(discount);
  const charge = typeof view.nextChargeCents === "number" ? `next charge ${dollars(view.nextChargeCents, true)} on ${renews}` : `renews ${renews}`;
  return `${off}${discount.until ? ` until ${day(discount.until)}` : ""} · ${charge}`;
}

/** A promo code's discount, in words: "20% off", "$10 off". */
export function discountWords(promotion: { percentOff: number | null; amountOffCents: number | null }): string {
  return promotion.percentOff !== null ? `${promotion.percentOff}% off` : `${dollars(promotion.amountOffCents ?? 0, true)} off`;
}

/** What a Run account's promo code takes off, in words: "20% off your next run", "$10 off each run until Jan 14". */
export function promotionWords(promotion: { percentOff: number | null; amountOffCents: number | null; duration: string; until: string | null }): string {
  const until = promotion.until && !Number.isNaN(Date.parse(promotion.until)) ? new Date(promotion.until).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : null;
  return promotion.duration === "once" ? `${discountWords(promotion)} your next run` : `${discountWords(promotion)} each run${until ? ` until ${until}` : ""}`;
}

/**
 * What the Account card says about the account, from the backend's answer (PlanView): a panel
 * with a title, what it means and what to do, a time counted down to, and the buttons that help
 * (a plan to subscribe to, Resubscribe, Fix payment); or, for a paid plan in good standing (with
 * Manage, and a switch to the other plan, or Pro the other way), the owner's account or a
 * tester's, a line ("Pro plan · renews Nov 13", "Pro yearly · renews Oct 17, 2027", "Pro plan ·
 * free until Nov 13, 2027 · next charge $0 on Nov 13", "Run plan · $50 a run", "Pro plan · Run
 * from Nov 13", "Owner · unrestricted, never billed", "Pro tester · through Nov 30"). An explanation only: the backend decides what the
 * account may do, at every request.
 */
export interface PlanStatus {
  kind: "trial" | "active" | "switching" | "past-due" | "paused" | "cancelled" | "ending" | "trial-ended" | "trial-used" | "unidentified" | "no-plan" | "subscription-ended" | "business-invited" | "business-ended" | "disabled" | "owner" | "tester" | "tester-ended";
  /** Its colour: info (the trial, a cancelled plan still on), ok (paid), warn (act soon: the trial's last sign-ups, a failed payment), danger (not usable). */
  tone: "info" | "ok" | "warn" | "danger";
  /** The card's pill. */
  pill: string;
  title: string;
  text: string;
  /** When the time shown counts down to, on this computer's clock (countdown()): a failed payment's grace. */
  until: number | null;
  /** Its buttons, the main one last: the last is drawn as the primary one. */
  actions: readonly PlanAction[];
  /** A line under the buttons: what a run is, where Run's button is one of them; or a Run plan's runs this month and what they were charged, or a switch to Run's terms, under its line. */
  note: string | null;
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
export function planStatus(view: PlanView, now: number = Date.now(), format: DateFormat = {}, quote: SwitchQuoteView | null = null): PlanStatus | null {
  if (view.state === "unknown" || view.reason === "terms_required") return null;
  const name = view.plan ? NAMES[view.plan] : null;
  // With its year where it isn't this one's: a yearly Pro's renewal, a year ahead.
  const year = (date: Date) => date.toLocaleDateString(format.locale, { year: "numeric", timeZone: format.timeZone });
  const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(format.locale, { month: "short", day: "numeric", timeZone: format.timeZone, ...(year(new Date(iso)) === year(new Date(now)) ? {} : { year: "numeric" }) }) : null);
  // What a Pro subscription's paid period is: a year, billed yearly; otherwise a month.
  const yearly = view.interval === "year";
  const period = yearly ? "year" : "month";
  const at = (iso: string | null) => (iso ? `${day(iso)} at ${new Date(iso).toLocaleTimeString(format.locale, { hour: "numeric", minute: "2-digit", timeZone: format.timeZone })}` : null);
  const base = { until: null, actions: [], line: false, note: null } as const;
  const subscribe = { actions: SUBSCRIBE_ACTIONS, note: RUN_EXPLAINED } as const;
  switch (view.state) {
    case "TRIAL": {
      const total = view.trialSignups ?? TRIAL_SIGNUPS;
      const left = Math.min(view.trialSignupsLeft ?? total, total);
      return {
        ...base,
        kind: "trial",
        tone: left <= TRIAL_FEW_LEFT ? "warn" : "info",
        pill: "Trial",
        title: trialLeft(left, total),
        text: left
          ? "Sign-ups and simple sign-ups, for any number of profiles. Prequalifications and quotes need a plan: subscribe any time."
          : "Its last sign-ups are finishing. Choose a plan to keep using OneProfile.",
        ...subscribe,
      };
    }
    case "ACTIVE": {
      const renews = day(view.periodEnd);
      // Run's runs are each charged as they start, nothing renewing; Pro renews, paid ahead.
      const renewal = renews ? (view.cancelAtPeriodEnd ? `ends ${renews}` : (discountedRenewal(view, renews, day) ?? `renews ${renews}`)) : "active";
      const when = view.plan === "run" ? `${PLAN_PRICES.run} a run` : renewal;
      // From Run, Pro either way; from Pro, Run (once its period paid for ends), and Pro the other way.
      const toRun = yearly ? { ...SWITCH_ACTIONS.run, detail: SWITCH_ACTIONS.run.detail?.replace("Pro month", "Pro year") } : SWITCH_ACTIONS.run;
      // Pro the other way: with what it comes to now, where the backend quoted it.
      const otherWay = intervalSwitch(yearly ? "month" : "year", view.cancelAtPeriodEnd ? null : quote, day);
      const others = view.plan === "run" ? [SWITCH_ACTIONS.pro, SWITCH_ACTIONS.proYearly] : view.plan === "pro" ? [toRun, otherWay] : [];
      return {
        ...base,
        kind: "active",
        tone: "ok",
        pill: "Signed in",
        // "Pro yearly · renews Oct 17, 2027": short enough for the line beside Manage.
        title: view.plan === "pro" && yearly ? "Pro yearly" : `${name ?? "Your"} plan`,
        text: when,
        line: true,
        actions: [...others, { kind: "manage", label: "Manage" }],
        note: view.plan === "run" ? runsSoFar(view.usage) : null,
      };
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
        text: `We couldn't take this ${period}'s payment for ${name ?? "your plan"}. OneProfile keeps working ${grace ? `until ${grace}` : "for 3 days"} while you update your payment method.`,
        until: graceEndsAt,
        actions: fix,
      };
    }
    case "CANCELLED": {
      const ends = day(view.periodEnd);
      if (!view.allowed) return ended(base, name, ends);
      // Switching to Run: Pro's month paid for runs on, then Run, its card saved already.
      // Business access the owner ended at the period's end: it stays on until then, and can't be renewed.
      if (view.plan === "business" && view.businessEndsAt) {
        const until = day(view.businessEndsAt);
        return { ...base, kind: "ending", tone: "info", pill: "Ending", title: "OneProfile Business is ending", text: `It stays on ${until ? `until ${until}` : "until the end of the month you paid for"}, and you won't be charged again.` };
      }
      if (view.followedBy === "run") {
        return {
          ...base,
          kind: "switching",
          tone: "ok",
          pill: "Signed in",
          title: `${name ?? "Your"} plan`,
          text: ends ? `Run from ${ends}` : "Run next",
          line: true,
          actions: [{ kind: "manage", label: "Manage" }],
          note: `${name ?? "Your plan"} stays on ${ends ? `until ${ends}` : `until the end of the ${period} you paid for`}, then OneProfile Run: ${RUN_CHARGE}.`,
        };
      }
      return {
        ...base,
        kind: "cancelled",
        tone: "info",
        pill: "Cancelled",
        title: "Subscription cancelled",
        text: `${name ?? "Your plan"} stays on ${ends ? `until ${ends}` : `until the end of the ${period} you paid for`}, and you won't be charged again. Resubscribe to keep it after that.`,
        actions: [{ kind: "resubscribe", label: "Resubscribe" }],
      };
    }
    case "EXPIRED": {
      const expired = { ...base, tone: "warn", pill: "Expired", ...subscribe } as const;
      if (view.reason === "trial_ended") {
        return { ...expired, kind: "trial-ended", title: "Your free trial is over", text: `You've used its ${view.trialSignups ?? TRIAL_SIGNUPS} sign-ups. Choose a plan to keep using OneProfile.` };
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
      // Invited to Business, and not subscribed to it (yet, or any more): Business is all it is offered.
      if (view.reason === "business_invited") {
        const price = view.businessPriceCents === null ? "the price agreed with you" : `${dollars(view.businessPriceCents)} a month`;
        return {
          ...base,
          kind: "business-invited",
          tone: "info",
          pill: "Invited",
          title: "OneProfile Business",
          text: `You're invited to OneProfile Business: any number of computers and profiles, several in use at once, for ${price}.`,
          actions: [businessAction(view.businessPriceCents)],
        };
      }
      if (view.reason === "business_ended") {
        return { ...expired, kind: "business-ended", title: "Your Business access has ended", text: "To keep using OneProfile, subscribe." };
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
  return { ...base, kind: "subscription-ended", tone: "warn", pill: "Expired", title: "Your subscription has ended", text: `${name ?? "Your plan"} ended${ends ? ` on ${ends}` : ""}. Subscribe again to keep using OneProfile.`, actions: SUBSCRIBE_ACTIONS, note: RUN_EXPLAINED };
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
