import type { AdminFetched, Api, PlanView, ReportDetail, ReportRow } from "../shared/types";
import type { AdminPanel } from "./admin";
import { sizeOf } from "./report";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** A platform's name. */
const PLATFORMS: Record<string, string> = { darwin: "macOS", win32: "Windows", linux: "Linux" };

/** A time as "Oct 17, 2:45 PM". */
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** A report's reference, as the app told its sender: its id's first 8 characters. */
export const referenceOf = (reportId: string) => reportId.slice(0, 8).toUpperCase();

/**
 * The problems customers reported, the Admin view's Reports panel (docs/api-contract.md, the
 * /admin/reports routes): a row a report, newest first, with its account's email (or that it was
 * sent signed out), the app's version, environment and platform, when, its reference and its note;
 * Show reads it whole under its row (the app and computer, each log to open), Save keeps it as a
 * file. Asked each time the panel opens, and only while the backend says the account is the owner's.
 */
export function initReports(api: Api, h: H, panel: HTMLElement, cleanError: (err: unknown) => string, changed: () => void = () => undefined): { show(plan: PlanView | null): void; panel: AdminPanel } {
  const summary = panel.querySelector<HTMLElement>("#reports-summary")!;
  const body = panel.querySelector<HTMLElement>("#reports-body")!;
  let owner = false;
  let view: AdminFetched<ReportRow[]> | null = null;
  let rows: ReportRow[] | null = null;
  let ask = 0;
  let loading = false;
  /** The report open under its row: being read, read, or why it couldn't be. */
  let open: { reportId: string; detail: ReportDetail | null; problem: string | null } | null = null;
  /** What saving a report said, under its row. */
  let saved: { reportId: string; text: string; failed: boolean } | null = null;

  function load(): void {
    const mine = ++ask;
    loading = true;
    render();
    void api.getReports().then((next) => {
      if (mine !== ask || !owner) return;
      loading = false;
      view = next;
      if (next.data) rows = next.data;
      render();
    });
  }

  function show(row: ReportRow): void {
    if (open?.reportId === row.reportId) {
      open = null;
      render();
      return;
    }
    const reportId = row.reportId;
    open = { reportId, detail: null, problem: null };
    render();
    api.getReport(reportId).then(
      (detail) => {
        if (open?.reportId !== reportId) return;
        open = { reportId, detail, problem: null };
        render();
      },
      (err) => {
        if (open?.reportId !== reportId) return;
        open = { reportId, detail: null, problem: cleanError(err) };
        render();
      },
    );
  }

  function save(row: ReportRow): void {
    saved = { reportId: row.reportId, text: "Saving…", failed: false };
    render();
    api.saveReport(row.reportId).then(
      (file) => {
        saved = file ? { reportId: row.reportId, text: `Saved to ${file}`, failed: false } : null;
        render();
      },
      (err) => {
        saved = { reportId: row.reportId, text: cleanError(err), failed: true };
        render();
      },
    );
  }

  function whole(detail: ReportDetail): HTMLElement {
    const fact = (term: string, value: string) => [h("dt", { textContent: term }), h("dd", { textContent: value })];
    const { app } = detail;
    return h(
      "div",
      { className: "report-whole" },
      h(
        "dl",
        { className: "report-facts" },
        ...fact("App", [`OneProfile ${app.version}`, app.environment, app.build === "internal" ? "internal build" : null].filter(Boolean).join(" · ")),
        ...fact("Computer", [app.os ?? PLATFORMS[app.platform] ?? app.platform, app.arch].filter(Boolean).join(" · ")),
        ...fact("Installation", detail.installationId ?? "Not given"),
        ...fact("Received", `${when(detail.at)}${detail.received ? ` · ${detail.received}` : ""}`),
      ),
      ...(detail.note ? [h("p", { className: "report-whole-note", textContent: detail.note })] : []),
      h(
        "div",
        { className: "report-logs" },
        ...(detail.logs.length
          ? detail.logs.map((log) =>
              h(
                "details",
                { className: "report-log" },
                h("summary", {}, h("span", { className: "report-log-name", textContent: log.name }), h("span", { className: "report-log-size", textContent: `${sizeOf(new TextEncoder().encode(log.text).length)}${log.truncated ? " · its last part" : ""}` })),
                h("pre", { className: "report-log-text", tabIndex: 0, textContent: log.text || "(empty)" }),
              ),
            )
          : [h("p", { className: "report-none", textContent: "No logs came with it." })]),
      ),
    );
  }

  function item(row: ReportRow): HTMLElement[] {
    const who = row.email || (row.signedIn ? "An account no longer in sign-in" : "Signed out");
    const where = [`${row.version}`, row.environment, row.os || PLATFORMS[row.platform] || row.platform].filter(Boolean).join(" · ");
    const expanded = open?.reportId === row.reportId;
    const toggle = h("button", { className: "link", type: "button", textContent: expanded ? "Hide" : "Show" });
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.addEventListener("click", () => show(row));
    const keep = h("button", { className: "link", type: "button", textContent: "Save", title: "Saves the whole report as a file" });
    keep.addEventListener("click", () => save(row));
    const line = h(
      "li",
      { className: `tester report-row${row.signedIn ? "" : " signed-out"}` },
      h(
        "span",
        { className: "tester-text" },
        h("span", { className: "tester-email", textContent: who, title: who }),
        h("span", { className: "tester-detail", textContent: `${where} · ${when(row.at)} · ref ${referenceOf(row.reportId)}` }),
        h("span", { className: "report-row-note", textContent: row.note || "No note", title: row.note }),
      ),
      h("span", { className: "tester-action report-actions" }, toggle, keep),
    );
    const out: HTMLElement[] = [line];
    if (saved?.reportId === row.reportId) out.push(h("li", { className: "row-confirm" }, h("p", { className: saved.failed ? "form-error" : "account-line", role: saved.failed ? "alert" : "status", textContent: saved.text })));
    if (expanded && open) {
      const inner = open.detail ? whole(open.detail) : open.problem ? h("div", { className: "form-error", role: "alert", textContent: open.problem }) : h("p", { className: "admin-empty", role: "status", textContent: "Loading the report…" });
      out.push(h("li", { className: "request-list" }, inner));
    }
    return out;
  }

  function list(): HTMLElement[] {
    if (!rows) {
      if (!view || view.state === "unknown" || loading) return [h("p", { className: "admin-empty", role: "status", textContent: "Loading reports…" })];
      const retry = h("button", { className: "secondary", type: "button", textContent: "Try again" });
      retry.addEventListener("click", load);
      return [h("div", { className: "admin-callout" }, h("p", { textContent: view.problem ?? "OneProfile's server couldn't be reached." }), retry)];
    }
    if (!rows.length) return [h("p", { className: "admin-empty", textContent: "No reports yet. Customers send them with Report a problem, from any screen of the app, and they show here." })];
    return [h("ul", { className: "testers" }, ...rows.flatMap(item))];
  }

  /** How many came today. */
  function sentToday(): number {
    return rows?.filter((row) => new Date(row.at).toDateString() === new Date().toDateString()).length ?? 0;
  }

  function render(): void {
    if (!owner) {
      body.replaceChildren();
      summary.textContent = "";
      changed();
      return;
    }
    const today = sentToday();
    summary.textContent = !rows ? "" : !rows.length ? "None yet" : [`${rows.length} ${rows.length === 1 ? "report" : "reports"}`, ...(today ? [`${today} today`] : [])].join(" · ");
    const offline = view?.state === "offline" && rows && view.problem && !loading ? [h("p", { className: "account-line offline", role: "status", textContent: view.problem })] : [];
    body.replaceChildren(...offline, h("div", { className: "testers-list" }, ...list()));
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
      open = null;
      saved = null;
      ask++;
      loading = false;
      // Asked once now, for the nav's count of today's, and again each time the panel opens.
      if (owner) load();
      else render();
    },
    panel: {
      id: "reports",
      title: "Reports",
      el: panel,
      badge: () => {
        const today = sentToday();
        return today ? String(today) : "";
      },
      opened() {
        saved = null;
        if (owner) load();
      },
    },
  };
}
