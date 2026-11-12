import type { AdminFetched, Api, PlanView, SiteOutcomeCounts, SiteOutcomeKind, SiteProblem, SiteProblemRow, SiteProblemsFigures } from "../shared/types";
import type { AdminPanel } from "./admin";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** A problem's name, as the panel says it. */
export const PROBLEM_NAMES: Record<SiteProblem, string> = {
  "bot-check": "Bot check",
  blocked: "Connection blocked",
  "access-denied": "Access Denied page",
  "spam-filter": "Anti-spam list",
  timeout: "Timed out",
  network: "Couldn't load",
  "page-changed": "Page changed",
  code: "Emailed code",
  question: "Question",
  review: "To review",
  error: "Error",
};

/** An outcome's name. */
const KIND_NAMES: Record<SiteOutcomeKind, string> = { made: "Done", "account-exists": "Account there", ready: "Ready to submit", skipped: "Skipped", failed: "Failed", "needs-you": "Needs you" };
const PLATFORMS: Record<string, string> = { darwin: "macOS", win32: "Windows", linux: "Linux" };

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const percent = (share: number | null) => (share === null ? "none" : `${Math.round(share * 100)}%`);
const runsOf = (counts: SiteOutcomeCounts) => counts.made + counts.exists + counts.ready + counts.skipped + counts.failed + counts.needsYou;
const plural = (count: number, one: string, many: string) => `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

/**
 * How sites went in customers' runs, the Admin view's Site problems panel (docs/api-contract.md,
 * GET /admin/runs?view=sites): the sites whose recent runs went much worse than their usual first,
 * then those failing most this week, each with its runs' outcomes, its problems by category, and
 * its latest reasons under Show; its file name opens the site's file on GitHub. Customers' runs, or
 * the test runs' (kept apart). Asked each time the panel opens, and only while the backend says the
 * account is the owner's. The owner decides what to fix: nothing here changes a site.
 */
export function initSiteProblems(api: Api, h: H, panel: HTMLElement, changed: () => void = () => undefined): { show(plan: PlanView | null): void; panel: AdminPanel } {
  const summary = panel.querySelector<HTMLElement>("#problems-summary")!;
  const body = panel.querySelector<HTMLElement>("#problems-body")!;
  const chips = h("div", { className: "chips", role: "group", ariaLabel: "Show the runs of" });
  const rest = h("div", { className: "testers-rest" });
  body.replaceChildren(chips, rest);
  let owner = false;
  let test = false;
  let view: AdminFetched<SiteProblemsFigures> | null = null;
  let figures: SiteProblemsFigures | null = null;
  let at: Date | null = null;
  /** The sites whose reasons are open under them. */
  const open = new Set<string>();
  let ask = 0;
  let loading = false;
  /** The sites customers' runs changed on, for the nav's count, whichever runs are shown. */
  let changedSites = 0;

  function load(): void {
    const mine = ++ask;
    const asked = test;
    loading = true;
    render();
    void api.getSiteProblems(asked).then((next) => {
      if (mine !== ask || !owner) return;
      loading = false;
      view = next;
      if (next.data) {
        figures = next.data;
        at = new Date();
        if (!asked) changedSites = next.data.sites.filter((site) => site.changed).length;
      }
      render();
    });
  }

  function renderChips(): void {
    chips.replaceChildren(
      ...([false, true] as const).map((tests) => {
        const chip = h("button", { className: "chip", type: "button" }, h("span", { className: "chip-label", textContent: tests ? "Test runs" : "Customers' runs" }));
        chip.setAttribute("aria-pressed", String(test === tests));
        chip.addEventListener("click", () => {
          if (test === tests) return;
          test = tests;
          figures = null;
          view = null;
          open.clear();
          load();
        });
        return chip;
      }),
    );
  }

  function counts(site: SiteProblemRow): string {
    const { week } = site;
    const parts = [
      plural(runsOf(week), "run this week", "runs this week"),
      ...(week.failed ? [`${week.failed} failed`] : []),
      ...(week.skipped ? [`${week.skipped} skipped`] : []),
      ...(week.needsYou ? [`${week.needsYou} under Needs you`] : []),
      ...(week.made + week.exists ? [`${week.made + week.exists} done`] : []),
      ...(week.ready ? [`${week.ready} ready to submit`] : []),
    ];
    return parts.join(" · ");
  }

  function item(site: SiteProblemRow): HTMLElement[] {
    const title = site.name ?? site.siteId;
    const file = h("button", { className: "link site-file", type: "button", textContent: site.file.split("/").pop()!, title: `Open ${site.file} on GitHub` });
    file.addEventListener("click", () => api.openSiteFile(site.siteId));
    const expanded = open.has(site.siteId);
    const toggle = h("button", { className: "link", type: "button", textContent: expanded ? "Hide" : "Show", disabled: !site.samples.length, title: site.samples.length ? "The latest reasons" : "No reasons kept" });
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.addEventListener("click", () => {
      if (expanded) open.delete(site.siteId);
      else open.add(site.siteId);
      render();
    });
    const rate = site.changed ? `Worked in ${percent(site.recentRate)} of its last 3 days' ${plural(runsOf(site.recent), "run", "runs")}, usually ${percent(site.usualRate)}` : null;
    const line = h(
      "li",
      { className: `tester problem-row${site.changed ? " changed" : ""}` },
      h(
        "span",
        { className: "tester-text" },
        h("span", { className: "tester-email", textContent: title, title }),
        h("span", { className: "tester-detail" }, file, ` · ${counts(site)}`),
        ...(rate ? [h("span", { className: "problem-rate", textContent: rate })] : []),
        ...(site.categories.length ? [h("span", { className: "problem-categories" }, ...site.categories.map((entry) => h("span", { className: "problem-category", textContent: `${PROBLEM_NAMES[entry.category]} ${entry.count}` })))] : []),
      ),
      h("span", { className: "tester-action" }, toggle),
    );
    const out: HTMLElement[] = [line];
    if (expanded) {
      out.push(
        h(
          "li",
          { className: "request-list" },
          h(
            "ul",
            { className: "requests", ariaLabel: `${title}'s latest reasons` },
            ...site.samples.map((sample) =>
              h(
                "li",
                { className: "request" },
                h("span", { className: "request-head" }, h("span", { className: "request-who", textContent: `${KIND_NAMES[sample.kind]} · ${PROBLEM_NAMES[sample.category]}` }), h("span", { className: "request-when", textContent: when(sample.at) })),
                h("span", { className: "request-note", textContent: sample.reason || "No reason given" }),
                h("span", { className: "request-url", textContent: [`OneProfile ${sample.appVersion}`, PLATFORMS[sample.platform] ?? sample.platform, sample.catalog ? `catalog ${sample.catalog}` : "no catalog"].join(" · ") }),
              ),
            ),
          ),
        ),
      );
    }
    return out;
  }

  function section(title: string, sites: SiteProblemRow[]): HTMLElement[] {
    if (!sites.length) return [];
    return [h("h3", { className: "problems-heading", textContent: title }), h("ul", { className: "testers" }, ...sites.flatMap(item))];
  }

  function list(): HTMLElement[] {
    if (!figures) {
      if (!view || view.state === "unknown" || loading) return [h("p", { className: "admin-empty", role: "status", textContent: "Loading the sites…" })];
      const retry = h("button", { className: "secondary", type: "button", textContent: "Try again" });
      retry.addEventListener("click", load);
      return [h("div", { className: "admin-callout" }, h("p", { textContent: view.problem ?? "OneProfile's server couldn't be reached." }), retry)];
    }
    if (!figures.sites.length) {
      const ran = figures.totals.sites ? ` ${plural(figures.totals.sites, "site", "sites")} ran in the last ${figures.days} days, and none failed this week or went worse than usual.` : " No site has run in them yet.";
      return [h("p", { className: "admin-empty", textContent: `${figures.test ? "Test runs:" : "Customers' runs:"}${ran}` })];
    }
    return [
      ...section("Worse than usual", figures.sites.filter((site) => site.changed)),
      ...section("Most problems this week", figures.sites.filter((site) => !site.changed)),
    ];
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
    summary.textContent = loading && figures ? "Updating…" : at && figures ? [figures.sites.length ? plural(figures.sites.length, "site", "sites") : "No problems", `updated ${at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`].join(" · ") : "";
    const offline = view?.state === "offline" && figures && view.problem && !loading ? [h("p", { className: "account-line offline", role: "status", textContent: view.problem })] : [];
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
      test = false;
      view = null;
      figures = null;
      at = null;
      changedSites = 0;
      open.clear();
      ask++;
      loading = false;
      // Asked once now, for the nav's count of sites going worse than usual, and again each time the panel opens.
      if (owner) load();
      else render();
    },
    panel: {
      id: "problems",
      title: "Site problems",
      el: panel,
      badge: () => (changedSites ? String(changedSites) : ""),
      opened() {
        if (owner) load();
      },
    },
  };
}
