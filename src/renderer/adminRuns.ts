import type { AdminFetched, Api, PlanView, RunsFigures } from "../shared/types";
import type { AdminPanel } from "./admin";
import { columns, tile } from "./adminChart";
import { moneyOf } from "./adminOverview";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

const plural = (count: number, one: string, many: string) => `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

/**
 * The runs the backend records, the Admin view's Runs panel (docs/api-contract.md, GET /admin/runs):
 * OneProfile Run's runs started and charged, and the trial's sign-ups, a day at a time for 30 days.
 * No other plan's runs are recorded here, which the panel says; how each site went is the Site
 * problems panel's (siteProblems.ts). Asked only while the backend says the account is the owner's, each time it opens.
 */
export function initRuns(api: Api, h: H, panel: HTMLElement): { show(plan: PlanView | null): void; panel: AdminPanel } {
  const summary = panel.querySelector<HTMLElement>("#runs-summary")!;
  const body = panel.querySelector<HTMLElement>("#runs-body")!;
  let owner = false;
  let view: AdminFetched<RunsFigures> | null = null;
  /** The last figures had, kept while the server can't be reached. */
  let figures: RunsFigures | null = null;
  let at: Date | null = null;
  let ask = 0;
  let loading = false;

  function load(): void {
    const mine = ++ask;
    loading = true;
    render();
    void api.getAdminRuns().then((next) => {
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

  function content(data: RunsFigures): HTMLElement[] {
    const { totals } = data;
    const ended = [totals.refunded ? `${totals.refunded} refunded` : "", totals.declined ? `${totals.declined} declined` : ""].filter(Boolean).join(" · ");
    return [
      h(
        "div",
        { className: "stat-tiles" },
        tile(h, "Run runs started", totals.runStarted.toLocaleString("en-US"), totals.runRetries ? `and ${plural(totals.runRetries, "free retry", "free retries")}` : "No free retries"),
        tile(h, "Run runs charged", moneyOf(totals.chargedCents), [plural(totals.runCharged, "run", "runs"), ended].filter(Boolean).join(" · ")),
        tile(h, "Trial sign-ups", totals.trialSignups.toLocaleString("en-US"), "Taken by trial accounts"),
      ),
      columns(
        h,
        "Run runs started a day",
        data.days.map((day) => ({ day: day.day, count: day.runStarted })),
        ["run started", "runs started"],
      ),
      columns(
        h,
        "Trial sign-ups a day",
        data.days.map((day) => ({ day: day.day, count: day.trialSignups })),
        ["sign-up", "sign-ups"],
      ),
      h("p", {
        className: "field-hint figures-note",
        textContent: "The last 30 days, in UTC. Only OneProfile Run's runs and the trial's sign-ups are recorded here: Pro, Business and testers' runs aren't. How each site went, in every plan's runs, is under Site problems.",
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
        body.replaceChildren(h("p", { className: "admin-empty", role: "status", textContent: "Loading the runs…" }));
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
      // Asked when the panel opens: the backend reads the whole table for it.
      render();
    },
    panel: {
      id: "runs",
      title: "Runs",
      el: panel,
      badge: () => "",
      opened() {
        if (owner) load();
      },
    },
  };
}
