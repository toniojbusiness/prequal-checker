import { formatDate, formatNumber, localize, t, tn } from "../shared/i18n";
import type { Api, SiteSection, WelcomeOffersView } from "../shared/types";
import { byEnd, dayIn, WELCOME_GROUPS, type WelcomeGroup, welcomeGroup } from "../shared/welcomeOffers";
import { tally } from "./text";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];
type Offer = WelcomeOffersView["offers"][number];

export interface WelcomeList {
  /** Whether the list is open, in the overview's place. */
  isOpen(): boolean;
  /** Closes it, where something else takes the stage. */
  close(): void;
  /** Its way in under the Sign-ups tab, and the list itself while it shows. */
  render(): void;
  /** Another profile's: its setting and offers are read again. */
  refresh(): Promise<void>;
}

/** The parts folded away under the offers to use. */
const FOLDED: Record<Exclude<WelcomeGroup, "open">, string> = { used: t("Used"), ended: t("Ended"), hidden: t("Hidden") };

/** How long a copied code's button says so. */
const COPIED_MS = 2000;

/** A day of an offer: "Jan 14", with its year where it isn't this one. */
function dayOf(date: Date): string {
  return formatDate(date, { month: "short", day: "numeric", ...(date.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
}

/**
 * The Welcome offers list, in the stage in the overview's place: the discounts the profile in
 * use's stores emailed after the sign-ups made here, the soonest to end first, each with the
 * email's own sentence, its code to copy and its store to open; those used, ended and hidden are
 * folded away under them. Off until turned on, it says what turning it on reads. Its way in is a
 * button under the Sign-ups tab. The main process reads the emails (src/main/welcomeOffers.ts)
 * and pushes each change.
 */
export function initWelcomeOffers(api: Api, h: H, root: HTMLElement, bar: HTMLElement, options: {
  section(): SiteSection;
  hasProfile(): boolean;
  /** Why the list can't open now (a run holds the site panel), or "". */
  why(): string;
  freeStage(): void;
  /** The list opened or closed: the stage shows it or the overview. */
  changed(): void;
  /** The Gmail card's own step to connect, in view. */
  connectGmail(): void;
  cleanError(err: unknown): string;
  timeOf(iso: string): string;
}): WelcomeList {
  let view: WelcomeOffersView = { agreed: false, on: false, connected: false, elsewhere: null, checking: null, last: null, offers: [] };
  let open = false;
  let error = "";
  /** The folded parts that are open, so a check's progress never shuts them. */
  const unfolded = new Set<WelcomeGroup>();
  let signature = "";

  const openButton = h("button", { className: "secondary offers-open", type: "button" });
  openButton.dataset.focus = "welcome:open";
  openButton.setAttribute("aria-controls", root.id);
  bar.replaceChildren(openButton);

  const title = h("h1", { textContent: t("Welcome offers"), tabIndex: -1 });
  title.id = "welcome-title";
  const back = h("button", { className: "secondary", type: "button", textContent: t("Back to overview") });
  const body = h("div", { className: "offers-body" });
  root.replaceChildren(h("header", { className: "offers-head" }, h("div", {}, title, h("p", { textContent: t("The discounts stores emailed you after OneProfile signed you up.") })), back), body);
  root.setAttribute("aria-labelledby", title.id);

  const button = (className: string, text: string, onClick: () => void) => {
    const b = h("button", { className, type: "button", textContent: text });
    b.addEventListener("click", onClick);
    return b;
  };

  /** Runs `ask` and shows what it answers, or why it couldn't. A button it took away gives the keyboard to the title. */
  const act = (ask: () => Promise<WelcomeOffersView>) => async () => {
    const focused = document.activeElement;
    error = "";
    try {
      view = await ask();
    } catch (err) {
      error = options.cleanError(err);
    }
    render();
    if (open && focused && focused !== document.body && !focused.isConnected && document.activeElement === document.body) title.focus();
  };

  function setOpen(next: boolean, own = true): void {
    if (next === open) return;
    open = next;
    if (open) {
      options.freeStage();
      void act(() => api.checkWelcomeOffers(false))();
    }
    options.changed();
    if (!own) return;
    if (open) title.focus();
    else openButton.focus();
  }

  openButton.addEventListener("click", () => setOpen(!open));
  back.addEventListener("click", () => setOpen(false));
  root.addEventListener("keydown", (event) => {
    if (event.key === "Escape") setOpen(false);
  });

  /** When an offer ends, marked where it is today or within three days. */
  function endPill(offer: Offer): HTMLElement[] {
    if (!offer.ends) return [];
    // Read at noon, so no time zone moves it.
    const day = new Date(`${offer.ends}T12:00:00`);
    const now = new Date();
    if (offer.ends < dayIn(now)) return [h("span", { className: "pill", textContent: t("Ended {date}", { date: dayOf(day) }) })];
    const soon = offer.ends <= dayIn(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 3));
    return [h("span", { className: `pill ${soon ? "needs-user" : "skipped"}`, textContent: offer.ends === dayIn(now) ? t("Ends today") : t("Ends {date}", { date: dayOf(day) }) })];
  }

  function rowOf(offer: Offer, group: WelcomeGroup): HTMLElement {
    const marking = (text: string, change: Parameters<Api["markWelcomeOffer"]>[2]) => button("link", text, act(() => api.markWelcomeOffer(offer.site, offer.id, change)));
    const actions: HTMLElement[] = [];
    if (offer.listed) {
      const store = button("link", t("Open store"), () => api.openWelcomeStore(offer.site));
      store.title = t("Opens {store} in your browser", { store: offer.store });
      actions.push(store);
    }
    if (group === "hidden") actions.push(marking(t("Show again"), { hidden: false }));
    else actions.push(offer.used ? marking(t("Not used yet"), { used: false }) : marking(t("Mark as used"), { used: true }), marking(t("Hide"), { hidden: true }));
    const code: HTMLElement[] = [];
    if (offer.code) {
      const text = offer.code;
      const copy = button("secondary welcome-copy", t("Copy code"), () => {
        api.copyWelcomeCode(text);
        copy.textContent = t("Copied");
        setTimeout(() => (copy.textContent = t("Copy code")), COPIED_MS);
      });
      copy.setAttribute("aria-live", "polite");
      code.push(h("div", { className: "welcome-code" }, h("code", { textContent: text, translate: false }), copy));
    }
    const quoted = (text: string) => h("p", { className: "offer-said" }, h("q", { textContent: text }));
    return h("li", { className: "offer-row welcome-row" },
      h("div", { className: "offer-main" },
        h("div", { className: "offer-site" }, h("strong", { className: "offer-name", textContent: offer.store, title: offer.store }), h("span", { className: "welcome-discount", textContent: offer.discount })),
        ...endPill(offer),
        h("span", { className: "offer-when", textContent: t("Arrived {date}", { date: dayOf(new Date(offer.at)) }) })),
      ...code,
      quoted(offer.said),
      ...(offer.endsSaid && offer.endsSaid !== offer.said ? [quoted(offer.endsSaid)] : []),
      h("div", { className: "welcome-actions" }, ...actions));
  }

  const listOf = (offers: readonly Offer[], group: WelcomeGroup) => h("ul", { className: "offer-list" }, ...offers.map((offer) => rowOf(offer, group)));

  /** What it needs before it can check, or what it does: off, with no Gmail, or with a Gmail the stores' emails don't reach. */
  function setting(): HTMLElement[] {
    const connect = () => button("primary", t("Connect Gmail"), options.connectGmail);
    if (!view.on) {
      return [h("div", { className: "welcome-off" },
        h("p", { textContent: t("If you turn this on, OneProfile reads the emails your stores send in the 14 days after each sign-up, on this computer, to list their discounts and codes.") }),
        ...(view.connected ? [] : [h("p", { textContent: t("Gmail isn't connected for this profile. Connect it first.") })]),
        h("div", { className: "welcome-actions" }, view.connected ? button("primary", t("Turn on"), act(() => api.setWelcomeOffers(true))) : connect()))];
    }
    const { checking, last } = view;
    const check = button("secondary", t("Check now"), act(() => api.checkWelcomeOffers(true)));
    check.disabled = !!checking || !view.connected;
    const said = checking ? t("Checking your stores' emails: {done} of {total}", { done: checking.done, total: checking.total }) : last ? t("Last checked {time}", { time: options.timeOf(last.at) }) : "";
    const status = h("p", { className: "welcome-status", textContent: said });
    status.setAttribute("role", "status");
    return [
      h("div", { className: "welcome-tools" }, status, check, button("link", t("Turn off"), act(() => api.setWelcomeOffers(false)))),
      ...(view.connected ? [] : [h("div", { className: "welcome-off" }, h("p", { textContent: t("Gmail isn't connected for this profile, so new offers can't be found.") }), h("div", { className: "welcome-actions" }, connect()))]),
      ...(view.elsewhere ? [h("p", { className: "gmail-warn", textContent: t("This profile signs up as {address}, but its Gmail is {account}. Stores' emails don't arrive there.", view.elsewhere) })] : []),
      ...(last?.note && !checking ? [h("p", { className: "form-error", textContent: localize(last.note) })] : []),
    ];
  }

  function render(): void {
    const now = new Date();
    const groups = new Map(WELCOME_GROUPS.map((group) => [group, view.offers.filter((offer) => welcomeGroup(offer, now) === group).sort(byEnd)]));
    const usable = groups.get("open")!;
    const why = options.why();
    openButton.disabled = !open && !!why;
    openButton.title = !open && why ? why : t("The discounts stores emailed you after OneProfile signed you up.");
    openButton.setAttribute("aria-pressed", String(open));
    openButton.replaceChildren(t("Welcome offers"), ...(view.on || usable.length ? [h("span", { className: "tab-count", textContent: formatNumber(usable.length, { useGrouping: false }) })] : []));
    const section = options.section();
    bar.hidden = (section !== "signup" && section !== "simple") || !options.hasProfile() || (!view.agreed && !view.on && !view.offers.length);
    if (!open || root.hidden) return;

    // Made again only when something it shows changed, so the site list's updates leave it be.
    const next = JSON.stringify([view, error, dayIn(now)]);
    if (next === signature) return;
    signature = next;
    const parts: HTMLElement[] = [...setting(), ...(error ? [h("p", { className: "form-error", textContent: localize(error) })] : [])];
    if (usable.length) {
      const soon = usable.filter((offer) => offer.ends).length;
      parts.push(h("p", { className: "offers-summary", textContent: tally([tn(usable.length, "{n} offer to use", "{n} offers to use"), ...(soon ? [tn(soon, "{n} says when it ends", "{n} say when they end")] : [])]) }), listOf(usable, "open"));
    } else if (view.on && !view.checking) {
      parts.push(h("p", { className: "offers-empty", textContent: t("No offers to use yet. Stores usually email a welcome offer within a few days of a sign-up.") }));
    }
    for (const group of WELCOME_GROUPS) {
      const offers = groups.get(group)!;
      if (group === "open" || !offers.length) continue;
      const more = h("details", { className: "offer-more welcome-folded", open: unfolded.has(group) }, h("summary", {}, FOLDED[group], h("span", { className: "tab-count", textContent: formatNumber(offers.length, { useGrouping: false }) })), listOf(offers, group));
      more.addEventListener("toggle", () => (more.open ? unfolded.add(group) : unfolded.delete(group)));
      parts.push(more);
    }
    body.replaceChildren(...parts);
  }

  const refresh = async () => {
    error = "";
    try {
      view = await api.welcomeOffers();
    } catch (err) {
      error = options.cleanError(err);
    }
    render();
  };
  api.onWelcomeOffers((next) => {
    view = next;
    render();
  });
  // Gmail connected or disconnected: what the list can do changed.
  api.onGmail(() => void refresh());
  void refresh();
  return { isOpen: () => open, close: () => setOpen(false, false), render, refresh };
}
