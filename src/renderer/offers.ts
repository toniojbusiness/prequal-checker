import { formatDate, formatMoney, formatNumber, locale, localize, t, tn, tr } from "../shared/i18n";
import {
  checkedAt, type Expiry, type Figure, filterRows, OFFER_GROUPS, OFFER_SORTS, OFFER_TERMS, type OfferChange, type OfferCheck, type OfferFilter, type OfferGroup, type OfferRow, offerRows,
  type OfferSort, type OfferTerm, type OfferTerms, offered, sortRows, type Stated,
} from "../shared/offers";
import { type Api, PREQUAL_RESULTS, type SiteInfo, type SiteRecord, type SiteSection } from "../shared/types";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

export interface OffersBoard {
  /** Whether the board is open, in the overview's place. */
  isOpen(): boolean;
  /** Closes it, where something else takes the stage. */
  close(): void;
  /** Its way in under the Prequalification tab, and the board itself while it shows. */
  render(): void;
}

const GROUP_TITLES: Record<OfferGroup, string> = {
  offers: t("Pre-approved and offers"),
  none: t("No offer"),
  needs: t("Needs you"),
  "not-checked": t("Not checked yet"),
};

const FILTERS: Array<[OfferFilter, string]> = [
  ["all", t("All")], ["offers", t("Offers")], ["none", t("No offer")], ["needs", t("Needs you")], ["not-checked", t("Not checked")], ["changed", t("Changed")],
];

const SORTS: Record<OfferSort, string> = {
  name: t("Sort by name"),
  checked: t("Sort by last check"),
  amount: t("Sort by highest limit or amount"),
  apr: t("Sort by lowest APR"),
  fee: t("Sort by lowest annual fee"),
};

const CHANGES: Record<OfferChange, [label: string, className: string, title: string]> = {
  new: [t("New offer"), "offer-new", t("Its previous check showed no offer.")],
  better: [t("Better terms"), "offer-better", t("A higher limit or amount, a lower APR or a lower annual fee than its previous check stated.")],
  changed: [t("Terms changed"), "offer-changed", t("Its terms differ from what its previous check stated.")],
  gone: [t("No longer offered"), "offer-gone", t("Its previous check showed an offer.")],
};

const TERM_LABELS: Record<OfferTerm, string> = {
  product: t("Product"),
  amount: t("Limit or amount"),
  apr: t("APR"),
  fee: t("Annual fee"),
  expires: t("Offer ends"),
};

const EMPTY: Record<OfferFilter, string> = {
  all: t("No prequalification sites yet."),
  offers: t("No site shows an offer yet. A YOLO run of Prequalification checks each site and reads its answer."),
  none: t("No site answered with no offer."),
  needs: t("No sites here need you."),
  "not-checked": t("Every site here has been checked."),
  changed: t("Nothing changed since the previous checks."),
};

/** A day as the board says it: "Nov 12, 2026". */
function dayOf(iso: string): string {
  return formatDate(new Date(iso), { year: "numeric", month: "short", day: "numeric" });
}

/** Dollars as the page stated them: whole where it stated no cents. */
function money(dollars: number): string {
  return formatMoney(Math.round(dollars * 100), Number.isInteger(dollars));
}

function percent(rate: number): string {
  return formatNumber(rate / 100, { style: "percent", maximumFractionDigits: 3 });
}

/** A figure as stated: the number, its range, or its bound. */
function figureText(figure: Figure, say: (n: number) => string): string {
  if (figure.high !== undefined) return t("{low} to {high}", { low: say(figure.low), high: say(figure.high) });
  if (figure.bound === "up-to") return t("Up to {amount}", { amount: say(figure.low) });
  if (figure.bound === "from") return t("From {amount}", { amount: say(figure.low) });
  return say(figure.low);
}

function expiryText(expiry: Expiry): string {
  // A stated day is that day wherever the computer is: read at noon, so no time zone moves it.
  return "date" in expiry ? dayOf(`${expiry.date}T12:00:00`) : tn(expiry.days, "{n} day after the check", "{n} days after the check");
}

/** A term's stated value in words, or "" where its sentence stated none. */
function valueText(term: OfferTerm, stated: Stated<unknown>): string {
  if (stated.value === undefined) return "";
  if (term === "product") return stated.value as string;
  if (term === "expires") return expiryText(stated.value as Expiry);
  return figureText(stated.value as Figure, term === "apr" ? percent : money);
}

/** Whether a fee's statement says there is none: said as "No annual fee", with no label before it. */
function noFee(term: OfferTerm, stated: Stated<unknown>): boolean {
  const figure = term === "fee" ? (stated.value as Figure | undefined) : undefined;
  return !!figure && figure.low === 0 && figure.high === undefined && !figure.bound;
}

/**
 * The Offers board, in the stage in the overview's place: every prequalification once for the
 * profile in use, grouped by what its last check showed (offers first), with the terms its result
 * page stated, when it was checked, what changed since the check before, and one action, which
 * opens the site's own page in the user's browser. The board applies for nothing. Its way in is
 * a button under the Prequalification tab. What it shows is read from the site list's records
 * (the sealed ledger), on this computer.
 */
export function initOffers(api: Pick<Api, "openOfferSite">, h: H, root: HTMLElement, bar: HTMLElement, options: {
  sites(): readonly SiteInfo[];
  record(id: string): SiteRecord | undefined;
  hasProfile(): boolean;
  /** The section the site list shows: the way in is under Prequalification alone. */
  section(): SiteSection;
  /** A site's pill as its row in the site list has it, for one with no check to show: Needs you, Not run, Failed. */
  state(site: SiteInfo): { className: string; label: string };
  /** Why the board can't open now (a run holds the site panel), or "". */
  why(): string;
  /** Hides the site's page the panel still shows, if any, so the stage is free. */
  freeStage(): void;
  /** The board opened or closed: the stage shows it or the overview. */
  changed(): void;
}): OffersBoard {
  let open = false;
  let filter: OfferFilter = "all";
  let sort: OfferSort = "name";
  /** The rows whose details are open, by site, so a status update never shuts them. */
  const opened = new Set<string>();
  let signature = "";

  const openButton = h("button", { className: "secondary offers-open", type: "button" });
  openButton.dataset.focus = "offers:open";
  openButton.setAttribute("aria-controls", root.id);
  bar.replaceChildren(openButton);

  const title = h("h1", { textContent: t("Offers"), tabIndex: -1 });
  title.id = "offers-title";
  const summary = h("p", { className: "offers-summary" });
  summary.setAttribute("role", "status");
  const back = h("button", { className: "secondary", type: "button", textContent: t("Back to overview") });
  const search = h("input", { className: "filter", type: "search", placeholder: t("Filter sites"), ariaLabel: t("Filter sites"), autocomplete: "off" });
  const sorter = h("select", { className: "facet", ariaLabel: t("Sort") }, ...OFFER_SORTS.map((value) => h("option", { value, textContent: SORTS[value] })));
  const chips = h("div", { className: "chips offers-chips", role: "group", ariaLabel: t("Show sites") });
  const chipButtons = new Map(FILTERS.map(([value, label]) => {
    const button = h("button", { className: "chip", type: "button" }, h("span", { className: "chip-count" }), h("span", { className: "chip-label", textContent: label }));
    button.title = label;
    button.addEventListener("click", () => {
      filter = value;
      render();
    });
    chips.append(button);
    return [value, button] as const;
  }));
  const groups = h("div", { className: "offers-groups" });
  const empty = h("p", { className: "offers-empty" });
  root.replaceChildren(
    h("header", { className: "offers-head" },
      h("div", {}, title, h("p", { textContent: t("Each prequalification's last answer, in the site's own words.") }), h("p", { textContent: t("Nothing is applied for from here. Applying is your own step on the site.") })),
      back),
    h("div", { className: "offers-body" },
      summary,
      h("div", { className: "offers-tools" }, h("div", { className: "filter-box" }, search), sorter),
      chips,
      groups,
      empty),
  );
  root.setAttribute("aria-labelledby", title.id);

  /** Opens or closes the board; `own`, by its own button or key, which moves the keyboard with it. */
  function setOpen(next: boolean, own = true): void {
    if (next === open) return;
    open = next;
    if (open) options.freeStage();
    options.changed();
    if (!own) return;
    if (open) title.focus();
    else openButton.focus();
  }

  openButton.addEventListener("click", () => setOpen(!open));
  back.addEventListener("click", () => setOpen(false));
  search.addEventListener("input", () => render());
  sorter.addEventListener("change", () => {
    sort = sorter.value as OfferSort;
    render();
  });
  root.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (search.value && document.activeElement === search) {
      search.value = "";
      render();
    } else setOpen(false);
  });

  const pill = (className: string, label: string, title = "") => h("span", { className: `pill ${className}`, textContent: label, title });

  /**
   * The terms in a row, one box a term: its label, then each value the page stated (a page of
   * several offers states several), or the site's sentence where it stated none. A value's
   * sentence is its title; What the site said lists them all.
   */
  function termsLine(terms: OfferTerms): HTMLElement {
    const line = h("div", { className: "offer-terms" });
    for (const term of OFFER_TERMS) {
      const all = terms[term] ?? [];
      if (!all.length) continue;
      const box = h("span", { className: "offer-term" });
      // One fee, and none: "No annual fee" says it all.
      if (!(all.length === 1 && noFee(term, all[0]!))) box.append(h("span", { className: "offer-term-label", textContent: TERM_LABELS[term] }), " ");
      all.forEach((stated, i) => {
        if (i) box.append(" · ");
        const value = noFee(term, stated) ? t("No annual fee") : valueText(term, stated);
        box.append(value ? h("strong", { textContent: value, title: stated.said }) : h("q", { lang: "en", textContent: stated.said }));
      });
      line.append(box);
    }
    return line;
  }

  /** What the site said, term by term: each value beside the sentence that states it. */
  function saidList(terms: OfferTerms): HTMLElement {
    const list = h("dl", { className: "offer-said-list" });
    for (const term of OFFER_TERMS) {
      for (const stated of terms[term] ?? []) {
        const value = noFee(term, stated) ? t("No annual fee") : valueText(term, stated);
        list.append(h("dt", { textContent: value ? t("{label}: {value}", { label: TERM_LABELS[term], value }) : TERM_LABELS[term] }), h("dd", {}, h("q", { lang: "en", textContent: stated.said })));
      }
    }
    return list;
  }

  /** The check before the last, for its details: when, how it came out, and the terms it stated. */
  function previousLine(check: OfferCheck): HTMLElement | null {
    const before = check.previous;
    if (!before) return null;
    const box = h("div", { className: "offer-previous" }, h("p", { textContent: t("Previous check, {date}: {result}", { date: dayOf(before.at), result: tr(PREQUAL_RESULTS[before.result]) }) }));
    if (before.terms && offered(before.result)) box.append(termsLine(before.terms));
    return box;
  }

  function rowOf(row: OfferRow, site: SiteInfo): HTMLElement {
    const { check } = row;
    const pills: HTMLElement[] = [];
    if (check) {
      pills.push(pill(offered(check.result) ? "submitted" : check.result === "declined" ? "failed" : "skipped", tr(PREQUAL_RESULTS[check.result])));
      if (row.change) pills.push(pill(CHANGES[row.change][1], CHANGES[row.change][0], CHANGES[row.change][2]));
      if (row.expired) pills.push(pill("parked", t("Expired"), t("The day the site gave for this offer has passed.")));
    } else {
      const { className, label } = options.state(site);
      pills.push(pill(className, label));
    }
    const at = checkedAt(row);
    const when = h("span", { className: "offer-when", textContent: !at ? "" : check ? t("Checked {date}", { date: dayOf(at) }) : t("Last run {date}", { date: dayOf(at) }) });
    const action = h("button", { className: "link offer-open", type: "button", textContent: t("Open site") });
    action.title = t("Opens {site} in your browser. Nothing is filled in or applied for.", { site: row.name });
    action.dataset.focus = `offers:site:${row.id}`;
    action.addEventListener("click", () => api.openOfferSite(row.id));
    const item = h("li", { className: `offer-row offer-${row.group}` },
      h("div", { className: "offer-main" },
        h("div", { className: "offer-site" }, h("strong", { className: "offer-name", textContent: row.name, title: row.name }), h("span", { className: "offer-domain", textContent: row.domain })),
        h("div", { className: "offer-pills" }, ...pills),
        when,
        action));
    if (!check) {
      // No check to show: what its last run left, as the site list says it.
      const reason = row.record && !row.record.markedDone ? localize(row.record.skipped ?? row.record.reason) : "";
      if (reason) item.append(h("p", { className: "offer-reason", textContent: reason, title: reason }));
      return item;
    }
    const terms = offered(check.result) ? check.terms : undefined;
    if (terms) item.append(termsLine(terms));
    if (check.said) item.append(h("p", { className: "offer-said" }, h("q", { lang: "en", textContent: check.said })));
    const previous = previousLine(check);
    if (terms || previous) {
      const more = h("details", { className: "offer-more", open: opened.has(row.id) }, h("summary", { textContent: t("What the site said") }));
      more.addEventListener("toggle", () => (more.open ? opened.add(row.id) : opened.delete(row.id)));
      if (terms) more.append(saidList(terms));
      if (previous) more.append(previous);
      item.append(more);
    }
    return item;
  }

  function render(): void {
    const sites = options.sites().filter((s) => s.kind === "prequal");
    const all = offerRows(sites, options.record, Date.now());
    const count = (value: OfferFilter) => filterRows(all, value, "").length;
    const why = options.why();
    // Closing never waits; opening does while a run holds the site panel.
    openButton.disabled = !open && !!why;
    openButton.title = !open && why ? why : t("Every prequalification's answer in one place: where you are pre-approved, and on what terms.");
    openButton.setAttribute("aria-pressed", String(open));
    openButton.replaceChildren(t("Offers"), h("span", { className: "tab-count", textContent: formatNumber(count("offers"), { useGrouping: false }) }));
    bar.hidden = options.section() !== "prequal" || !sites.length;
    if (!open || root.hidden) return;

    const text = search.value.trim().toLowerCase();
    const shown = sortRows(filterRows(all, filter, text), sort, new Intl.Collator(locale(), { sensitivity: "base", numeric: true }).compare);
    // Made again only when something it shows changed, so a run's status updates leave it be.
    const next = JSON.stringify([shown, filter, sort, text, options.hasProfile(), sites.length, all.map((row) => row.group), shown.filter((row) => !row.check).map((row) => options.state(sites.find((s) => s.id === row.id)!)), new Date().toDateString()]);
    if (next === signature) return;
    signature = next;

    for (const [value, button] of chipButtons) {
      button.setAttribute("aria-pressed", String(value === filter));
      button.querySelector(".chip-count")!.textContent = formatNumber(count(value), { useGrouping: false });
    }
    const changed = count("changed");
    summary.textContent = !options.hasProfile() ? t("Add your profile to run sites.")
      : [tn(count("offers"), "{n} site shows an offer", "{n} sites show an offer"), ...(changed ? [tn(changed, "{n} changed since its previous check", "{n} changed since their previous check")] : [])].join(" · ");
    const byId = new Map(sites.map((s) => [s.id, s]));
    groups.replaceChildren(...OFFER_GROUPS.flatMap((group) => {
      const rows = shown.filter((row) => row.group === group);
      if (!rows.length) return [];
      const heading = h("h2", {}, GROUP_TITLES[group], h("span", { className: "tab-count", textContent: formatNumber(rows.length) }));
      heading.id = `offers-group-${group}`;
      const list = h("ul", { className: "offer-list" }, ...rows.map((row) => rowOf(row, byId.get(row.id)!)));
      list.setAttribute("aria-labelledby", heading.id);
      return [h("section", { className: `offers-group offers-group-${group}` }, heading, list)];
    }));
    empty.hidden = !!shown.length;
    empty.textContent = shown.length ? "" : text ? t("No sites match “{search}”.", { search: search.value.trim() }) : EMPTY[sites.length ? filter : "all"];
  }

  return {
    isOpen: () => open,
    close: () => setOpen(false, false),
    render,
  };
}
