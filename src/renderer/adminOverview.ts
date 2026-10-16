import type { AdminFetched, Api, CustomerPlan, CustomerState, OverviewFigures, PlanView } from "../shared/types";
import type { AdminPanel } from "./admin";
import { columns, tile } from "./adminChart";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** `cents` in whole dollars where they are whole, as the figures write money: "$1,250", "$59.95". */
export function moneyOf(cents: number): string {
  const whole = cents % 100 === 0;
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 })}`;
}

/** A plan's name, as the Admin panels say it. */
export const PLAN_NAMES: Record<CustomerPlan, string> = { trial: "Free trial", pro: "Pro", run: "Run", business: "Business", tester: "Tester", owner: "Owner", none: "No plan" };

/** A state's name, as the Admin panels say it, and its pill's tone. */
export const STATE_NAMES: Record<CustomerState, [string, string]> = {
  NEW: ["Not started", ""],
  TRIAL: ["Trial", "running"],
  ACTIVE: ["Active", "submitted"],
  PAST_DUE: ["Past due", "needs-user"],
  CANCELLED: ["Cancelled", ""],
  INVITED: ["Invited", "running"],
  EXPIRED: ["Ended", ""],
  DISABLED: ["Disabled", "failed"],
  TESTER: ["Tester", "running"],
  OWNER: ["Owner", "submitted"],
};


/**
 * The owner's figures, the Admin view's Overview panel (docs/api-contract.md, GET /admin/overview):
 * what the subscriptions bill a month, Run's charges this month, the accounts and the new ones a
 * day, and how many are on each plan and in each state. Asked only while the backend says the
 * account is the owner's, each time the panel opens.
 */
export function initOverview(api: Api, h: H, panel: HTMLElement): { show(plan: PlanView | null): void; panel: AdminPanel } {
  const summary = panel.querySelector<HTMLElement>("#overview-summary")!;
  const body = panel.querySelector<HTMLElement>("#overview-body")!;
  let owner = false;
  let view: AdminFetched<OverviewFigures> | null = null;
  /** The last figures had, kept while the server can't be reached. */
  let figures: OverviewFigures | null = null;
  let at: Date | null = null;
  let ask = 0;
  let loading = false;

  function load(): void {
    const mine = ++ask;
    loading = true;
    render();
    void api.getAdminOverview().then((next) => {
      if (mine !== ask || !owner) return;
      loading = false;
      view = next;
      if (next.data) {
        figures = next.data;
        at = new Date();
      }
      render();
    });
  }

  /** How many accounts there are of each kind, a row each with its share as a bar, those with none left out. */
  function breakdown(title: string, rows: { label: string; count: number }[], total: number): HTMLElement {
    const shown = rows.filter((row) => row.count > 0);
    const most = Math.max(1, ...shown.map((row) => row.count));
    return h(
      "section",
      { className: "figure" },
      h("h3", { className: "admin-group" }, h("span", { textContent: title })),
      shown.length
        ? h(
            "ul",
            { className: "breakdown" },
            ...shown.map((row) => {
              const fill = h("span", { className: "breakdown-fill" });
              fill.style.width = `${(row.count / most) * 100}%`;
              return h(
                "li",
                { className: "breakdown-row", ariaLabel: `${row.label}: ${row.count} of ${total}` },
                h("span", { className: "breakdown-label", textContent: row.label }),
                h("span", { className: "breakdown-track", ariaHidden: "true" }, fill),
                h("span", { className: "breakdown-count", textContent: String(row.count) }),
              );
            }),
          )
        : h("p", { className: "admin-empty", textContent: "No accounts yet." }),
    );
  }

  function content(data: OverviewFigures): HTMLElement[] {
    const added = data.newAccounts.reduce((sum, day) => sum + day.count, 0);
    const recurring = [data.pro.subscriptions ? `Pro ${moneyOf(data.pro.monthlyCents)} (${data.pro.subscriptions})` : "", data.business.subscriptions ? `Business ${moneyOf(data.business.monthlyCents)} (${data.business.subscriptions})` : ""].filter(Boolean).join(" · ") || "No paid subscriptions yet";
    const month = data.run.month ? new Date(`${data.run.month}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }) : "this month";
    const plans: CustomerPlan[] = ["trial", "pro", "run", "business", "tester", "none", "owner"];
    const states: CustomerState[] = ["NEW", "TRIAL", "ACTIVE", "PAST_DUE", "CANCELLED", "INVITED", "TESTER", "EXPIRED", "DISABLED", "OWNER"];
    return [
      h(
        "div",
        { className: "stat-tiles" },
        tile(h, "Monthly recurring", moneyOf(data.monthlyCents), recurring),
        tile(h, `Run charges, ${month}`, moneyOf(data.run.chargedCents), data.run.charges === 1 ? "1 run charged" : `${data.run.charges} runs charged`),
        tile(h, "Accounts", data.total.toLocaleString("en-US"), added ? `${added} new in 30 days` : "None new in 30 days"),
      ),
      columns(h, "New accounts a day", data.newAccounts, ["new account", "new accounts"]),
      h(
        "div",
        { className: "figure-split" },
        breakdown(
          "By plan",
          plans.map((plan) => ({ label: PLAN_NAMES[plan], count: data.byPlan[plan] })),
          data.total,
        ),
        breakdown(
          "By state",
          states.map((state) => ({ label: STATE_NAMES[state][0], count: data.byState[state] })),
          data.total,
        ),
      ),
      h("p", {
        className: "field-hint figures-note",
        textContent: `${data.amountsFrom === "stripe" ? "Each subscription at the price Stripe bills it." : "Stripe couldn't be reached: subscriptions at today's Pro price and each Business account's agreed price."} Run charges are those that stand, refunds left out. Days are in UTC.`,
      }),
    ];
  }

  function render(): void {
    if (!owner) {
      body.replaceChildren();
      summary.textContent = "";
      return;
    }
    summary.textContent = loading && figures ? "Updating…" : at ? `Updated ${at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : "";
    if (!figures) {
      if (!view || view.state === "unknown" || loading) {
        body.replaceChildren(h("p", { className: "admin-empty", role: "status", textContent: "Loading the figures…" }));
        return;
      }
      const retry = h("button", { className: "secondary", type: "button", textContent: "Try again" });
      retry.addEventListener("click", load);
      body.replaceChildren(h("div", { className: "admin-callout" }, h("p", { textContent: view.problem ?? "OneProfile's server couldn't be reached." }), retry));
      return;
    }
    const offline = view?.state === "offline" && view.problem && !loading ? [h("p", { className: "account-line offline", role: "status", textContent: view.problem })] : [];
    body.replaceChildren(...offline, ...content(figures));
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
      figures = null;
      at = null;
      ask++;
      loading = false;
      // Asked when the panel opens, not before: the backend reads the whole table for it.
      render();
    },
    panel: {
      id: "overview",
      title: "Overview",
      el: panel,
      badge: () => "",
      opened() {
        if (owner) load();
      },
    },
  };
}
