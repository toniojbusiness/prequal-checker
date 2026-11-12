import { claimRefusal, countdown, dollars, type PlanAction, type PlanStatus, planStatus, REFERRAL_CREDIT, REPLACE_PERSON, replaceQuestion, switchActions, termLines } from "../shared/plan";
import { t, tf, formatDate, localize, tn, tr } from "../shared/i18n";
import type { Api, AuthView, BackendStatus, DeviceRow, DevicesView, EmailChangeStep, ImproveSitesView, PlanView, ProfileClaimView, RewardsView, RunPaymentView, SessionView, SwitchQuoteView, UpgradeView } from "../shared/types";
import { computerName } from "./session";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/**
 * The Account card: the OneProfile account signed in (docs/aws-architecture.md, "Signing in"); the
 * window shows the sign-in screen in the app's place while no one is, and while the terms are to
 * accept (gate.ts). It folds to the account's email, its status (the trial with its sign-ups left,
 * "Free trial: 27 of 30 sign-ups left", or "Pro plan · renews Nov 13"), this computer among the account's ("This computer ·
 * 1 of 2 computers", Manage), and the backend's status line, with Sign out. It opens for what the account or this computer needs: a payment that
 * failed, a trial or plan that ended, an account turned off, a OneProfile Run run whose card was
 * refused or whose bank asked to confirm the payment (each with what it means, and the one
 * button that helps); with the plan's computers all in use, the list to remove one from (removing
 * asks first, saying what it does).
 *
 * All of it only explains what the backend answered (GET /me, and the refusals it pushes): the
 * backend decides what the account may do, and nothing here gates or unlocks anything (the gate's
 * own answers come from the same GET /me: accessGate.ts). Asked again
 * at each start and sign-in, after a refused request, after each of the trial's sign-ups, when the payment's grace runs
 * out, as the window comes back, and every 15 minutes. While another computer has the
 * account's session and its screen is closed, a line says which, with the link that opens the
 * screen again (session.ts). `onPlan` is told each plan the card learns, null signed out: the
 * owner's Admin view (admin.ts) is offered from it.
 *
 * Its email has Change email, which asks for the new address and the password, then for the code
 * emailed there; until it's entered the email is as it was, and Cancel leaves it so.
 *
 * Under it, the account's referral link with Copy link and what its referrals earned (a friend
 * who joins with it and pays gets the account a $50 credit), and before a plan is chosen, Have a
 * referral code?; on OneProfile Run, the promo code its runs are charged with, or Have a promo
 * code? (rewardsService.ts). Each asks under its line, and says what the backend answered.
 *
 * Under Your data, Help improve sites, once the account accepted the privacy policy that says its
 * runs' sites' outcomes are sent (src/main/improveSites.ts): on unless turned off here.
 */
/** A status's colour, as the card's pill shows it. */
const PILL: Record<PlanStatus["tone"], string> = { info: "running", ok: "submitted", warn: "needs-user", danger: "failed" };

export function initAccount(api: Api, h: H, card: HTMLElement, cleanError: (err: unknown) => string, onPlan: (plan: PlanView | null) => void = () => undefined, extra: () => HTMLElement | null = () => null): { refresh(): Promise<void>; render(): void } {
  const pill = card.querySelector<HTMLElement>("#account-state")!;
  const body = card.querySelector<HTMLElement>("#account-body")!;
  const signOut = card.querySelector<HTMLButtonElement>("#account-sign-out")!;
  let view: AuthView | null = null;
  let status: BackendStatus | null = null;
  let statusFor: string | null = null;
  /** The plan as the backend last said it, for the account and terms it was asked with; each ask or push numbered, so a late answer can't replace a newer one. */
  let plan: PlanView | null = null;
  let planFor: string | null = null;
  let planAsk = 0;
  let planAskedAt = 0;
  /** What Pro's Switch to yearly or monthly comes to now, as the backend last quoted it, and when it was asked: a quote ages, as the month's unused part shrinks. */
  let quote: SwitchQuoteView | null = null;
  let quoteAsk = 0;
  let quoteAskedAt = 0;
  /** The end (a trial's, a grace's) the backend was asked about again, once it passed. */
  let endAsked: number | null = null;
  /** Whether the Subscribe, Upgrade, Fix payment and Manage buttons can do anything, and what one said when pressed (Stripe's page opened). */
  let upgrade: UpgradeView | null = null;
  let upgradeSaid: string | null = null;
  /** This computer among the account's, for the account it was asked for; asks numbered as the plan's are. */
  let devices: DevicesView | null = null;
  let devicesFor: string | null = null;
  let devicesAsk = 0;
  let devicesAskedAt = 0;
  /** The account's computers opened (Manage), and the one whose removal is being confirmed. */
  let managing = false;
  let confirming: string | null = null;
  /** Whether the profile the last run was for is on the plan, as the backend said; and whether Replace this person is being asked about. */
  let claim: ProfileClaimView | null = null;
  let replacing = false;
  /** Why the last OneProfile Run run couldn't be paid for, so it didn't start: null once one starts. */
  let payment: RunPaymentView | null = null;
  /** The account's session as this computer stands with it, and the notice it last showed, said once. */
  let session: SessionView | null = null;
  let sessionNotice: string | null = null;
  /** The referral link and credits, and Run's promo code; which code is being entered under its line, what typed, and what it answered. */
  let rewards: RewardsView | null = null;
  let entering: "referral" | "promotion" | null = null;
  let typed = "";
  let rewardsNotice: string | null = null;
  let copied = false;
  /** The account's data: what Download said (the file saved, or why not), and the delete panel while it is open (kept, so what was typed in it outlasts a render). */
  let dataSaid: { text: string; error: boolean } | null = null;
  let downloading = false;
  let deletePanel: HTMLElement | null = null;
  /** Change email's panel while it is open, and the step it was made for (kept, so what was typed in it outlasts a render); what a new code's sending said. */
  let emailPanel: HTMLElement | null = null;
  let emailPanelFor: string | null = null;
  let emailSaid: string | null = null;
  /** Help improve sites, for the account and terms it was asked with; what turning it on or off said when it couldn't be saved. */
  let improve: ImproveSitesView | null = null;
  let improveFor: string | null = null;
  let improveSaid: string | null = null;

  const button = (className: string, text: string, onClick: () => void) => {
    const b = h("button", { className, type: "button", textContent: text });
    b.addEventListener("click", onClick);
    return b;
  };
  /** Runs a request that needs no form (sign out), showing its problem at the card's end. */
  async function act(work: () => Promise<AuthView>, done?: (next: AuthView) => void): Promise<void> {
    body.querySelector(".account-act-error")?.remove();
    try {
      const next = await work();
      done?.(next);
      show(next);
    } catch (err) {
      body.append(h("div", { className: "form-error account-act-error", role: "alert", textContent: cleanError(err) }));
    }
  }

  /** Asks the backend for the plan, for the card's status. */
  function askPlan(): void {
    const ask = ++planAsk;
    planAskedAt = Date.now();
    void api.getPlan().then((next) => showPlan(next, ask));
  }

  /** Whether `next` is a Pro plan on and renewing, whose Switch to the other interval says what it comes to. */
  const quotable = (next: PlanView | null) => next?.state === "ACTIVE" && next.plan === "pro" && !!next.interval && !next.cancelAtPeriodEnd;

  /** Asks the backend what the Switch to the other interval comes to now, where the plan has one and the quote is older than `maxAgeMs`. */
  function askQuote(maxAgeMs = 0): void {
    if (!quotable(plan)) {
      quoteAsk++;
      quote = null;
      return;
    }
    // A quote for the move the other way (asked before the plan moved interval) is none.
    const wanted = plan?.interval === "year" ? "month" : "year";
    if (quote?.interval === wanted && Date.now() - quoteAskedAt < maxAgeMs) return;
    const ask = ++quoteAsk;
    quoteAskedAt = Date.now();
    void api.getSwitchQuote().then(
      (next) => {
        if (ask !== quoteAsk) return;
        quote = next;
        if (view?.email) render();
      },
      () => undefined,
    );
  }

  /** The plan as the backend said it; offline ("unknown" for an account it said something of), what it said last stands. */
  function showPlan(next: PlanView, ask = ++planAsk): void {
    if (ask !== planAsk) return;
    // Stripe's page said to wait for the plan here: once it shows, that's said.
    if (upgradeSaid && plan && next.state !== "unknown" && (next.state !== plan.state || next.plan !== plan.plan || next.periodEnd !== plan.periodEnd || next.cancelAtPeriodEnd !== plan.cancelAtPeriodEnd || next.interval !== plan.interval)) upgradeSaid = null;
    const before = plan;
    if (next.state !== "unknown" || !plan) plan = next;
    // The computers allowed are the plan's: a new plan (subscribed, switched, ended) lists them again,
    // and registers this computer where the old plan's limit had refused it.
    if (before && plan !== before && (plan.state !== before.state || plan.plan !== before.plan) && view?.email && view.terms === "accepted" && devicesFor === view.email) askDevices();
    onPlan(plan);
    // The Switch's amounts: asked again for a plan moved to the other interval, and once a minute old.
    if (!quotable(plan)) askQuote();
    else askQuote(before && before.interval !== plan.interval ? 0 : 60_000);
    if (view?.email) render();
  }

  /** The account's status: null until the backend says, or while the terms are to accept. */
  function accountStatus(): PlanStatus | null {
    return plan && planStatus(plan, Date.now(), {}, quote);
  }

  /** The panel's parts: a title with the time left, what it means, and what to do. */
  function panel(tone: PlanStatus["tone"], title: string, until: number | null, ...rest: HTMLElement[]): HTMLElement {
    const left = until === null ? [] : [h("span", { className: "status-left", textContent: countdown(until) })];
    if (left[0]) left[0].dataset.until = String(until);
    return h("div", { className: `status ${tone}` }, h("div", { className: "status-head" }, h("p", { className: "status-title", textContent: title }), ...left), ...rest);
  }
  const panelText = (text: string) => h("p", { className: "status-text", textContent: text });

  /** The account's status: a line in the folded card for a paid plan (with Manage), or a panel saying what it means and what to do. */
  function statusElement(screen: PlanStatus): HTMLElement {
    if (screen.line) {
      const links = screen.actions.filter((action) => action.kind !== "switch").map((action) => upgradeButton(action, "link"));
      // Each part kept whole, so a long line ("Pro plan · free until Nov 17, 2027 · next charge $0 on Nov 17") wraps between them.
      const line = [screen.title, ...screen.text.split(" · ")].map((part) => part.replaceAll(" ", "\u00a0")).join(" · ");
      const row = h("div", { className: "account-plan-row" }, h("p", { className: "account-plan", textContent: line }), ...links);
      // Under it, a Run plan's runs this month and what they come to, and the switch to the other
      // plan; but at the computer limit, whose panel below offers the switch to Pro, not twice.
      const switches = devices?.state === "limit" ? [] : screen.actions.filter((action) => action.kind === "switch").map((action) => upgradeButton(action, "link"));
      if (!screen.note && !switches.length) return row;
      // The switches as one group, so they end the row together, or go under the note together.
      const group = switches.length ? [h("div", { className: "account-plan-switches" }, ...switches)] : [];
      return h("div", { className: "account-plan-block" }, row, h("div", { className: "account-plan-more" }, ...(screen.note ? [h("p", { className: "account-line", textContent: screen.note })] : []), ...group));
    }
    const buttons = screen.actions.map((action, i) => upgradeButton(action, i === screen.actions.length - 1 ? "primary" : "secondary"));
    // With no backend in the build, one note in the buttons' place, not one each.
    const actions = upgrade && !upgrade.open ? buttons.slice(0, 1) : buttons;
    // The plans to choose between, each with its price, a full-width row each.
    const plans = buttons.length === actions.length && screen.actions.some((action) => action.plan);
    const note = screen.note && buttons.length === actions.length ? [h("p", { className: "status-note", textContent: screen.note })] : [];
    return panel(screen.tone, screen.title, screen.until, panelText(screen.text), ...(actions.length ? [h("div", { className: plans ? "account-actions plans" : "account-actions" }, ...actions)] : []), ...note);
  }

  /**
   * A Subscribe, Switch, Resubscribe, Fix payment or Manage button, which all lead to the main
   * process's UpgradeService: Stripe's page, opened in the browser. In a build with no backend,
   * what it says in its place ("Subscriptions open soon").
   */
  function upgradeButton(action: PlanAction, kind: "primary" | "secondary" | "link"): HTMLElement {
    if (upgrade && !upgrade.open) return h("span", { className: "status-soon", textContent: upgrade.message ? localize(upgrade.message) : t("Subscriptions open soon") });
    const b = button(kind, action.label, () => {
      if (!upgrade?.open) return;
      b.disabled = true;
      upgradeSaid = null;
      api.startUpgrade(action.kind, action.plan, action.interval).then(
        (next) => {
          upgrade = next;
          upgradeSaid = next.message;
          render();
        },
        (err) => {
          upgradeSaid = cleanError(err);
          render();
        },
      );
    });
    if (action.detail) {
      b.title = action.detail;
      b.setAttribute("aria-label", t("{action}: {detail}", { action: action.label, detail: action.detail }));
    }
    // Pro's Switch to the other interval: its amounts asked again as the pointer or focus comes to it, so they are this minute's when it is clicked.
    if (action.kind === "switch" && action.interval && plan?.plan === "pro") {
      const fresh = () => askQuote(20_000);
      b.addEventListener("pointerenter", fresh);
      b.addEventListener("focus", fresh);
    }
    // A plan to subscribe to: its name over its price and computers, as one row is too narrow for both.
    const at = action.kind === "subscribe" && action.plan ? action.label.indexOf(" · ") : -1;
    if (at > 0) b.replaceChildren(h("span", { className: "plan-name", textContent: action.label.slice(0, at) }), ...termLines(action.label.slice(at + 3)).map((line) => h("span", { className: "plan-terms", textContent: line })));
    // Until the main process says the buttons can do anything (a moment, at the card's first showing).
    b.disabled = !upgrade?.open;
    return b;
  }

  /** Asks the main process for this computer among the account's, registering it with the backend if it isn't yet. */
  function askDevices(): void {
    const ask = ++devicesAsk;
    devicesAskedAt = Date.now();
    void api.getDevices().then((next) => {
      if (ask !== devicesAsk) return;
      showDevices(next);
    });
  }

  function showDevices(next: DevicesView): void {
    devicesAsk++;
    devices = next;
    // What happened is said for a while, then the card goes back to how it stands.
    if (next.notice) {
      setTimeout(() => {
        if (devices !== next) return;
        devices = { ...next, notice: null };
        if (view?.email) render();
      }, 10_000);
    }
    if (next.state !== "active") managing = false;
    if (confirming && !next.devices.some((device) => device.installationId === confirming)) confirming = null;
    if (view?.email) render();
  }

  const platformName = (platform: string) => (platform === "darwin" ? "macOS" : platform === "win32" ? "Windows" : platform === "linux" ? "Linux" : t("A computer"));
  const nameOf = (row: DeviceRow) => row.label || platformName(row.platform);
  const shortDate = (iso: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? formatDate(new Date(iso), { month: "short", day: "numeric" }) : null);
  /** When a computer was last signed in or started, by the day: "last used today", "last used Oct 12". */
  const lastUsed = (iso: string | null) => (!shortDate(iso) ? t("in use") : new Date(iso!).toDateString() === new Date().toDateString() ? t("last used today") : t("last used {day}", { day: shortDate(iso)! }));
  const planName = () => (plan?.role === "owner" ? t("account") : plan?.plan === "pro" ? t("Pro plan") : plan?.plan === "run" ? t("Run plan") : plan?.plan === "business" ? t("Business plan") : t("plan"));
  const computers = (n: number) => tn(n, "{n} computer", "{n} computers");

  /** The line under the plan's: this computer among the account's, and Manage, which opens them. */
  function devicesLine(): HTMLElement | null {
    if (devices?.state !== "active") return devices?.problem ? h("p", { className: "account-line offline", textContent: localize(devices.problem) }) : null;
    const limits = devices.limits;
    const manage = button("link", managing ? t("Done") : t("Manage"), () => {
      managing = !managing;
      confirming = null;
      render();
    });
    manage.setAttribute("aria-expanded", String(managing));
    const count = !limits ? t("This computer is on your account") : limits.maxDevices === null ? t("This computer · {computers}", { computers: computers(limits.used) }) : tn(limits.maxDevices, "This computer · {used} of {n} computer", "This computer · {used} of {n} computers", { used: limits.used });
    return h("p", { className: "account-devices" }, h("span", { textContent: count }), manage);
  }

  /** The account's computers, each but this one with Remove, and what removing one costs. */
  function deviceList(): HTMLElement[] {
    if (!devices) return [];
    const rows = devices.devices.map((row) => {
      const detail = row.current ? t("this computer") : row.status === "PENDING" ? t("not set up yet") : lastUsed(row.lastSeenAt);
      const item = h(
        "li",
        { className: "device" },
        h("span", { className: "device-text" }, h("span", { className: "device-name", textContent: nameOf(row), title: nameOf(row) }), h("span", { className: "device-detail", textContent: `${platformName(row.platform)} · ${detail}` })),
        ...(row.current || confirming === row.installationId ? [] : [button("link danger", t("Remove"), () => { confirming = row.installationId; render(); })]),
      );
      if (row.current) item.classList.add("current");
      return confirming === row.installationId ? [item, removal(row)] : [item];
    });
    const limits = devices.limits;
    const swaps = !limits ? null : limits.swapsLeft === null || limits.swapsPer30Days === null
      ? t("Your account has no limit on computers, removals or profiles.")
      : limits.swapsLeft > 0
        ? tn(limits.swapsPer30Days, "{left} of {n} removal left in the last 30 days.", "{left} of {n} removals left in the last 30 days.", { left: limits.swapsLeft })
        : shortDate(limits.nextSwapAt) ? t("No removals left in the last 30 days: the next is free on {day}.", { day: shortDate(limits.nextSwapAt)! }) : t("No removals left in the last 30 days.");
    // A removal being asked about says the removals left itself.
    const asking = devices.devices.some((row) => row.installationId === confirming && row.status !== "PENDING");
    return [h("ul", { className: "devices" }, ...rows.flat()), ...(swaps && !asking ? [h("p", { className: "account-line", textContent: swaps })] : [])];
  }

  /** Asks before `row` is removed, saying what it does: signed out at once, back only by signing in again, and one of the plan's removals. */
  function removal(row: DeviceRow): HTMLElement {
    const name = nameOf(row);
    const limits = devices?.limits;
    const left = limits && limits.swapsPer30Days !== null && limits.swapsLeft !== null ? tn(limits.swapsPer30Days, "Your {plan} allows {n} removal every 30 days, and you have {left} left.", "Your {plan} allows {n} removals every 30 days, and you have {left} left.", { plan: planName(), left: limits.swapsLeft }) : "";
    const message = row.status === "PENDING"
      ? t("Remove {computer}? It was never set up, so removing it doesn't count against your removals.", { computer: name })
      : `${t("Remove {computer}? It's signed out of OneProfile at once, and can come back only by signing in again.", { computer: name })} ${left}`;
    const problem = h("div", { className: "form-error", role: "alert", hidden: true });
    const back = button("secondary", t("Cancel"), () => { confirming = null; render(); });
    const go = h("button", { className: "secondary danger", type: "button", textContent: t("Remove") });
    go.addEventListener("click", () => {
      go.disabled = true;
      back.disabled = true;
      api.removeDevice(row.installationId).then(
        (next) => {
          confirming = null;
          // A switch refused for too many computers may fit now.
          upgradeSaid = null;
          showDevices(next);
        },
        (err) => {
          go.disabled = false;
          back.disabled = false;
          problem.hidden = false;
          problem.textContent = cleanError(err);
        },
      );
    });
    return h("li", { className: "device-confirm", role: "group", ariaLabel: t("Remove {computer}", { computer: name }) }, h("p", { textContent: message.trim() }), problem, h("div", { className: "account-actions" }, back, go));
  }

  /** What this computer needs of the card, for a signed-in account: a computer removed for it; or the line and, managing, the list. */
  function deviceParts(): HTMLElement[] {
    if (!devices) return [];
    if (devices.state === "limit") {
      const max = devices.limits?.maxDevices;
      const known = max !== undefined && max !== null;
      const words = !known ? t("All the computers your plan allows are in use.") : tn(max, "Your {plan} allows {n} computer, and it's in use.", "Your {plan} allows {n} computers, and they're in use.", { plan: planName() });
      // Run's 1 computer: Pro has 2.
      const more = plan?.plan === "run" ? [h("div", { className: "account-actions" }, upgradeButton(switchActions().pro, "primary"))] : [];
      const remove = known && max === 1 ? t("To use OneProfile on this one, remove it below.") : t("To use OneProfile on this one, remove one of them below.");
      return [panel("warn", t("Computer limit reached"), null, panelText([words, remove, ...(more.length ? [t("Or switch to Pro for 2 computers.")] : [])].join(" ")), ...more), ...deviceList()];
    }
    const line = devicesLine();
    return [...(line ? [line] : []), ...(managing ? deviceList() : [])];
  }

  const sessionElsewhere = () => session?.state === "elsewhere" || session?.state === "taken-over";

  /** The session on another computer, its screen closed: which, and Use it here instead, which opens the screen again. */
  function sessionLine(): HTMLElement | null {
    if (!sessionElsewhere() || session?.screen) return null;
    const words = session?.state === "taken-over" ? t("Moved to {computer}", { computer: computerName(session) }) : t("In use on {computer}", { computer: computerName(session!) });
    return h("p", { className: "account-session" }, h("span", { textContent: words, title: words }), button("link", t("Use it here instead"), () => void api.showSession()));
  }

  /** A run that couldn't be paid for: what happened, and Update card (the portal) or Confirm payment (Stripe's page for the run). */
  function paymentPanel(): HTMLElement | null {
    if (!payment) return null;
    const action = payment.action === "confirm-payment" ? { kind: "confirm-payment" as const, label: t("Confirm payment") } : { kind: "update-card" as const, label: t("Update card") };
    return panel(payment.kind === "authentication" ? "warn" : "danger", localize(payment.title), null, panelText(localize(payment.text)), h("div", { className: "account-actions" }, upgradeButton(action, "primary")));
  }

  /**
   * Whether the profile the last run was for is on the plan: a line where it is (saying a person
   * swapped in); where it isn't, a panel saying why its runs don't start, with Replace this person
   * where a swap can take it on, which asks first, saying it uses one of the plan's person swaps.
   */
  function claimLine(): HTMLElement | null {
    if (!claim) return null;
    if (claim.included) {
      const swapped = claim.change !== "swapped" ? "" : typeof claim.swapsLeft === "number" ? ` · ${tn(claim.swapsLeft, "swapped in, {n} swap left", "swapped in, {n} swaps left")}` : ` · ${t("swapped in")}`;
      const text = claim.max === null ? tn(claim.used, "{profile}: {n} profile on your account", "{profile}: {n} profiles on your account", { profile: claim.profile })
        : `${tn(claim.max, "{profile}: {used} of {n} profile on your plan", "{profile}: {used} of {n} profiles on your plan", { profile: claim.profile, used: claim.used })}${swapped}`;
      return h("p", { className: "account-plan", textContent: text });
    }
    const shown = claim;
    const canSwap = !!shown.profileId && shown.replaceable === true && shown.swapsLeft !== 0;
    const problem = h("div", { className: "form-error", role: "alert", hidden: true });
    if (!replacing) {
      const actions = canSwap ? [h("div", { className: "account-actions" }, button("primary", tr(REPLACE_PERSON), () => { replacing = true; render(); }))] : [];
      return panel("warn", t("{profile} isn't covered", { profile: shown.profile }), null, panelText(claimRefusal(shown)), ...actions);
    }
    const back = button("secondary", t("Cancel"), () => { replacing = false; render(); });
    const go = h("button", { className: "primary", type: "button", textContent: t("Replace") });
    go.addEventListener("click", () => {
      go.disabled = true;
      back.disabled = true;
      api.replacePerson(shown.profileId!).then(
        (next) => {
          replacing = false;
          claim = next;
          render();
        },
        (err) => {
          go.disabled = false;
          back.disabled = false;
          problem.hidden = false;
          problem.textContent = cleanError(err);
        },
      );
    });
    return panel("warn", tr(REPLACE_PERSON), null, panelText(replaceQuestion(shown)), problem, h("div", { className: "account-actions" }, back, go));
  }

  /**
   * The referral link to give a friend, with Copy link (its address the tooltip), and what its
   * referrals earned; while the account may still, Have a referral code?. None for the owner's.
   */
  function referralParts(): HTMLElement[] {
    const referral = rewards?.referral;
    if (!referral) return [];
    const parts: HTMLElement[] = [];
    if (referral.link) {
      const copy = button("link", copied ? t("Copied") : t("Copy link"), () => {
        void api.copyReferralLink().then((done) => {
          copied = done;
          render();
          if (done) setTimeout(() => {
            copied = false;
            if (view?.email) render();
          }, 3000);
        });
      });
      copy.setAttribute("aria-label", t("Copy your referral link, {link}", { link: referral.link }));
      parts.push(h("p", { className: "account-devices account-referral" }, h("span", { textContent: t("Your referral link"), title: referral.link }), copy));
    } else parts.push(h("p", { className: "account-devices account-referral" }, h("span", { textContent: t("Your referral code · {code}", { code: referral.code }) })));
    const earned = referral.earnedCents
      ? referral.creditCents
        ? tn(referral.referrals, "{amount} credit left · {n} friend referred", "{amount} credit left · {n} friends referred", { amount: dollars(referral.creditCents, true) })
        : tn(referral.referrals, "{amount} in credits used · {n} friend referred", "{amount} in credits used · {n} friends referred", { amount: dollars(referral.earnedCents, true) })
      : t("Get {amount} off when a friend joins with it and pays.", { amount: dollars(Number(REFERRAL_CREDIT.slice(1)) * 100, true) });
    const line = h("p", { className: "account-line", textContent: earned });
    if (referral.creditCents) line.title = t("Taken off your next runs before they're charged, or your next invoice");
    parts.push(line);
    if (rewards?.canEnterCode) parts.push(entering === "referral" ? codeForm("referral") : h("p", { className: "account-line" }, button("link", t("Have a referral code?"), () => ask("referral"))));
    return parts;
  }

  /** On OneProfile Run: the promo code its runs are charged with, and what it takes off; or, with none, Have a promo code?. */
  function promotionParts(): HTMLElement[] {
    if (rewards?.promotion) return [h("p", { className: "account-line account-promotion", textContent: t("Promo {code}: {what}", { code: rewards.promotion.code, what: localize(rewards.promotion.words) }) })];
    if (!rewards?.canRedeem || plan?.plan !== "run") return [];
    return [entering === "promotion" ? codeForm("promotion") : h("p", { className: "account-line" }, button("link", t("Have a promo code?"), () => ask("promotion")))];
  }

  /** Opens the code `kind` under its line, its field ready to type in. */
  function ask(kind: "referral" | "promotion"): void {
    entering = kind;
    typed = "";
    render();
    body.querySelector<HTMLInputElement>(".account-code input")?.focus();
  }

  /** A friend's referral code or a promo code, asked under its line: Apply sends it, Cancel closes it; what was wrong is said in it. */
  function codeForm(kind: "referral" | "promotion"): HTMLElement {
    const label = kind === "referral" ? t("Friend's referral code") : t("Promo code");
    const input = h("input", { name: `${kind}-code`, value: typed, autocomplete: "off", spellcheck: false, maxLength: kind === "referral" ? 12 : 20, placeholder: kind === "referral" ? "K7Q2M9XD" : "SPRING20", ariaLabel: label });
    input.addEventListener("input", () => (typed = input.value));
    const problem = h("div", { className: "form-error", role: "alert", hidden: true });
    const back = button("secondary", t("Cancel"), () => {
      entering = null;
      render();
    });
    const go = h("button", { className: "primary", type: "submit", textContent: t("Apply") });
    const el = h("form", { className: "account-code", noValidate: true, ariaLabel: label }, h("label", { className: "field" }, h("span", { textContent: label }), input), problem, h("div", { className: "account-actions" }, back, go));
    el.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!input.value.trim()) {
        input.focus();
        return;
      }
      go.disabled = true;
      back.disabled = true;
      go.textContent = t("Applying…");
      (kind === "referral" ? api.enterReferralCode(input.value) : api.redeemPromotion(input.value)).then(
        (next) => {
          const took = kind === "referral" ? !next.canEnterCode && !!next.referredBy : !!next.promotion;
          if (took) {
            entering = null;
            showRewards(next);
            return;
          }
          rewards = next;
          go.disabled = false;
          back.disabled = false;
          go.textContent = t("Apply");
          problem.hidden = false;
          problem.textContent = next.notice ? localize(next.notice) : t("That code couldn't be applied.");
        },
        (err) => {
          go.disabled = false;
          back.disabled = false;
          go.textContent = t("Apply");
          problem.hidden = false;
          problem.textContent = cleanError(err);
        },
      );
    });
    return el;
  }

  /** The rewards as the main process says them; a code applied is said for a while, then the card goes back to how it stands. */
  function showRewards(next: RewardsView): void {
    const said = next.notice;
    rewards = next;
    if (said && said !== rewardsNotice && !entering) {
      rewardsNotice = said;
      setTimeout(() => {
        if (rewardsNotice !== said) return;
        rewardsNotice = null;
        if (view?.email) render();
      }, 10_000);
    }
    if (next.state === "unknown") entering = null;
    if (view?.email) render();
  }

  /** The account's email, with Change email (while its panel is closed); the panel under it while open. */
  function emailParts(): HTMLElement[] {
    const email = view?.email ?? "";
    const change = emailPanel ? [] : [button("link", t("Change email"), () => openEmailPanel())];
    const row = h("p", { className: "account-devices account-email-row" }, h("span", { className: "account-email", textContent: email, title: email }), ...change);
    return [row, ...(emailPanel ? [emailPanel] : [])];
  }

  /** Opens Change email's panel for the step the main process says (none yet: the new address and password), its first field ready to type in. */
  function openEmailPanel(): void {
    const step = view?.emailChange ?? null;
    emailPanel = step?.kind === "code" ? emailCodeForm(step) : emailStartForm(step);
    emailPanelFor = stepKey(step);
    render();
    emailPanel?.querySelector<HTMLInputElement>("input:not([hidden]):not([type=checkbox])")?.focus();
  }

  const stepKey = (step: EmailChangeStep | null) => (step ? `${step.kind}|${step.email}` : "start");

  function closeEmailPanel(): void {
    emailPanel = null;
    emailPanelFor = null;
    emailSaid = null;
  }

  /** What a Change email request answered: the next step's panel, or, the email changed (or the change gone), the panel closed. */
  function showEmailStep(next: AuthView): void {
    view = next;
    if (!next.emailChange) closeEmailPanel();
    else if (stepKey(next.emailChange) !== emailPanelFor) {
      emailSaid = null;
      openEmailPanel();
      return;
    }
    render();
  }

  /**
   * The new address and the password (and the authenticator's code, where the account asks for
   * it): Send code has the backend check the address and email its code there. Asked again with
   * the address filled in, where a new code needs the password again ("password").
   */
  function emailStartForm(step: EmailChangeStep | null): HTMLElement {
    const address = h("input", { type: "email", name: "new-email", autocomplete: "email", spellcheck: false, value: step?.email ?? "", ariaLabel: t("New email") });
    const password = h("input", { type: "password", name: "email-password", autocomplete: "current-password", ariaLabel: t("Your password") });
    const code = h("input", { name: "email-authenticator", inputMode: "numeric", autocomplete: "one-time-code", maxLength: 6, className: "code-input", placeholder: t("6-digit code"), ariaLabel: t("Authenticator code") });
    const codeField = h("label", { className: "field", hidden: step?.kind !== "authenticator" }, h("span", { textContent: t("Authenticator code") }), code);
    const problem = h("div", { className: "form-error", role: "alert", hidden: true });
    const back = button("secondary", t("Cancel"), () => cancelEmail());
    const go = h("button", { className: "primary", type: "submit", textContent: t("Send code") });
    const words = step?.kind === "password"
      ? t("To send a new code to {email}, enter your password again.", { email: step.email })
      : t("We'll email a code to the new address. Your email stays as it is until you enter the code.");
    const el = h(
      "form",
      { className: "account-code account-email-change", noValidate: true, ariaLabel: t("Change your email") },
      h("p", { className: "account-subhead", textContent: t("Change your email") }),
      h("p", { className: "account-line", textContent: words }),
      h("label", { className: "field" }, h("span", { textContent: t("New email") }), address),
      h("label", { className: "field" }, h("span", { textContent: t("Your password") }), password),
      codeField,
      problem,
      h("div", { className: "account-actions" }, back, go),
    );
    el.addEventListener("submit", (event) => {
      event.preventDefault();
      const empty = [address, password, ...(codeField.hidden ? [] : [code])].find((input) => !input.value.trim());
      if (empty) {
        empty.focus();
        return;
      }
      go.disabled = true;
      back.disabled = true;
      go.textContent = t("Sending…");
      problem.hidden = true;
      api.startEmailChange(address.value, password.value, codeField.hidden ? "" : code.value).then(
        (next) => {
          go.disabled = false;
          back.disabled = false;
          go.textContent = t("Send code");
          if (next.emailChange?.kind === "authenticator") {
            view = next;
            codeField.hidden = false;
            problem.hidden = false;
            problem.textContent = t("Enter the code from your authenticator app too.");
            code.focus();
            return;
          }
          showEmailStep(next);
        },
        (err) => {
          go.disabled = false;
          back.disabled = false;
          go.textContent = t("Send code");
          problem.hidden = false;
          problem.textContent = cleanError(err);
        },
      );
    });
    return el;
  }

  /** The code emailed to the new address: Change email makes it the account's; Send a new code emails another (the one before stops working). */
  function emailCodeForm(step: Extract<EmailChangeStep, { kind: "code" }>): HTMLElement {
    const code = h("input", { name: "email-code", inputMode: "numeric", autocomplete: "one-time-code", maxLength: 6, className: "code-input", placeholder: t("6-digit code"), ariaLabel: t("Code") });
    const problem = h("div", { className: "form-error", role: "alert", hidden: true });
    const said = h("p", { className: "account-line", role: "status", hidden: !emailSaid, textContent: emailSaid ?? "" });
    const back = button("secondary", t("Cancel"), () => cancelEmail());
    const go = h("button", { className: "primary", type: "submit", textContent: t("Change email") });
    const resend = button("link", t("send a new code"), () => {
      resend.disabled = true;
      problem.hidden = true;
      api.resendEmailCode().then(
        (next) => {
          resend.disabled = false;
          if (next.emailChange?.kind === "code") {
            emailSaid = t("A new code is on its way. The one before no longer works.");
            said.textContent = emailSaid;
            said.hidden = false;
          }
          showEmailStep(next);
        },
        (err) => {
          resend.disabled = false;
          problem.hidden = false;
          problem.textContent = cleanError(err);
        },
      );
    });
    const el = h(
      "form",
      { className: "account-code account-email-change", noValidate: true, ariaLabel: t("Enter the code emailed to your new address") },
      h("p", { className: "account-subhead", textContent: t("Check your email") }),
      h("p", { className: "account-line", textContent: t("Enter the 6-digit code we emailed to {email}. Until you do, you sign in with your current email.", { email: step.email }) }),
      h("label", { className: "field" }, h("span", { textContent: t("Code") }), code),
      h("p", { className: "account-line account-resend" }, ...tf<Node>("Didn't get it? Check your spam folder, or {resend}", { resend })),
      said,
      problem,
      h("div", { className: "account-actions" }, back, go),
    );
    el.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!code.value.trim()) {
        code.focus();
        return;
      }
      go.disabled = true;
      back.disabled = true;
      go.textContent = t("Changing…");
      problem.hidden = true;
      api.confirmEmailChange(code.value).then(
        (next) => showEmailStep(next),
        (err) => {
          go.disabled = false;
          back.disabled = false;
          go.textContent = t("Change email");
          problem.hidden = false;
          problem.textContent = cleanError(err);
        },
      );
    });
    return el;
  }

  /** Change email given up: the email stays as it was. */
  function cancelEmail(): void {
    closeEmailPanel();
    // Closed at once: a render before the main process answers doesn't open it again.
    if (view) view = { ...view, emailChange: null };
    render();
    void api.cancelEmailChange().then(show, () => undefined);
  }

  /**
   * The account's data: Download, which saves everything the backend holds about the account where
   * the user picks, and Delete account (not for the owner's), which opens the panel that asks
   * first; what Download said under it.
   */
  function dataParts(): HTMLElement[] {
    const download = button("link", downloading ? t("Downloading…") : t("Download"), () => {
      downloading = true;
      dataSaid = null;
      render();
      api.downloadAccountData().then(
        (saved) => {
          downloading = false;
          const text = saved ? t("Saved {file}.", { file: saved.file }) : "";
          dataSaid = saved ? { text, error: false } : null;
          render();
          if (saved) setTimeout(() => {
            if (dataSaid?.text !== text) return;
            dataSaid = null;
            if (view?.email) render();
          }, 10_000);
        },
        (err) => {
          downloading = false;
          dataSaid = { text: cleanError(err), error: true };
          render();
        },
      );
    });
    download.disabled = downloading;
    download.setAttribute("aria-label", t("Download your data: everything OneProfile's servers hold about your account, as a file"));
    const remove = plan?.role === "owner" || deletePanel ? [] : [button("link danger", t("Delete account"), () => {
      deletePanel = deleteForm();
      dataSaid = null;
      render();
      deletePanel.querySelector<HTMLInputElement>("input[type=password]")?.focus();
    })];
    const said = dataSaid ? [h("p", { className: dataSaid.error ? "form-error" : "account-line", role: dataSaid.error ? "alert" : "status", textContent: dataSaid.text })] : [];
    return [h("p", { className: "account-devices account-data" }, h("span", { textContent: t("Your data") }), download, ...remove), ...said, ...(deletePanel ? [deletePanel] : [])];
  }

  /** Help improve sites' switch, with what it sends in a line: offered once the account agreed to it. */
  function improveParts(): HTMLElement[] {
    if (!improve?.offered) return [];
    const box = h("input", { type: "checkbox", name: "improve-sites", checked: improve.on });
    box.addEventListener("change", () => {
      box.disabled = true;
      improveSaid = null;
      api.setImproveSites(box.checked).then(
        (next) => {
          improve = next;
          render();
        },
        (err) => {
          improveSaid = cleanError(err);
          render();
        },
      );
    });
    const note = improve.on ? t("Sends how each site's run ended, never your details, so broken sites get fixed.") : t("Off: nothing about your runs is sent from this computer.");
    return [
      h("label", { className: "include-done account-improve" }, box, h("span", { textContent: t("Help improve sites") })),
      h("p", { className: "account-line account-improve-note", textContent: note }),
      ...(improveSaid ? [h("p", { className: "form-error", role: "alert", textContent: improveSaid })] : []),
    ];
  }

  /**
   * Asks before the account is deleted, saying what goes and what stays, with its password (and,
   * where the account asks, its authenticator's code) and whether this computer's profiles go too.
   * Deleted, the window loads the sign-in screen again, which says so.
   */
  function deleteForm(): HTMLElement {
    const password = h("input", { type: "password", name: "delete-password", autocomplete: "current-password", ariaLabel: t("Your password") });
    const code = h("input", { name: "delete-code", inputMode: "numeric", autocomplete: "one-time-code", maxLength: 6, className: "code-input", placeholder: t("6-digit code"), ariaLabel: t("Authenticator code") });
    const codeField = h("label", { className: "field", hidden: true }, h("span", { textContent: t("Authenticator code") }), code);
    const profiles = h("input", { type: "checkbox", name: "delete-profiles", checked: true });
    const hint = h("p", { className: "account-line" });
    const sayHint = () => (hint.textContent = profiles.checked ? t("They're gone for good, unless you exported them with Move to a new computer.") : t("They stay on this computer, encrypted, and the next OneProfile account signed in here gets them."));
    profiles.addEventListener("change", sayHint);
    sayHint();
    const problem = h("div", { className: "form-error", role: "alert", hidden: true });
    const back = button("secondary", t("Cancel"), () => {
      deletePanel = null;
      render();
    });
    const go = h("button", { className: "secondary danger", type: "submit", textContent: t("Delete account") });
    const el = h(
      "form",
      { className: "device-confirm account-delete", noValidate: true, ariaLabel: t("Delete your OneProfile account") },
      h("p", { className: "account-subhead", textContent: t("Delete your OneProfile account? This can't be undone.") }),
      h("p", { textContent: t("Any plan you have ends now, with no refund for the rest of its billing period. Stripe removes your card. Your computers are signed out and your phones are unpaired. Everything our servers hold about the account is deleted, including your backup.") }),
      h("p", { className: "account-line", textContent: t("What stays: Stripe's record of your payments, which the law requires. For each computer that had the free trial, a scrambled code that names no account also stays, so that computer gets no second trial. To keep a copy of your data, download it first.") }),
      h("label", { className: "agree" }, profiles, h("span", { textContent: t("Also delete my profiles on this computer") })),
      hint,
      h("label", { className: "field" }, h("span", { textContent: t("Your password") }), password),
      codeField,
      problem,
      h("div", { className: "account-actions" }, back, go),
    );
    el.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!password.value) {
        password.focus();
        return;
      }
      go.disabled = true;
      back.disabled = true;
      go.textContent = t("Deleting…");
      problem.hidden = true;
      api.deleteAccount(password.value, codeField.hidden ? "" : code.value, profiles.checked).then(
        (answer) => {
          // Deleted, the sign-in has ended: the window loads the sign-in screen again, which says so.
          if (answer.state === "deleted") return;
          go.disabled = false;
          back.disabled = false;
          go.textContent = t("Delete account");
          codeField.hidden = false;
          problem.hidden = false;
          problem.textContent = t("Enter the code from your authenticator app too.");
          code.focus();
        },
        (err) => {
          go.disabled = false;
          back.disabled = false;
          go.textContent = t("Delete account");
          problem.hidden = false;
          problem.textContent = cleanError(err);
        },
      );
    });
    return el;
  }

  /** The backend's line under a signed-in account: whether it answers, and for a test build, which it is. */
  function statusLine(): HTMLElement {
    const line = h("p", { className: "account-line" });
    const environment = status?.environment && status.environment !== "prod" ? ` · ${status.environment}${status.version ? ` ${status.version}` : ""}` : "";
    if (!status) line.textContent = t("Checking the connection…");
    else if (status.state === "online") line.textContent = `${t("Connected")}${environment}`;
    else if (status.state === "offline") {
      line.textContent = t("Offline: OneProfile's server can't be reached");
      line.classList.add("offline");
    } else if (status.state === "mismatch") {
      line.textContent = `${t("The server answers as another environment")}${environment}`;
      line.classList.add("offline");
    } else line.hidden = true;
    return line;
  }

  function renderPill(): void {
    if (!view) return;
    const screen = view.email && view.terms !== "required" ? accountStatus() : null;
    const [text, kind] = view.email
      ? view.terms === "required"
        ? [t("Terms to accept"), "needs-user"]
        : sessionElsewhere()
          ? [t("In use elsewhere"), "needs-user"]
          : devices?.state === "limit"
            ? [t("Computer limit"), "needs-user"]
            : payment && view.terms === "accepted"
              ? [t("Payment issue"), "needs-user"]
              : screen
                ? [screen.pill, PILL[screen.tone]]
                : [t("Signed in"), "submitted"]
      : [t("Not signed in"), ""];
    pill.textContent = text;
    pill.className = `pill ${kind}`;
  }

  function render(): void {
    if (!view) return;
    card.hidden = !view.available || !view.email;
    renderPill();
    const signedIn = !!view.email;
    signOut.hidden = !signedIn;
    const notice = view.notice ? [h("p", { className: "account-notice", role: "status", textContent: localize(view.notice) })] : [];
    // Open for what the account or this computer needs: a plan to act on, a computer to remove; and while managing them.
    const needsDevice = signedIn && (devices?.state === "limit" || managing);
    const screen = signedIn && view.terms !== "required" ? accountStatus() : null;
    const needsPlan = !!screen && !screen.line && screen.kind !== "trial";
    // A change of the email under way (asked before the window loaded again): its panel opens.
    if (signedIn && view.emailChange && !emailPanel) {
      openEmailPanel();
      return;
    }
    const folded = signedIn && view.terms !== "required" && !needsDevice && !needsPlan && !payment && !deletePanel && !emailPanel;
    card.classList.toggle("folded", folded);
    if (signedIn) {
      // Asked again for each account, and once its terms are accepted, which starts a new account's trial.
      const asking = `${view.email}|${view.terms}`;
      if (planFor !== asking) {
        if (planFor?.split("|")[0] !== view.email) {
          plan = null;
          onPlan(null);
        }
        planFor = asking;
        if (view.terms !== "required") askPlan();
        if (!upgrade) void api.getUpgrade().then((next) => {
          upgrade = next;
          if (view?.email) render();
        });
      }
      // Help improve sites is offered by the terms accepted, so asked again as they change.
      if (improveFor !== asking) {
        improveFor = asking;
        improve = null;
        improveSaid = null;
        if (view.terms === "accepted") void api.getImproveSites().then((next) => {
          if (improveFor !== asking) return;
          improve = next;
          if (view?.email) render();
        });
      }
      // This computer is registered once the terms are accepted (every device route needs them), for each account.
      if (view.terms === "accepted" && devicesFor !== view.email) {
        devicesFor = view.email;
        devices = null;
        claim = null;
        askDevices();
      }
      const claimed = claimLine();
      const paid = view.terms === "accepted" ? paymentPanel() : null;
      const elsewhere = view.terms === "accepted" ? sessionLine() : null;
      const accepted = view.terms === "accepted";
      body.replaceChildren(
        ...emailParts(),
        ...(screen ? [statusElement(screen)] : []),
        ...(accepted && screen?.line ? promotionParts() : []),
        ...(paid ? [paid] : []),
        ...(upgradeSaid ? [h("p", { className: "account-line", role: "status", textContent: localize(upgradeSaid) })] : []),
        ...(view.terms === "accepted" ? deviceParts() : []),
        ...(elsewhere ? [elsewhere] : []),
        ...(claimed ? [claimed] : []),
        ...(accepted ? referralParts() : []),
        ...(accepted && rewardsNotice ? [h("p", { className: "account-notice", role: "status", textContent: localize(rewardsNotice) })] : []),
        ...dataParts(),
        ...(accepted ? improveParts() : []),
        statusLine(),
        // The sidebar's own line under it, once the terms are accepted: the first-run guide's way back.
        ...(view.terms === "accepted" ? [extra()].filter((el): el is HTMLElement => !!el) : []),
        ...(view.terms === "accepted" && devices?.notice ? [h("p", { className: "account-notice", role: "status", textContent: localize(devices.notice) })] : []),
        ...(view.terms === "accepted" && sessionNotice ? [h("p", { className: "account-notice", role: "status", textContent: localize(sessionNotice) })] : []),
        ...notice,
      );
      if (statusFor !== view.email) {
        statusFor = view.email;
        status = null;
        void api.backendStatus().then((next) => {
          status = next;
          if (view?.email) render();
        });
      }
      return;
    }
    // Signed out, the window shows the sign-in screen (gate.ts) and loads again: nothing of the account is kept.
    statusFor = null;
    planFor = null;
    if (plan) onPlan(null);
    plan = null;
    upgradeSaid = null;
    devicesFor = null;
    devices = null;
    managing = false;
    confirming = null;
    claim = null;
    rewards = null;
    entering = null;
    rewardsNotice = null;
    dataSaid = null;
    downloading = false;
    deletePanel = null;
    improve = null;
    improveFor = null;
    improveSaid = null;
    closeEmailPanel();
    body.replaceChildren(...notice);
  }

  function show(next: AuthView): void {
    view = next;
    render();
  }

  signOut.addEventListener("click", () => {
    signOut.disabled = true;
    void act(() => api.signOut()).finally(() => (signOut.disabled = false));
  });
  api.onAuth(show);
  // The plan as the backend said it after a request was refused (403 account_expired, say).
  api.onPlan((next) => showPlan(next));
  api.onDevices((next) => {
    // Another account's, or none: signed out, the card is shown anew from the account's view.
    if (view?.email && devicesFor === view.email) showDevices(next);
  });
  // Asked again as the window comes back, at most every 5 minutes (or at once after a failed ask):
  // a computer removed from the account meanwhile is signed out then, not at the next restart.
  // Back from Stripe's page (a billing button said to wait for the plan here): asked at once.
  window.addEventListener("focus", () => {
    if (view?.email && view.terms !== "required" && (upgradeSaid || Date.now() - planAskedAt > 5 * 60_000)) askPlan();
    else if (view?.email && view.terms === "accepted") askQuote(60_000);
    if (!view?.email || view.terms !== "accepted" || devicesFor !== view.email) return;
    if (devices?.state === "limit") return;
    if (devices?.state === "unknown" || Date.now() - devicesAskedAt > 5 * 60_000) askDevices();
  });
  // The session's changes: the line while it is elsewhere, and once it is back here, a notice for a while.
  const showSession = (next: SessionView) => {
    if (next.notice && next.notice !== session?.notice) {
      const said = next.notice;
      sessionNotice = said;
      setTimeout(() => {
        if (sessionNotice !== said) return;
        sessionNotice = null;
        if (view?.email) render();
      }, 10_000);
    }
    if (next.state !== "held") sessionNotice = null;
    session = next;
    if (view?.email) render();
  };
  api.onSession(showSession);
  void api.getSession().then(showSession, () => undefined);
  api.onProfileClaim((next) => {
    if (next.profileId !== claim?.profileId || next.included) replacing = false;
    claim = next;
    if (view?.email) render();
  });
  // A run that couldn't be paid for, and once one starts, its end; asked once, as one may have been refused before the card showed.
  const showPayment = (next: RunPaymentView | null) => {
    payment = next;
    // What Update card or Confirm payment said is about this problem: a new one, or its end, ends it.
    upgradeSaid = null;
    if (view?.email) render();
  };
  api.onRunPayment(showPayment);
  void api.getRunPayment().then(showPayment, () => undefined);
  // The referral link and Run's promo code, as each GET /me answers them; asked once, as the plan was before the card showed.
  api.onRewards(showRewards);
  void api.getRewards().then(showRewards, () => undefined);
  // The time left (the payment's grace) counted down; once it, or a cancelled plan, is up, or every 15
  // minutes, the backend is asked again what the account is now.
  setInterval(() => {
    if (!view?.email || view.terms === "required") return;
    const now = Date.now();
    for (const left of body.querySelectorAll<HTMLElement>("[data-until]")) left.textContent = countdown(Number(left.dataset.until), now);
    const end = plan?.state === "PAST_DUE" && plan.graceEndsAt ? Date.parse(plan.graceEndsAt) : plan?.state === "CANCELLED" && plan.periodEnd ? Date.parse(plan.periodEnd) : null;
    if (end !== null && end <= now && endAsked !== end) {
      endAsked = end;
      askPlan();
    } else if (now - planAskedAt > 15 * 60_000) askPlan();
  }, 1000);
  const refresh = async () => {
    try {
      show(await api.getAuth());
    } catch (err) {
      card.hidden = false;
      body.replaceChildren(h("div", { className: "form-error", role: "alert", textContent: cleanError(err) }));
    }
  };
  void refresh();
  return {
    refresh,
    render: () => {
      if (view?.email) render();
    },
  };
}
