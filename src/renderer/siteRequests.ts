import { type AdminFetched, type Api, type PlanView, SITE_REQUEST_STATUSES, type SiteRequestRow, type SiteRequestStatus } from "../shared/types";
import type { AdminPanel } from "./admin";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** A status's name. */
export const STATUS_NAMES: Record<SiteRequestStatus, string> = { new: "New", planned: "Planned", added: "Added", declined: "Declined" };

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/**
 * The sites customers asked for, the Admin view's Site requests panel (docs/api-contract.md, the
 * /admin/site-requests routes): a row a domain, those most asked for first, with how many accounts
 * asked and when, its status (new, planned, added, declined) the owner sets, and its requests
 * under it on Show. Chips show one status's. Asked each time the panel opens, and only while the
 * backend says the account is the owner's.
 */
export function initSiteRequests(api: Api, h: H, panel: HTMLElement, cleanError: (err: unknown) => string, changed: () => void = () => undefined): { show(plan: PlanView | null): void; panel: AdminPanel } {
  const summary = panel.querySelector<HTMLElement>("#requests-summary")!;
  const body = panel.querySelector<HTMLElement>("#requests-body")!;
  const chips = h("div", { className: "chips", role: "group", ariaLabel: "Show site requests" });
  const rest = h("div", { className: "testers-rest" });
  body.replaceChildren(chips, rest);
  let owner = false;
  let view: AdminFetched<SiteRequestRow[]> | null = null;
  let rows: SiteRequestRow[] | null = null;
  let showing: SiteRequestStatus | "all" = "all";
  /** The domains whose requests are open under them. */
  const open = new Set<string>();
  /** A status being set, and why one couldn't be. */
  let setting: string | null = null;
  let problem: { domain: string; text: string } | null = null;
  let ask = 0;
  let loading = false;

  function load(): void {
    const mine = ++ask;
    loading = true;
    render();
    void api.getSiteRequests().then((next) => {
      if (mine !== ask || !owner) return;
      loading = false;
      view = next;
      if (next.data) rows = next.data;
      render();
    });
  }

  function set(row: SiteRequestRow, status: SiteRequestStatus): void {
    setting = row.domain;
    problem = null;
    render();
    api.setSiteRequestStatus(row.domain, status).then(
      (next) => {
        setting = null;
        ask++;
        loading = false;
        view = next;
        if (next.data) rows = next.data;
        else if (rows) rows = rows.map((r) => (r.domain === row.domain ? { ...r, status } : r));
        render();
        rest.querySelector<HTMLSelectElement>(`select[data-domain="${CSS.escape(row.domain)}"]`)?.focus();
      },
      (err) => {
        setting = null;
        problem = { domain: row.domain, text: cleanError(err) };
        render();
      },
    );
  }

  function renderChips(): void {
    const all = rows ?? [];
    const count = (status: SiteRequestStatus | "all") => (status === "all" ? all.length : all.filter((row) => row.status === status).length);
    chips.replaceChildren(
      ...(["all", ...SITE_REQUEST_STATUSES] as const).map((status) => {
        const chip = h("button", { className: "chip", type: "button" }, h("span", { className: "chip-count", textContent: String(count(status)) }), h("span", { className: "chip-label", textContent: status === "all" ? "All" : STATUS_NAMES[status] }));
        chip.setAttribute("aria-pressed", String(showing === status));
        chip.addEventListener("click", () => {
          showing = status;
          render();
        });
        return chip;
      }),
    );
    chips.hidden = !all.length;
  }

  function item(row: SiteRequestRow): HTMLElement[] {
    const asked = row.count === 1 ? "1 account" : `${row.count} accounts`;
    const when = row.firstAt.slice(0, 10) === row.lastAt.slice(0, 10) ? shortDate(row.lastAt) : `${shortDate(row.firstAt)} to ${shortDate(row.lastAt)}`;
    const select = h("select", { className: "facet status-select", ariaLabel: `Status of ${row.domain}`, disabled: setting === row.domain }, ...SITE_REQUEST_STATUSES.map((status) => h("option", { value: status, textContent: STATUS_NAMES[status] })));
    select.value = row.status;
    select.dataset.domain = row.domain;
    select.addEventListener("change", () => set(row, select.value as SiteRequestStatus));
    const expanded = open.has(row.domain);
    const toggle = h("button", { className: "link", type: "button", textContent: expanded ? "Hide" : "Show" });
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.addEventListener("click", () => {
      if (expanded) open.delete(row.domain);
      else open.add(row.domain);
      render();
    });
    const line = h(
      "li",
      { className: `tester request-row${row.status === "declined" || row.status === "added" ? " over" : ""}` },
      h("span", { className: "tester-text" }, h("span", { className: "tester-email", textContent: row.name, title: row.name }), h("span", { className: "tester-detail", textContent: `${row.domain} · ${asked} · ${when}` })),
      select,
      h("span", { className: "tester-action" }, toggle),
    );
    const out: HTMLElement[] = [line];
    if (problem?.domain === row.domain) out.push(h("li", { className: "row-confirm" }, h("div", { className: "form-error", role: "alert", textContent: problem.text })));
    if (expanded) {
      out.push(
        h(
          "li",
          { className: "request-list" },
          h(
            "ul",
            { className: "requests", ariaLabel: `Requests for ${row.domain}` },
            ...row.requests.map((request) =>
              h(
                "li",
                { className: "request" },
                h("span", { className: "request-head" }, h("span", { className: "request-who", textContent: request.email || "An account no longer in sign-in" }), h("span", { className: "request-when", textContent: shortDate(request.at) })),
                h("span", { className: "request-url", textContent: request.url || "(no address)" }),
                ...(request.note ? [h("span", { className: "request-note", textContent: request.note })] : []),
              ),
            ),
          ),
        ),
      );
    }
    return out;
  }

  function list(): HTMLElement[] {
    if (!rows) {
      if (!view || view.state === "unknown" || loading) return [h("p", { className: "admin-empty", role: "status", textContent: "Loading site requests…" })];
      const retry = h("button", { className: "secondary", type: "button", textContent: "Try again" });
      retry.addEventListener("click", load);
      return [h("div", { className: "admin-callout" }, h("p", { textContent: view.problem ?? "OneProfile's server couldn't be reached." }), retry)];
    }
    if (!rows.length) return [h("p", { className: "admin-empty", textContent: "No requests yet. Customers suggest sites from the Sites card, and they show here." })];
    const shown = showing === "all" ? rows : rows.filter((row) => row.status === showing);
    if (!shown.length) return [h("p", { className: "admin-empty", textContent: `No ${STATUS_NAMES[showing as SiteRequestStatus].toLowerCase()} requests.` })];
    return [h("ul", { className: "testers" }, ...shown.flatMap(item))];
  }

  function render(): void {
    if (!owner) {
      chips.replaceChildren();
      rest.replaceChildren();
      summary.textContent = "";
      changed();
      return;
    }
    renderChips();
    const fresh = rows?.filter((row) => row.status === "new").length ?? 0;
    summary.textContent = !rows ? "" : !rows.length ? "None yet" : [`${rows.length} ${rows.length === 1 ? "site" : "sites"}`, ...(fresh ? [`${fresh} new`] : [])].join(" · ");
    const offline = view?.state === "offline" && rows && view.problem && !loading ? [h("p", { className: "account-line offline", role: "status", textContent: view.problem })] : [];
    rest.replaceChildren(...offline, h("div", { className: "testers-list" }, ...list()));
    changed();
  }

  api.onDevices((devices) => {
    if (owner && devices.state === "active" && view?.state === "offline" && !loading) load();
  });

  return {
    show(plan) {
      const now = plan?.role === "owner" && plan.allowed;
      if (now === owner) return;
      owner = now;
      view = null;
      rows = null;
      showing = "all";
      open.clear();
      problem = null;
      ask++;
      loading = false;
      // Asked once now, for the nav's count of new ones, and again each time the panel opens.
      if (owner) load();
      else render();
    },
    panel: {
      id: "requests",
      title: "Site requests",
      el: panel,
      badge: () => {
        const fresh = rows?.filter((row) => row.status === "new").length ?? 0;
        return fresh ? String(fresh) : "";
      },
      opened() {
        problem = null;
        if (owner) load();
      },
    },
  };
}
