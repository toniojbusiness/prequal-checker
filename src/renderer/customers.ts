import type { AdminFetched, Api, CustomerPlan, CustomerRow, LimitSettings, PlanView } from "../shared/types";
import type { AdminPanel } from "./admin";
import { PLAN_NAMES, STATE_NAMES } from "./adminOverview";
import { limitsEditor, limitsRow } from "./limits";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** The most rows drawn at once: a search narrows the rest. */
export const SHOWN = 200;

/** The accounts `query` and `plan` pick: those whose email has every word of the query, on the plan ("all" for any). */
export function matching(rows: readonly CustomerRow[], query: string, plan: CustomerPlan | "all"): CustomerRow[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((row) => (plan === "all" || row.plan === plan) && words.every((word) => row.email.toLowerCase().includes(word)));
}

/** When an account's computer was last seen, in words: "today", "yesterday", "Oct 3". */
export function seenOf(iso: string | null, now = new Date()): string {
  if (!iso) return "";
  const at = new Date(iso);
  const days = Math.round((new Date(now.toDateString()).getTime() - new Date(at.toDateString()).getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return at.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
}

/**
 * Every account, the Admin view's Customers panel (docs/api-contract.md, GET /admin/customers): its
 * email, when it signed up, its plan and state, its computers, and its profiles and computers
 * against its limits, newest first, with a search by email and a plan to show. Limits changes how
 * many people's profiles and computers it may have (docs/profile-limits.md), asked under its row;
 * its other actions are the owner's other panels' (Testers, Business), started with the account's
 * email. Asked each time the panel opens, and only while the backend says the account is the owner's.
 */
export function initCustomers(api: Api, h: H, panel: HTMLElement, go: (panel: "testers" | "business", email: string) => void, cleanError: (err: unknown) => string): { show(plan: PlanView | null): void; panel: AdminPanel } {
  const summary = panel.querySelector<HTMLElement>("#customers-summary")!;
  const body = panel.querySelector<HTMLElement>("#customers-body")!;
  const search = h("input", { className: "filter", type: "search", name: "customers-search", placeholder: "Search by email", ariaLabel: "Search customers by email", autocomplete: "off", spellcheck: false });
  const planFilter = h("select", { className: "facet", ariaLabel: "Plan" });
  const tools = h("div", { className: "customers-tools" }, h("div", { className: "filter-box" }, search), planFilter);
  const rest = h("div", { className: "testers-rest" });
  body.replaceChildren(tools, rest);
  let owner = false;
  let view: AdminFetched<CustomerRow[]> | null = null;
  let rows: CustomerRow[] | null = null;
  let plan: CustomerPlan | "all" = "all";
  let ask = 0;
  let loading = false;
  /** The account whose limits are being changed under its row, and what is chosen. */
  let editing: { userId: string; draft: LimitSettings } | null = null;

  const plans: CustomerPlan[] = ["trial", "pro", "run", "business", "tester", "none", "owner"];
  function renderPlans(): void {
    const counts = new Map(plans.map((p) => [p, rows?.filter((row) => row.plan === p).length ?? 0]));
    planFilter.replaceChildren(
      h("option", { value: "all", textContent: `All plans${rows ? ` (${rows.length})` : ""}` }),
      ...plans.filter((p) => counts.get(p) || p === plan).map((p) => h("option", { value: p, textContent: `${PLAN_NAMES[p]} (${counts.get(p)})` })),
    );
    planFilter.value = plan;
  }

  /**
   * A row's Limits opened: its editor shown at once, focused, and the accounts listed again so what
   * it says of the account's people and computers is now's; the editor stays focused across that.
   */
  function limitsOpened(): void {
    const focus = () => rest.querySelector<HTMLSelectElement>(".row-ask select")?.focus();
    load(focus);
    focus();
  }

  function load(then: () => void = () => undefined): void {
    const mine = ++ask;
    loading = true;
    render();
    void api.getCustomers().then((next) => {
      if (mine !== ask || !owner) return;
      loading = false;
      view = next;
      if (next.data) rows = next.data;
      render();
      then();
    });
  }

  function row(customer: CustomerRow): HTMLElement {
    const name = customer.email || "No longer in sign-in";
    const [label, tone] = STATE_NAMES[customer.state];
    const created = customer.createdAt ? new Date(customer.createdAt) : null;
    const signedUp = created ? `Joined ${created.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(created.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) })}` : "";
    const computers = customer.computers === 1 ? "1 computer" : `${customer.computers} computers`;
    const seen = customer.lastSeenAt ? `seen ${seenOf(customer.lastSeenAt)}` : "";
    // Its limits, any account's but the owner's (and one that started nothing): changed under its row.
    const limits = customer.limits && customer.plan !== "owner" && customer.state !== "NEW" ? customer.limits : null;
    const detail = [signedUp, customer.state === "NEW" ? (customer.signedIn ? "terms not accepted" : "not signed in yet") : limits ? "" : computers, seen].filter(Boolean).join(" · ");
    const actions: HTMLElement[] = [];
    const limiting =
      limits && editing?.userId !== customer.userId
        ? () => {
            editing = { userId: customer.userId, draft: { ...limits.set } };
            limitsOpened();
          }
        : null;
    // A tester's or Business invite is the owner's other panels', started with this email.
    const link = (text: string, to: "testers" | "business") => {
      const b = h("button", { className: "link", type: "button", textContent: text });
      b.addEventListener("click", () => go(to, customer.email));
      return b;
    };
    if (customer.email && customer.plan !== "owner" && customer.plan !== "tester" && customer.plan !== "business") actions.push(link("Make tester", "testers"), link("Invite to Business", "business"));
    return h(
      "li",
      { className: `tester customer-row${customer.state === "EXPIRED" || customer.state === "DISABLED" || customer.state === "NEW" ? " over" : ""}` },
      h("span", { className: "tester-text" }, h("span", { className: "tester-email", textContent: name, title: name }), h("span", { className: "tester-detail", textContent: detail, title: detail })),
      h("span", { className: "customer-plan", textContent: PLAN_NAMES[customer.plan] }),
      h("span", { className: `pill ${tone}`, textContent: label }),
      h("span", { className: "tester-action" }, ...actions),
      ...(limits ? [limitsRow(h, limits, limiting)] : []),
    );
  }

  function list(): HTMLElement[] {
    if (!rows) {
      if (!view || view.state === "unknown" || loading) return [h("p", { className: "admin-empty", role: "status", textContent: "Loading customers…" })];
      const retry = h("button", { className: "secondary", type: "button", textContent: "Try again" });
      retry.addEventListener("click", () => load());
      return [h("div", { className: "admin-callout" }, h("p", { textContent: view.problem ?? "OneProfile's server couldn't be reached." }), retry)];
    }
    if (!rows.length) return [h("p", { className: "admin-empty", textContent: "No accounts yet." })];
    const found = matching(rows, search.value, plan);
    if (!found.length) {
      const clear = h("button", { className: "link", type: "button", textContent: "Show everyone" });
      clear.addEventListener("click", () => {
        search.value = "";
        plan = "all";
        render();
        search.focus();
      });
      return [h("div", { className: "admin-empty" }, h("p", { textContent: search.value.trim() ? `No customers match “${search.value.trim()}”.` : "No customers on this plan." }), clear)];
    }
    const more = found.length > SHOWN ? [h("p", { className: "field-hint customers-more", textContent: `Showing the newest ${SHOWN} of ${found.length.toLocaleString("en-US")}. Search by email to find others.` })] : [];
    const rowsShown = found.slice(0, SHOWN).flatMap((customer) => {
      const item = row(customer);
      if (editing?.userId !== customer.userId || !customer.limits) return [item];
      return [
        item,
        limitsEditor(h, {
          name: customer.email || "this account",
          limits: customer.limits,
          draft: editing.draft,
          save: async (next) => {
            await api.setLimits(customer.userId, next);
            load();
          },
          close: () => {
            editing = null;
            render();
          },
          cleanError,
        }),
      ];
    });
    return [h("ul", { className: "testers" }, ...rowsShown), ...more];
  }

  function render(): void {
    if (!owner) {
      rest.replaceChildren();
      summary.textContent = "";
      return;
    }
    tools.hidden = !rows?.length;
    renderPlans();
    const found = rows ? matching(rows, search.value, plan).length : 0;
    summary.textContent = !rows ? "" : found === rows.length ? `${rows.length.toLocaleString("en-US")} ${rows.length === 1 ? "account" : "accounts"}` : `${found.toLocaleString("en-US")} of ${rows.length.toLocaleString("en-US")}`;
    const offline = view?.state === "offline" && rows && view.problem && !loading ? [h("p", { className: "account-line offline", role: "status", textContent: view.problem })] : [];
    rest.replaceChildren(...offline, h("div", { className: "testers-list" }, ...list()));
  }

  search.addEventListener("input", render);
  planFilter.addEventListener("change", () => {
    plan = planFilter.value as CustomerPlan | "all";
    render();
  });
  api.onDevices((devices) => {
    if (owner && devices.state === "active" && view?.state === "offline" && !loading) load();
  });

  return {
    show(next) {
      const now = next?.role === "owner" && next.allowed;
      if (now === owner) return;
      owner = now;
      view = null;
      rows = null;
      plan = "all";
      search.value = "";
      ask++;
      loading = false;
      editing = null;
      // Asked when the panel opens: the backend reads the whole table for it.
      render();
    },
    panel: {
      id: "customers",
      title: "Customers",
      el: panel,
      badge: () => (rows ? rows.length.toLocaleString("en-US") : ""),
      opened() {
        editing = null;
        if (owner) load();
        search.focus();
      },
    },
  };
}
