import { HEALTH_DUE_DAYS, type Api, type HealthCheck, type HealthOutcome, type HealthPlan, type HealthSite, type HealthView } from "../shared/types";
import { tally } from "./text";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** Each outcome as the card names it, in the order it lists the sites to look at. */
const OUTCOMES: Record<HealthOutcome, { label: string; group: string }> = {
  changed: { label: "Form changed", group: "Forms changed" },
  "bot-check": { label: "Bot check", group: "Bot checks and blocks" },
  sms: { label: "Texted code", group: "Texted codes" },
  unreached: { label: "Didn't reach it", group: "Didn't reach their step" },
  skipped: { label: "Not checked", group: "Not checked this time" },
  passed: { label: "Passed", group: "Passed" },
};

/** The outcomes that need looking at: the site to fix, or remove. */
const TO_FIX: HealthOutcome[] = ["changed", "bot-check", "sms", "unreached"];

export interface HealthCard {
  /** A health check is going on: no run may start. */
  going(): boolean;
  render(): void;
}

/**
 * The shortcut that shows and hides the Health check card, with Cmd on a Mac and Ctrl elsewhere,
 * and Shift: answered only while main offers the check (HealthView.offered), the owner's account's
 * and testers'. A customer's sidebar never shows the card, nor anything of the check.
 */
export const HEALTH_SHORTCUT = "H";

/**
 * The Health check card, the owner's and testers' alone and out of sight until HEALTH_SHORTCUT:
 * Run check, which every site runs once in test mode, a few at a time, with the test address;
 * while it goes, how far it is and Stop; after it, the sites to look at, grouped by what they
 * showed, and every site's outcome folded under them. Its pill says Due while no full check has
 * ended in HEALTH_DUE_DAYS days.
 */
export function initHealth(api: Api, h: H, card: HTMLElement, options: {
  /** A Mac's sidebar: the shortcut takes Cmd, not Ctrl. */
  mac: boolean;
  cleanError(err: unknown): string;
  /** Why a check can't start now ("A site is running..."), or "". */
  why(): string;
  timeOf(iso: string): string;
  log(message: string, failed?: boolean): void;
  /** The check changed: the rest of the page re-renders (Run buttons, the overview's reminder). */
  changed(): void;
}): HealthCard {
  const $ = (id: string) => card.querySelector<HTMLElement>(`#${id}`)!;
  let view: HealthView = { offered: false, check: null, lastFull: null, due: false };
  let plan: HealthPlan | null = null;
  let lastEnded: string | undefined;
  /** The shortcut showed the card; it hides again with the shortcut, or once the check isn't offered. */
  let revealed = false;

  const going = () => !!view.check && !view.check.endedAt && !view.check.interrupted;
  const count = (check: HealthCheck, outcome: HealthOutcome) => check.sites.filter((s) => s.outcome === outcome).length;
  const daysSince = (iso: string) => Math.floor((Date.now() - Date.parse(iso)) / (24 * 60 * 60_000));

  async function confirm(): Promise<void> {
    try {
      plan = await api.planHealth();
    } catch (err) {
      options.log(options.cleanError(err), true);
      return;
    }
    const { count: n, concurrency, minutes, address } = plan;
    const time = minutes < 60 ? `about ${minutes} min` : `about ${Math.floor(minutes / 60)} h${minutes % 60 >= 5 ? ` ${Math.round((minutes % 60) / 5) * 5} min` : ""}`;
    $("health-confirm-message").replaceChildren(
      h("p", { className: "confirm-title", textContent: `Check all ${n} sites in test mode?` }),
      h(
        "ul",
        { className: "confirm-list" },
        // The owner's internal build fills in its test address, which takes the codes; a customer's, their own, never sent.
        ...(address
          ? [h("li", { textContent: `Each loads once, in fresh browser storage, with your profile but the test address ${address}, and stops at its code page or create button.` })]
          : [h("li", { textContent: "Each loads once, in fresh browser storage, filled from your profile, and stops before your email, phone or SSN would be sent: no site creates, submits or sends you a code." })]),
        h("li", { textContent: `${concurrency} run at once, spaced out: ${time}.` }),
        ...(address ? [h("li", { textContent: "A platform that limits its codes (Shopify) has as many sites checked as it sends codes; the rest go first next time." })] : []),
      ),
      h("strong", { className: "test-note", textContent: "Nothing is submitted or created, and your sites' outcomes stay as they are." }),
    );
    ($("health-go") as HTMLButtonElement).textContent = `Check ${n}`;
    $("health-confirm").hidden = false;
    renderResults();
    render();
    $("health-confirm").scrollIntoView({ block: "nearest" });
  }

  function closeConfirm(): void {
    plan = null;
    $("health-confirm").hidden = true;
  }

  async function start(): Promise<void> {
    if (!plan) return;
    const { count: n } = plan;
    closeConfirm();
    renderResults();
    try {
      await api.startHealth(n);
    } catch (err) {
      options.log(options.cleanError(err), true);
    }
  }

  /** A site's row: its name, outcome and why. */
  function row(site: HealthSite): HTMLElement {
    const label = site.state === "running" ? "Checking" : site.state === "queued" ? "Not run" : OUTCOMES[site.outcome!].label;
    const className = site.state === "running" ? "health-running" : site.state === "queued" ? "" : `health-${site.outcome}`;
    return h(
      "li",
      { className: "needs-site" },
      h("span", { className: "site-name", textContent: site.name, title: site.name }),
      h("span", { className: `pill ${className}`, textContent: label }),
      ...(site.reason ? [h("p", { className: "needs-reason", textContent: site.reason, title: site.reason })] : []),
    );
  }

  /** How many sites a group lists until Show all, and the groups shown whole. */
  const SHOWN = 5;
  const open = new Set<string>();

  /** A group's heading and rows: its first few, and the rest on request. */
  function group(key: string, title: string, list: HealthSite[]): HTMLElement[] {
    const whole = open.has(key) || list.length <= SHOWN + 1;
    const nodes: HTMLElement[] = [
      h("h3", { className: "needs-group" }, h("span", { textContent: title }), h("span", { className: "tab-count", textContent: String(list.length) })),
      h("ol", { className: "needs-list" }, ...(whole ? list : list.slice(0, SHOWN)).map(row)),
    ];
    if (list.length > SHOWN + 1) {
      const more = h("button", { className: "link more", type: "button", textContent: whole ? "Show fewer" : `Show all ${list.length}` });
      more.addEventListener("click", () => {
        if (!open.delete(key)) open.add(key);
        renderResults();
      });
      nodes.push(more);
    }
    return nodes;
  }

  function results(check: HealthCheck): HTMLElement[] {
    const groups = [...TO_FIX, "skipped" as const]
      .map((outcome): [HealthOutcome, HealthSite[]] => [outcome, check.sites.filter((s) => s.outcome === outcome)])
      .filter(([, list]) => list.length);
    const running = check.sites.filter((s) => s.state === "running");
    const nodes: HTMLElement[] = [];
    if (running.length) nodes.push(...group("running", "Checking now", running));
    // The sites to look at, by what for, folded until asked for: listed whole they pushed the
    // site list, used every day, a screen and more down the sidebar.
    const listed = groups.reduce((n, [, list]) => n + list.length, 0);
    if (listed) {
      const skipped = groups.find(([outcome]) => outcome === "skipped")?.[1].length ?? 0;
      const toFix = listed - skipped;
      const what = [...(toFix ? [`${toFix} to look at`] : []), ...(skipped ? [`${skipped} skipped`] : [])].join(", ");
      const fix = h("details", { className: "yolo-details health-fix", open: fixOpen }, h("summary", { textContent: `Sites by outcome: ${what}` }));
      if (fixOpen) for (const [outcome, list] of groups) fix.append(...group(outcome, OUTCOMES[outcome].group, list));
      fix.addEventListener("toggle", () => {
        fixOpen = fix.open;
        renderResults();
      });
      nodes.push(fix);
    }
    // Every site's outcome, made only while unfolded: a check of every site has a thousand and more.
    const details = h("details", { className: "yolo-details", open: allOpen }, h("summary", { textContent: `All ${check.sites.length} sites` }));
    if (allOpen) details.append(h("ol", { className: "needs-list" }, ...check.sites.map(row)));
    details.addEventListener("toggle", () => {
      allOpen = details.open;
      renderResults();
    });
    return [...nodes, details];
  }

  let allOpen = false;
  let fixOpen = false;

  /**
   * The sites to look at, from the check as main last sent it: made when it changes or the
   * confirmation opens or closes, never on a page render, which runs on every status update.
   */
  function renderResults(): void {
    const check = view.check;
    // Folded once Run check or its confirmation is open: the results are the last check's.
    $("health-results").replaceChildren(...(check && $("health-confirm").hidden ? results(check) : []));
  }

  function render(): void {
    card.hidden = !(view.offered && revealed);
    const check = view.check;
    const isGoing = going();
    const why = options.why();
    const run = $("health-run") as HTMLButtonElement;
    run.hidden = isGoing;
    run.disabled = !!why;
    run.title = why || "Runs every site once in test mode with the test address, to find the ones to fix";
    const stop = $("health-stop") as HTMLButtonElement;
    stop.hidden = !isGoing;
    stop.disabled = !!check?.stopping;
    stop.textContent = check?.stopping ? "Stopping" : "Stop";
    const pill = $("health-state");
    const summary = $("health-summary");
    const toFix = check ? TO_FIX.reduce((n, o) => n + count(check, o), 0) : 0;
    if (isGoing && check) {
      const done = check.sites.filter((s) => s.state === "checked").length;
      pill.hidden = false;
      pill.className = "pill health-state health-running";
      pill.textContent = `${done} of ${check.sites.length}`;
      summary.textContent = `Checking since ${options.timeOf(check.startedAt)}, ${check.concurrency} at once${toFix ? ` · ${toFix} to look at so far` : ""}.`;
    } else if (check) {
      pill.hidden = false;
      pill.className = `pill health-state ${view.due ? "needs-user" : toFix ? "health-changed" : "health-passed"}`;
      pill.textContent = view.due ? "Due" : toFix ? `${toFix} to look at` : "All passed";
      const parts = (["passed", ...TO_FIX, "skipped"] as HealthOutcome[]).filter((o) => count(check, o)).map((o) => `${count(check, o)} ${OUTCOMES[o].label.toLowerCase()}`);
      const left = check.sites.filter((s) => s.state !== "checked").length;
      if (left) parts.push(`${left} not run`);
      const when = check.interrupted ? `Started ${options.timeOf(check.startedAt)}; the app closed before it ended`
        : `${left ? "Stopped" : "Checked"} ${options.timeOf(check.endedAt!)}${check.full ? "" : " (some sites)"}`;
      summary.textContent = tally([when, ...parts]);
    } else {
      pill.hidden = !view.due;
      pill.className = "pill health-state needs-user";
      pill.textContent = "Due";
      summary.textContent = `No check has run yet. Run one every ${HEALTH_DUE_DAYS} days: it tries every site once in test mode, to find forms that changed or show bot checks.`;
    }
    // Due: said in words too, never by the pill's color alone, and only those words in its color.
    if (check && !isGoing && view.due) {
      summary.append(" · ", h("span", { className: "due", textContent: view.lastFull ? `The last full check was ${daysSince(view.lastFull)} days ago.` : "No check of every site has run yet." }));
    }
    const wait = $("health-wait");
    wait.hidden = !isGoing || !check?.waiting;
    if (check?.waiting) wait.replaceChildren(h("p", {}, h("strong", { textContent: `Next site at ${options.timeOf(check.waiting.until)}.` }), ` ${check.waiting.reason}`));
  }

  function show(next: HealthView): void {
    view = next;
    if (!view.offered) {
      revealed = false;
      closeConfirm();
    }
    const ended = next.check?.endedAt;
    if (ended && ended !== lastEnded && lastEnded !== undefined && next.check) {
      const toFix = TO_FIX.reduce((n, o) => n + count(next.check!, o), 0);
      options.log(`Health check ${next.check.sites.some((s) => s.state !== "checked") ? "stopped" : "done"}: ${toFix ? `${toFix} site${toFix === 1 ? "" : "s"} to look at` : "every site checked passed"}.`);
    }
    lastEnded = ended ?? "";
    renderResults();
    render();
    options.changed();
  }

  $("health-run").addEventListener("click", () => void confirm());
  $("health-stop").addEventListener("click", () => api.stopHealth());
  $("health-cancel").addEventListener("click", () => {
    closeConfirm();
    renderResults();
    render();
  });
  $("health-go").addEventListener("click", () => void start());
  document.addEventListener("keydown", (event) => {
    if (!view.offered || !event.shiftKey || !(options.mac ? event.metaKey : event.ctrlKey) || event.altKey || event.key.toUpperCase() !== HEALTH_SHORTCUT) return;
    event.preventDefault();
    revealed = !revealed;
    render();
    if (revealed) card.scrollIntoView({ block: "nearest" });
  });
  api.onHealth(show);
  void api.getHealth().then(show);
  return { going, render };
}
