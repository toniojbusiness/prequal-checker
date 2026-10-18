import type { Api, CleanupSummary, InboxCleanupView, SenderUnsubscribe, UnsubscribeState } from "../shared/types";
import { tally } from "./text";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** A site's sender states as the card groups them, in its order: what needs the user first. */
const GROUPS: Array<{ state: UnsubscribeState; title: string; counted: string; pill: string; className: string }> = [
  { state: "needs-you", title: "Needs you", counted: "need you", pill: "Needs you", className: "needs-user" },
  { state: "unsubscribed", title: "Unsubscribed", counted: "unsubscribed", pill: "Unsubscribed", className: "submitted" },
  { state: "failed", title: "Tried again tomorrow", counted: "tried again tomorrow", pill: "Not yet", className: "failed" },
];

/** How many sites a group lists until Show all. */
const SHOWN = 5;

/**
 * The Inbox cleanup card, for the profile in use, while its Gmail is connected (or the cleanup
 * has results to show): Turn on, then Clean up now, whether it runs after each scheduled run's
 * sites too, and per site the senders it unsubscribed from, those left to the user and why, and
 * those it tries again. The main process does the cleanup (src/main/inboxCleanup.ts) and pushes
 * each change.
 */
export function initInboxCleanup(api: Api, h: H, card: HTMLElement, options: {
  cleanError(err: unknown): string;
  timeOf(iso: string): string;
  log(message: string, failed?: boolean): void;
}): { refresh(): Promise<void> } {
  const $ = (id: string) => card.querySelector<HTMLElement>(`#${id}`)!;
  let view: InboxCleanupView = { on: false, withSchedule: false, connected: false, going: null, last: null, sites: [] };
  let error = "";
  /** The ended cleanup last seen, to log one that ends while the card shows. */
  let lastEnded: string | undefined;
  const open = new Set<UnsubscribeState>();
  let listOpen = false;

  const act = (run: () => Promise<InboxCleanupView>) => async () => {
    error = "";
    try {
      view = await run();
    } catch (err) {
      error = options.cleanError(err);
    }
    render();
  };
  const button = (className: string, text: string, onClick: () => void) => {
    const b = h("button", { className, type: "button", textContent: text });
    b.addEventListener("click", onClick);
    return b;
  };

  /** "5 unsubscribed · 1 needs you", from a cleanup's counts. */
  function counts(summary: CleanupSummary): string[] {
    return [
      ...(summary.unsubscribed ? [`${summary.unsubscribed} unsubscribed`] : []),
      ...(summary.needsYou ? [`${summary.needsYou} need${summary.needsYou === 1 ? "s" : ""} you`] : []),
      ...(summary.failed ? [`${summary.failed} tried again tomorrow`] : []),
    ];
  }

  /** What a sender's line says: its domain, and how it went or why not. */
  function senderLine(sender: SenderUnsubscribe): string {
    if (sender.state === "unsubscribed") return tally([sender.domain, sender.how === "one-click" ? "one click" : "unsubscribe page", options.timeOf(sender.at)]);
    return `${sender.domain}: ${sender.why ?? ""}`;
  }

  /** A site's row in a group: its name and the group's pill, then a line per sender in that state. */
  function row(site: InboxCleanupView["sites"][number], group: (typeof GROUPS)[number]): HTMLElement {
    const lines = site.senders.filter((s) => s.state === group.state).map(senderLine);
    return h(
      "li",
      { className: "needs-site" },
      h("span", { className: "site-name", textContent: site.name, title: site.name }),
      h("span", { className: `pill ${group.className}`, textContent: group.pill }),
      ...lines.map((line) => h("p", { className: "needs-reason", textContent: line, title: line })),
    );
  }

  function results(): HTMLElement[] {
    const groups = GROUPS.map((group) => ({ group, sites: view.sites.filter((site) => site.senders.some((s) => s.state === group.state)) })).filter((g) => g.sites.length);
    if (!groups.length) return [];
    const what = groups.map(({ group, sites }) => `${sites.length} ${sites.length === 1 && group.state === "needs-you" ? "needs you" : group.counted}`).join(", ");
    const details = h("details", { className: "yolo-details inbox-sites", open: listOpen }, h("summary", { textContent: `Sites: ${what}` }));
    details.addEventListener("toggle", () => {
      listOpen = details.open;
      render();
    });
    if (!listOpen) return [details];
    for (const { group, sites } of groups) {
      const whole = open.has(group.state) || sites.length <= SHOWN + 1;
      details.append(
        h("h3", { className: "needs-group" }, h("span", { textContent: group.title }), h("span", { className: "tab-count", textContent: String(sites.length) })),
        h("ol", { className: "needs-list" }, ...(whole ? sites : sites.slice(0, SHOWN)).map((site) => row(site, group))),
      );
      if (sites.length > SHOWN + 1) {
        const more = button("link more", whole ? "Show fewer" : `Show all ${sites.length}`, () => {
          if (!open.delete(group.state)) open.add(group.state);
          render();
        });
        details.append(more);
      }
    }
    return [details];
  }

  function render(): void {
    // Shown with Gmail connected, or while it has a cleanup's results to show.
    card.hidden = !view.connected && !view.on && !view.sites.length;
    const going = view.going;
    const pill = $("inbox-state");
    const run = $("inbox-run") as HTMLButtonElement;
    const stop = $("inbox-stop") as HTMLButtonElement;
    run.hidden = !view.on || !!going;
    run.disabled = !view.connected;
    run.title = view.connected ? "Unsubscribes from the marketing email of the sites OneProfile signed you up for" : "Connect Gmail first";
    stop.hidden = !going;
    stop.disabled = !!going?.stopping;
    stop.textContent = going?.stopping ? "Stopping" : "Stop";
    pill.hidden = !view.on;
    pill.className = `pill inbox-state ${going ? "running" : "submitted"}`;
    pill.textContent = going ? `${going.done} of ${going.total}` : "On";
    const last = view.last;
    const summary = $("inbox-summary");
    if (!view.on) {
      summary.textContent = "Unsubscribes you from the marketing email of the sites OneProfile signed you up for, by each sender's own unsubscribe. Account, order, receipt and security email is never unsubscribed from, and no email is changed or deleted.";
    } else if (going && last) {
      const parts = counts(last);
      summary.textContent = tally([`Cleaning up since ${options.timeOf(last.startedAt)}${last.by === "schedule" ? ", after the scheduled run" : ""}`, ...parts.map((part, i) => (i === parts.length - 1 ? `${part} so far` : part))]);
    } else if (last?.endedAt) {
      const when = `${last.note ? "Stopped" : "Cleaned up"} ${options.timeOf(last.endedAt)}${last.by === "schedule" ? " after the scheduled run" : ""}`;
      const parts = counts(last);
      summary.textContent = tally([`${when}: ${last.checked === last.sites ? `${last.sites} site${last.sites === 1 ? "" : "s"}` : `${last.checked} of ${last.sites} sites`}`, ...(parts.length ? parts : ["nothing new to unsubscribe from"])]);
      if (last.note) summary.append(h("span", { className: "inbox-note", textContent: last.note }));
    } else {
      summary.textContent = view.connected
        ? "Clean up now looks at the sites OneProfile made an account on for this profile, and unsubscribes once from each sender of their marketing email."
        : "Connect Gmail above to clean up: the cleanup reads your inbox for the sites' emails.";
    }
    const body: HTMLElement[] = [];
    if (!view.on) {
      body.push(h("div", { className: "gmail-actions" }, button("primary", "Turn on", act(() => api.setInboxCleanup(true, view.withSchedule)))));
    } else {
      const label = h("label", { className: "include-done" }, h("input", { type: "checkbox", checked: view.withSchedule }), h("span", { textContent: "Also after each scheduled run" }));
      label.querySelector("input")!.addEventListener("change", (event) => void act(() => api.setInboxCleanup(true, (event.target as HTMLInputElement).checked))());
      body.push(h("div", { className: "inbox-options" }, label, button("link", "Turn off", act(() => api.setInboxCleanup(false, view.withSchedule)))));
    }
    if (error) body.push(h("div", { className: "form-error", role: "alert", textContent: error }));
    body.push(...results());
    $("inbox-body").replaceChildren(...body);
  }

  function show(next: InboxCleanupView): void {
    view = next;
    const ended = next.going ? undefined : next.last?.endedAt;
    if (ended && lastEnded !== undefined && ended !== lastEnded && next.last) {
      const parts = counts(next.last);
      options.log(`Inbox cleanup ${next.last.note ? "stopped" : "done"}: ${parts.length ? parts.join(", ") : "nothing new to unsubscribe from"}.`);
    }
    lastEnded = ended ?? lastEnded ?? "";
    render();
  }

  $("inbox-run").addEventListener("click", () => void act(() => api.cleanInbox())());
  $("inbox-stop").addEventListener("click", () => api.stopInboxCleanup());
  api.onInboxCleanup(show);
  // Gmail connected or disconnected: whether the cleanup can run changed.
  api.onGmail(() => void refresh());
  const refresh = async () => {
    try {
      const next = await api.inboxCleanup();
      // Another profile's: its last cleanup isn't one that just ended.
      lastEnded = next.going ? "" : next.last?.endedAt ?? "";
      show(next);
    } catch (err) {
      options.log(options.cleanError(err), true);
    }
  };
  render();
  void refresh();
  return { refresh };
}
