import { TELEGRAM_HANDLE } from "./contact";
import { t, formatDate, formatMoney, formatTime, language, locale, mark, tn, tr } from "./i18n";
import type { PlanView, ProfileClaimView, ProfileLimit, SwitchQuoteView, UpgradeAction } from "./types";

const NAMES = { pro: "Pro", run: "Run", business: "Business" } as const;

/**
 * The plans' prices, as the terms of service give them (legal/terms-of-service.md, section 4): for
 * saying what each costs, OneProfile Pro's a month and a year, and OneProfile Run's a run of one
 * profile. Stripe charges what the backend asks (Pro's prices, backend/scripts/stripeSetup.ts;
 * Run's amount, backend/src/lib/payments.ts); a test keeps these the terms'.
 */
export const PLAN_PRICES = { pro: "$199", proYearly: "$699", run: "$50" } as const;

/** A price as the terms write it ("$199"), in the language's way of writing dollars: "$199", "199 $US". */
export function price(text: string): string {
  return language() === "en" ? text : formatMoney(Math.round(Number(text.replace(/[$,]/g, "")) * 100), true);
}

/** What Pro yearly saves on twelve months of monthly Pro, in whole percent, rounded down: "70%". */
const SAVING = Math.floor(100 - (100 * Number(PLAN_PRICES.proYearly.slice(1))) / (12 * Number(PLAN_PRICES.pro.slice(1))));
export const YEARLY_SAVING = `${SAVING}%`;
/** YEARLY_SAVING in the language's way of writing a percent: "70%", "70 %". */
const saving = () => (SAVING / 100).toLocaleString(locale(), { style: "percent" });

/** What a referral earns the friend whose code it was, as the terms give it (legal/terms-of-service.md, section 6): taken off their next charges. */
export const REFERRAL_CREDIT = "$50";

/** What Run charges, in a line: a button's, and the Run plan's. */
const runCharge = () => t("{price} per profile per run, charged when the run starts", { price: price(PLAN_PRICES.run) });

/** What a run is, in a line under the plans' buttons: what OneProfile Run bills for (backend/src/lib/runs.ts). */
export const RUN_EXPLAINED = mark("One run is one YOLO pass over all sections for one profile, or one site run alone. Running its sites again within 24 hours is included.");

/** The free trial's sign-ups, as the terms give them (legal/terms-of-service.md, section 5): what's said before the backend counts them. */
export const TRIAL_SIGNUPS = 30;

/** From how many sign-ups left the trial's panel turns to the warning colour. */
const TRIAL_FEW_LEFT = 3;

/** The trial's sign-ups left, in words: "Free trial: 27 of 30 sign-ups left". */
export function trialLeft(left: number, total: number = TRIAL_SIGNUPS): string {
  return tn(total, "Free trial: {left} of {n} sign-up left", "Free trial: {left} of {n} sign-ups left", { left });
}

/** Why a site can't run on the free trial: it covers sign-ups and simple sign-ups. In English, as the main process says it; shown with localize. */
export const TRIAL_SIGNUPS_ONLY = mark("Your free trial covers sign-ups and simple sign-ups. Prequalifications, hard pull applications and quotes need a plan: choose one from your Account.");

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

/** What the limit covers, in a sentence: "Your tester access covers 3 people." (an import's note says what that leaves room for). */
export function coversNote(limit: ProfileLimit): string {
  const max = limit.max ?? 0;
  return limit.tester ? tn(max, "Your tester access covers {n} person.", "Your tester access covers {n} people.") : tn(max, "Your plan covers {n} person.", "Your plan covers {n} people.");
}

/**
 * What Add profile says while it waits at the limit: "Your tester access covers 3 people, and all 3
 * are in use.", or the account's people where a limit lowered below them leaves more ("and 4 are in use").
 */
export function profileLimitNote(limit: ProfileLimit): string {
  const max = limit.max ?? 0;
  const has = limit.used ?? 0;
  const tester = !!limit.tester;
  if (has > max) return tester ? tn(max, "Your tester access covers {n} person, and {has} are in use.", "Your tester access covers {n} people, and {has} are in use.", { has }) : tn(max, "Your plan covers {n} person, and {has} are in use.", "Your plan covers {n} people, and {has} are in use.", { has });
  if (max === 1) return tester ? t("Your tester access covers 1 person, and it is in use.") : t("Your plan covers 1 person, and it is in use.");
  if (max === 2) return tester ? t("Your tester access covers 2 people, and both are in use.") : t("Your plan covers 2 people, and both are in use.");
  return tester ? t("Your tester access covers {count} people, and all {count} are in use.", { count: max }) : t("Your plan covers {count} people, and all {count} are in use.", { count: max });
}

/** The profile card's count, where the account has a limit: "Profiles: 2 of 3"; null with none. */
export function profilesCount(limit: ProfileLimit, count: number): string | null {
  return limit.max === null ? null : t("Profiles: {count} of {max}", { count: peopleIn(limit, count), max: limit.max });
}

/**
 * Why a profile's details weren't saved (docs/profile-limits.md): they are another person, and the
 * people the access covers are all in use (POST /profiles/claim's refusal).
 */
export function saveRefusal(view: Pick<ProfileClaimView, "max" | "tester">): string {
  const max = view.max ?? 0;
  const covers = !view.tester
    ? max === 1 ? t("These details are a different person, and your plan covers 1 person, already in use.") : max === 2 ? t("These details are a different person, and your plan covers 2 people, both in use.")
      : tn(max, "These details are a different person, and your plan covers {n} person, all in use.", "These details are a different person, and your plan covers {n} people, all in use.")
    : max === 1 ? t("These details are a different person, and your tester access covers 1 person, already in use.") : max === 2 ? t("These details are a different person, and your tester access covers 2 people, both in use.")
      : tn(max, "These details are a different person, and your tester access covers {n} person, all in use.", "These details are a different person, and your tester access covers {n} people, all in use.");
  return `${covers} ${t("They weren't saved: change the name, date of birth or SSN back.")}`;
}

/** The action that swaps the person a profile is for one of the plan's (POST /profiles/claim `swap`). */
export const REPLACE_PERSON = mark("Replace this person");

/** The person swaps a plan allows, in words: "1 of your 2 person swaps", "a person swap" with no number known. */
function swapsOf(view: Pick<ProfileClaimView, "swapsPer30Days">): string {
  const n = view.swapsPer30Days;
  return typeof n === "number" ? tn(n, "1 of your {n} person swap", "1 of your {n} person swaps") : t("a person swap");
}

/**
 * Why the profile `view` names didn't run, as its person isn't one the access covers (a tester's: a
 * profile edited into another person, or a new one, past its people), and what helps: Replace this
 * person (one of its person swaps in 30 days), or with none left when the next is free, or with every
 * person in another profile here, removing one.
 */
export function claimRefusal(view: ProfileClaimView, format: DateFormat = {}): string {
  const max = view.max ?? 0;
  const head = view.tester ? tn(max, "Your tester access covers {n} person, and {profile} is a different person.", "Your tester access covers {n} people, and {profile} is a different person.", { profile: view.profile })
    : tn(max, "Your plan covers {n} person, and {profile} is a different person.", "Your plan covers {n} people, and {profile} is a different person.", { profile: view.profile });
  if (!view.replaceable) return `${head} ${tn(max, "Your other profiles here are the person it covers: remove one first.", "Your other profiles here are the people it covers: remove one first.")}`;
  if (view.swapsLeft === 0) {
    const next = view.nextSwapAt && !Number.isNaN(Date.parse(view.nextSwapAt)) ? new Date(view.nextSwapAt).toLocaleDateString(format.locale ?? locale(), { month: "short", day: "numeric", timeZone: format.timeZone }) : null;
    return `${head} ${next ? t("You've used your person swaps for the last 30 days: the next is free on {day}. Change the profile back first.", { day: next }) : t("You've used your person swaps for the last 30 days. Change the profile back first.")}`;
  }
  return `${head} ${t("To run them, use {action} on your Account: it uses {swaps} in 30 days.", { action: tr(REPLACE_PERSON), swaps: swapsOf(view) })}`;
}

/** What Replace this person asks before it swaps: which person it replaces, and that it uses a swap. */
export function replaceQuestion(view: ProfileClaimView): string {
  const left = typeof view.swapsLeft === "number" && typeof view.swapsPer30Days === "number" ? ` ${t("You have {left} of {total} left.", { left: view.swapsLeft, total: view.swapsPer30Days })}` : "";
  return `${t("Replace a person with {profile}? {profile} takes the place of the person this profile was before, or of one no other profile here is, who then can't run. It uses {swaps} in 30 days, and can't be undone.", { profile: view.profile, swaps: swapsOf(view) })}${left}`;
}

/** Where the terms say to reach us (legal/terms-of-service.md, section 3). */
export const SUPPORT = `message us on Telegram: ${TELEGRAM_HANDLE}`;
/** SUPPORT, in the language: Telegram and the handle stay as they are. */
const support = () => t("message us on Telegram: {handle}", { handle: TELEGRAM_HANDLE });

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
const subscribeActions = (): readonly PlanAction[] => [
  { kind: "subscribe", label: `OneProfile Run · ${runCharge()}`, plan: "run", detail: t("{charge}, on the card you save, for 1 computer and any number of profiles", { charge: runCharge() }) },
  { kind: "subscribe", label: t("OneProfile Pro yearly · {price}/yr · save {saving}, 2 computers · unlimited profiles", { price: price(PLAN_PRICES.proYearly), saving: saving() }), plan: "pro", interval: "year", detail: t("{price} a year, {saving} less than monthly, for 2 computers and any number of profiles", { price: price(PLAN_PRICES.proYearly), saving: saving() }) },
  { kind: "subscribe", label: t("OneProfile Pro · {price}/mo · 2 computers · unlimited profiles", { price: price(PLAN_PRICES.pro) }), plan: "pro", detail: t("{price} a month for 2 computers and any number of profiles", { price: price(PLAN_PRICES.pro) }) },
];

/**
 * A move from a paid plan: to the other plan (a checkout of it), to Pro's 2 computers, monthly or
 * yearly, or to Run's runs once the Pro period paid for ends; or Pro between monthly and yearly (the
 * customer portal's confirmation of it, at once: the terms, section 6).
 */
export function switchActions(): Readonly<Record<"pro" | "proYearly" | "run" | "runFromYear" | "yearly" | "monthly", PlanAction>> {
  return {
    pro: { kind: "switch", label: t("Switch to Pro"), plan: "pro", detail: t("{price} a month for 2 computers and any number of profiles", { price: price(PLAN_PRICES.pro) }) },
    proYearly: { kind: "switch", label: t("Switch to Pro yearly"), plan: "pro", interval: "year", detail: t("{price} a year, {saving} less than monthly, for 2 computers and any number of profiles", { price: price(PLAN_PRICES.proYearly), saving: saving() }) },
    run: { kind: "switch", label: t("Switch to Run"), plan: "run", detail: t("{charge}, for 1 computer and any number of profiles, from the end of the Pro month you paid for", { charge: runCharge() }) },
    runFromYear: { kind: "switch", label: t("Switch to Run"), plan: "run", detail: t("{charge}, for 1 computer and any number of profiles, from the end of the Pro year you paid for", { charge: runCharge() }) },
    yearly: { kind: "switch", label: t("Switch to yearly"), plan: "pro", interval: "year", detail: t("{yearly} a year instead of {monthly} a month, {saving} less: charged now, less the unused part of this month", { yearly: price(PLAN_PRICES.proYearly), monthly: price(PLAN_PRICES.pro), saving: saving() }) },
    monthly: { kind: "switch", label: t("Switch to monthly"), plan: "pro", interval: "month", detail: t("{monthly} a month instead of {yearly} a year: the unused part of your year is credited to your monthly charges", { yearly: price(PLAN_PRICES.proYearly), monthly: price(PLAN_PRICES.pro) }) },
  };
}

/**
 * A Pro subscription's Switch to `to`, the other interval, saying what it comes to now where the
 * backend quoted it (GET /billing/switch: Stripe's preview of the move, as the portal makes it):
 * what is paid today, and what happens, at once and from today. Without a quote (asked, or the
 * backend couldn't say), the switch as switchActions says it, and the portal shows the amounts.
 * `day` writes the renewal's date.
 */
export function intervalSwitch(to: "month" | "year", quote: SwitchQuoteView | null, day: (iso: string) => string | null = () => null): PlanAction {
  const actions = switchActions();
  const plain = to === "year" ? actions.yearly : actions.monthly;
  if (quote?.interval !== to) return plain;
  const renews = day(quote.renewsAt);
  const amount = dollars(quote.priceCents);
  const unused = dollars(quote.unusedCents);
  // Credit on the account before (a referral's) pays what the move's own credit doesn't.
  const balance = quote.creditCents ? 0 : Math.max(0, quote.priceCents - quote.unusedCents - quote.dueCents);
  const charged = quote.dueCents ? t("{amount} is charged now", { amount: dollars(quote.dueCents) }) : t("nothing is charged now");
  const today = quote.dueCents ? t("pay {amount} today", { amount: dollars(quote.dueCents) }) : t("nothing to pay today");
  if (to === "year") {
    // A discount on the subscription comes off the year too: free, or less than the month's unused part, which leaves credit.
    const year = quote.priceCents ? t("{amount} for the year", { amount }) : t("the year free with your discount");
    const less = balance ? t("less {unused} for the unused part of this month and {balance} of your account's credit", { unused, balance: dollars(balance) }) : t("less {unused} for the unused part of this month", { unused });
    const left = quote.creditCents ? t(", and the {credit} left is credit that pays your next charges (it isn't paid back as money)", { credit: dollars(quote.creditCents) }) : "";
    return {
      ...plain,
      label: t("Switch to yearly · {today}", { today }),
      detail: `${t("Pro yearly from today, instead of {monthly} a month: {year}, {less}, so {charged}", { monthly: price(PLAN_PRICES.pro), year, less, charged })}${left}. ${renews ? t("Your year starts today and renews {day}.", { day: renews }) : t("Your year starts today.")}`,
    };
  }
  // The year's unused part pays the first month, from today (free with a discount); what is left of it pays the months after.
  const pays = quote.creditCents
    ? (quote.priceCents ? t("pays this month's {amount}, and the {credit} left pays the months after", { amount, credit: dollars(quote.creditCents) }) : t("pays the months after, this month free with your discount"))
    : balance ? t("pays {unused} of this month's {amount} and {balance} of your account's credit", { unused, amount, balance: dollars(balance) }) : t("pays {unused} of this month's {amount}", { unused, amount });
  return {
    ...plain,
    label: quote.creditCents ? t("Switch to monthly · {unused} credit", { unused }) : t("Switch to monthly · {today}", { today }),
    detail: `${t("Pro monthly from today, instead of {yearly} a year: the unused part of your year, {unused}, becomes credit that {pays}, so {charged}. The credit isn't paid back as money.", { yearly: price(PLAN_PRICES.proYearly), unused, pays, charged })}${renews ? ` ${t("Your first month renews {day}.", { day: renews })}` : ""}`,
  };
}

/**
 * OneProfile Business's checkout, at the monthly price the owner agreed for the account (null where
 * the backend didn't say): the one plan an invited account is offered.
 */
export function businessAction(priceCents: number | null): PlanAction {
  if (priceCents === null) return { kind: "subscribe", label: t("OneProfile Business · your agreed price · unlimited computers and profiles"), plan: "business", detail: t("The price agreed with you for any number of computers and profiles, several in use at once") };
  return { kind: "subscribe", label: t("OneProfile Business · {price}/mo · unlimited computers and profiles", { price: dollars(priceCents) }), plan: "business", detail: t("{price} a month for any number of computers and profiles, several in use at once", { price: dollars(priceCents) }) };
}

/** A plan button's terms in lines, broken after each comma ("$50 per profile per run," over "charged when the run starts"): never mid-phrase at the sidebar's width. */
export function termLines(terms: string): string[] {
  return terms.split(/(?<=,) /);
}

/** What `cents` comes to, in dollars: "$19.98", "$1,250.00"; with `whole`, whole dollars without cents, as the plans' prices are written: "$100". */
export const dollars = (cents: number, whole = false) => formatMoney(cents, whole && cents % 100 === 0);

/** A Run account's runs this month and what they were charged: "2 runs this month · $100 charged"; null where the backend didn't say. */
export function runsSoFar(usage: PlanView["usage"]): string | null {
  if (!usage) return null;
  if (!usage.runs) return t("No runs yet this month");
  return tn(usage.runs, "{n} run this month · {amount} charged", "{n} runs this month · {amount} charged", { amount: dollars(usage.chargedCents ?? usage.runs * usage.centsPerRun, true) });
}

/**
 * A renewal with a discount on it, in words, for the plan's line: "free until Nov 13, 2027 · next
 * charge $0 on Nov 13", "20% off until Jan 13 · next charge $159.20 on Nov 13", "20% off · renews
 * Nov 13" (Stripe's charge unknown); null where the renewal on `renews` has none (or none left).
 */
function discountedRenewal(view: PlanView, renews: string, day: (iso: string | null) => string | null): string | null {
  const discount = view.discount;
  if (!discount || (discount.until && view.periodEnd && Date.parse(discount.until) <= Date.parse(view.periodEnd))) return null;
  const off = discount.percentOff === 100 ? t("free") : discountWords(discount);
  const charge = typeof view.nextChargeCents === "number" ? t("next charge {amount} on {day}", { amount: dollars(view.nextChargeCents, true), day: renews }) : t("renews {day}", { day: renews });
  return `${discount.until ? t("{off} until {day}", { off, day: day(discount.until) ?? "" }) : off} · ${charge}`;
}

/** A promo code's discount, in words: "20% off", "$10 off". */
export function discountWords(promotion: { percentOff: number | null; amountOffCents: number | null }): string {
  return promotion.percentOff !== null ? t("{percent} off", { percent: (promotion.percentOff / 100).toLocaleString(locale(), { style: "percent", maximumFractionDigits: 2 }) }) : t("{amount} off", { amount: dollars(promotion.amountOffCents ?? 0, true) });
}

/** What a Run account's promo code takes off, in words: "20% off your next run", "$10 off each run until Jan 14". */
export function promotionWords(promotion: { percentOff: number | null; amountOffCents: number | null; duration: string; until: string | null }): string {
  const until = promotion.until && !Number.isNaN(Date.parse(promotion.until)) ? formatDate(new Date(promotion.until), { month: "short", day: "numeric" }) : null;
  const off = discountWords(promotion);
  return promotion.duration === "once" ? t("{off} your next run", { off }) : until ? t("{off} each run until {day}", { off, day: until }) : t("{off} each run", { off });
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
  const dates = format.locale ?? locale();
  // With its year where it isn't this one's: a yearly Pro's renewal, a year ahead.
  const year = (date: Date) => date.toLocaleDateString(dates, { year: "numeric", timeZone: format.timeZone });
  const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(dates, { month: "short", day: "numeric", timeZone: format.timeZone, ...(year(new Date(iso)) === year(new Date(now)) ? {} : { year: "numeric" }) }) : null);
  // What a Pro subscription's paid period is: a year, billed yearly; otherwise a month.
  const yearly = view.interval === "year";
  const at = (iso: string | null) => (iso ? t("{day} at {time}", { day: day(iso) ?? "", time: format.locale ? new Date(iso).toLocaleTimeString(dates, { hour: "numeric", minute: "2-digit", timeZone: format.timeZone }) : formatTime(new Date(iso), { timeZone: format.timeZone }) }) : null);
  // A plan by its name, or "Your plan" where the backend gave none.
  const plan = name ?? t("Your plan");
  const base = { until: null, actions: [], line: false, note: null } as const;
  const subscribe = { actions: subscribeActions(), note: tr(RUN_EXPLAINED) } as const;
  const actions = switchActions();
  switch (view.state) {
    case "TRIAL": {
      const total = view.trialSignups ?? TRIAL_SIGNUPS;
      const left = Math.min(view.trialSignupsLeft ?? total, total);
      return {
        ...base,
        kind: "trial",
        tone: left <= TRIAL_FEW_LEFT ? "warn" : "info",
        pill: t("Trial"),
        title: trialLeft(left, total),
        text: left
          ? t("Sign-ups and simple sign-ups, for any number of profiles. Prequalifications, hard pull applications and quotes need a plan: subscribe any time.")
          : t("Its last sign-ups are finishing. Choose a plan to keep using OneProfile."),
        ...subscribe,
      };
    }
    case "ACTIVE": {
      const renews = day(view.periodEnd);
      // Run's runs are each charged as they start, nothing renewing; Pro renews, paid ahead.
      const renewal = renews ? (view.cancelAtPeriodEnd ? t("ends {day}", { day: renews }) : (discountedRenewal(view, renews, day) ?? t("renews {day}", { day: renews }))) : t("active");
      const when = view.plan === "run" ? t("{price} a run", { price: price(PLAN_PRICES.run) }) : renewal;
      // From Run, Pro either way; from Pro, Run (once its period paid for ends), and Pro the other way.
      const toRun = yearly ? actions.runFromYear : actions.run;
      // Pro the other way: with what it comes to now, where the backend quoted it.
      const otherWay = intervalSwitch(yearly ? "month" : "year", view.cancelAtPeriodEnd ? null : quote, day);
      const others = view.plan === "run" ? [actions.pro, actions.proYearly] : view.plan === "pro" ? [toRun, otherWay] : [];
      return {
        ...base,
        kind: "active",
        tone: "ok",
        pill: t("Signed in"),
        // "Pro yearly · renews Oct 17, 2027": short enough for the line beside Manage.
        title: view.plan === "pro" && yearly ? t("Pro yearly") : name ? t("{plan} plan", { plan: name }) : t("Your plan"),
        text: when,
        line: true,
        actions: [...others, { kind: "manage", label: t("Manage") }],
        note: view.plan === "run" ? runsSoFar(view.usage) : null,
      };
    }
    case "PAST_DUE": {
      const fix = [{ kind: "fix-payment", label: t("Fix payment") }] as const;
      if (!view.allowed) {
        return { ...base, kind: "paused", tone: "danger", pill: t("Paused"), title: t("{plan} is paused", { plan }), text: t("Your payment is more than 3 days late, so OneProfile is paused on this account. Update your payment method to turn it back on."), actions: fix };
      }
      const grace = at(view.graceEndsAt);
      const graceEndsAt = view.graceEndsAt ? Date.parse(view.graceEndsAt) : null;
      const ofPlan = name ?? t("your plan");
      const couldnt = yearly ? t("We couldn't take this year's payment for {plan}.", { plan: ofPlan }) : t("We couldn't take this month's payment for {plan}.", { plan: ofPlan });
      return {
        ...base,
        kind: "past-due",
        tone: "warn",
        pill: t("Payment issue"),
        title: t("Payment didn't go through"),
        text: `${couldnt} ${grace ? t("OneProfile keeps working until {when} while you update your payment method.", { when: grace }) : t("OneProfile keeps working for 3 days while you update your payment method.")}`,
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
        return { ...base, kind: "ending", tone: "info", pill: t("Ending"), title: t("OneProfile Business is ending"), text: until ? t("It stays on until {day}, and you won't be charged again.", { day: until }) : t("It stays on until the end of the month you paid for, and you won't be charged again.") };
      }
      const staysOn = ends ? t("{plan} stays on until {day}", { plan, day: ends }) : yearly ? t("{plan} stays on until the end of the year you paid for", { plan }) : t("{plan} stays on until the end of the month you paid for", { plan });
      if (view.followedBy === "run") {
        return {
          ...base,
          kind: "switching",
          tone: "ok",
          pill: t("Signed in"),
          title: name ? t("{plan} plan", { plan: name }) : t("Your plan"),
          text: ends ? t("Run from {day}", { day: ends }) : t("Run next"),
          line: true,
          actions: [{ kind: "manage", label: t("Manage") }],
          note: t("{staysOn}, then OneProfile Run: {charge}.", { staysOn, charge: runCharge() }),
        };
      }
      return {
        ...base,
        kind: "cancelled",
        tone: "info",
        pill: t("Cancelled"),
        title: t("Subscription cancelled"),
        text: t("{staysOn}, and you won't be charged again. Resubscribe to keep it after that.", { staysOn }),
        actions: [{ kind: "resubscribe", label: t("Resubscribe") }],
      };
    }
    case "EXPIRED": {
      const expired = { ...base, tone: "warn", pill: t("Expired"), ...subscribe } as const;
      if (view.reason === "trial_ended") {
        return { ...expired, kind: "trial-ended", title: t("Your free trial is over"), text: tn(view.trialSignups ?? TRIAL_SIGNUPS, "You've used its {n} sign-up. Choose a plan to keep using OneProfile.", "You've used its {n} sign-ups. Choose a plan to keep using OneProfile.") };
      }
      if (view.reason === "subscription_ended") return ended(base, name, day(view.periodEnd));
      if (view.reason === "trial_used_on_this_computer") {
        return { ...expired, kind: "trial-used", title: t("No free trial on this computer"), text: t("This computer already had OneProfile's free trial, on another account, and each computer gets one. Subscribe to use OneProfile.") };
      }
      if (view.reason === "computer_unidentified") {
        return { ...expired, kind: "unidentified", title: t("Your free trial couldn't start"), text: t("OneProfile couldn't identify this computer, which the free trial needs. Restart OneProfile to try again, or subscribe.") };
      }
      if (view.reason === "tester_ended") {
        return { ...expired, kind: "tester-ended", title: t("Your tester access has ended"), text: t("Thanks for testing OneProfile. To keep using it, subscribe.") };
      }
      // Invited to Business, and not subscribed to it (yet, or any more): Business is all it is offered.
      if (view.reason === "business_invited") {
        return {
          ...base,
          kind: "business-invited",
          tone: "info",
          pill: t("Invited"),
          title: "OneProfile Business",
          text: view.businessPriceCents === null ? t("You're invited to OneProfile Business: any number of computers and profiles, several in use at once, for the price agreed with you.")
            : t("You're invited to OneProfile Business: any number of computers and profiles, several in use at once, for {price} a month.", { price: dollars(view.businessPriceCents) }),
          actions: [businessAction(view.businessPriceCents)],
        };
      }
      if (view.reason === "business_ended") {
        return { ...expired, kind: "business-ended", title: t("Your Business access has ended"), text: t("To keep using OneProfile, subscribe.") };
      }
      return { ...expired, kind: "no-plan", title: t("No plan yet"), text: t("Subscribe to use OneProfile.") };
    }
    case "DISABLED":
      return { ...base, kind: "disabled", tone: "danger", pill: t("Turned off"), title: t("This account is turned off"), text: t("OneProfile can't be used with it. If you think that's a mistake, {support}.", { support: support() }) };
    case "OWNER":
      return { ...base, kind: "owner", tone: "ok", pill: t("Owner"), title: t("Owner"), text: t("unrestricted, never billed"), line: true };
    case "TESTER":
      return { ...base, kind: "tester", tone: "ok", pill: t("Tester"), title: t("{plan} tester", { plan: name ?? "Pro" }), text: view.testerEndsAt ? t("through {day}", { day: lastDay(view.testerEndsAt, now, format) }) : t("no end date"), line: true };
  }
}

/**
 * The last day an access that ends at `endsAt` covers: "Nov 30" for an end at the first moment of
 * Dec 1 (as the Admin view's Testers panel sets them), with the year when it isn't `now`'s.
 */
export function lastDay(endsAt: string, now: number = Date.now(), format: DateFormat = {}): string {
  const at = new Date(Date.parse(endsAt) - 1);
  if (Number.isNaN(at.getTime())) return t("its end");
  const dates = format.locale ?? locale();
  const year = (date: Date) => date.toLocaleDateString(dates, { year: "numeric", timeZone: format.timeZone });
  return at.toLocaleDateString(dates, { month: "short", day: "numeric", timeZone: format.timeZone, ...(year(at) === year(new Date(now)) ? {} : { year: "numeric" }) });
}

/** A subscription whose time is over: cancelled, or ended. */
function ended(base: Pick<PlanStatus, "until" | "line">, name: string | null, ends: string | null): PlanStatus {
  const plan = name ?? t("Your plan");
  return {
    ...base, kind: "subscription-ended", tone: "warn", pill: t("Expired"), title: t("Your subscription has ended"),
    text: ends ? t("{plan} ended on {day}. Subscribe again to keep using OneProfile.", { plan, day: ends }) : t("{plan} ended. Subscribe again to keep using OneProfile.", { plan }),
    actions: subscribeActions(), note: tr(RUN_EXPLAINED),
  };
}

/** The time left until `until`: "1 day 4 h left", "23 h 12 min left", "12 min 05 s left", "40 s left", or "Ending now" once it is up (until the backend says what it is then). */
export function countdown(until: number, now: number = Date.now()): string {
  const s = Math.ceil((until - now) / 1000);
  if (s <= 0) return t("Ending now");
  const days = Math.floor(s / 86_400);
  const hours = Math.floor((s % 86_400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = s % 60;
  if (days) return hours ? tn(days, "{n} day {hours} h left", "{n} days {hours} h left", { hours }) : tn(days, "{n} day left", "{n} days left");
  if (hours) return t("{hours} h {minutes} min left", { hours, minutes });
  if (minutes) return t("{minutes} min {seconds} s left", { minutes, seconds: String(seconds).padStart(2, "0") });
  return t("{seconds} s left", { seconds });
}
