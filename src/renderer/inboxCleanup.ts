import { t, localize, tn } from "../shared/i18n";
import type { Api, CleanupSummary, InboxCleanupView, SenderUnsubscribe, UnsubscribeState } from "../shared/types";
import { tally } from "./text";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** A site's sender states as the card groups them, in its order: what needs the user first. */
const GROUPS: Array<{ state: UnsubscribeState; title: string; counted: (n: number) => string; pill: string; className: string }> = [
  { state: "needs-you", title: t("Needs you"), counted: (n) => tn(n, "{n} needs you", "{n} need you"), pill: t("Needs you"), className: "needs-user" },
  { state: "unsubscribed", title: t("Unsubscribed"), counted: (n) => tn(n, "{n} unsubscribed", "{n} unsubscribed"), pill: t("Unsubscribed"), className: "submitted" },
  { state: "failed", title: t("Tried again tomorrow"), counted: (n) => tn(n, "{n} tried again tomorrow", "{n} tried again tomorrow"), pill: t("Not yet"), className: "failed" },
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
      ...(summary.unsubscribed ? [tn(summary.unsubscribed, "{n} unsubscribed", "{n} unsubscribed")] : []),
      ...(summary.needsYou ? [tn(summary.needsYou, "{n} needs you", "{n} need you")] : []),
      ...(summary.failed ? [tn(summary.failed, "{n} tried again tomorrow", "{n} tried again tomorrow")] : []),
    ];
  }

  /** What a sender's line says: its domain, and how it went or why not. */
  function senderLine(sender: SenderUnsubscribe): string {
    if (sender.state === "unsubscribed") return tally([sender.domain, sender.how === "one-click" ? t("one click") : t("unsubscribe page"), options.timeOf(sender.at)]);
    return `${sender.domain}: ${localize(sender.why ?? "")}`;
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
    const what = groups.map(({ group, sites }) => group.counted(sites.length)).join(", ");
    const details = h("details", { className: "yolo-details inbox-sites", open: listOpen }, h("summary", { textContent: t("Sites: {what}", { what }) }));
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
        const more = button("link more", whole ? t("Show fewer") : t("Show all {count}", { count: sites.length }), () => {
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
    run.title = view.connected ? t("Unsubscribes from the marketing email of the sites OneProfile signed you up for") : t("Connect Gmail first");
    stop.hidden = !going;
    stop.disabled = !!going?.stopping;
    stop.textContent = going?.stopping ? t("Stopping") : t("Stop");
    pill.hidden = !view.on;
    pill.className = `pill inbox-state ${going ? "running" : "submitted"}`;
    pill.textContent = going ? t("{done} of {total}", { done: going.done, total: going.total }) : t("On");
    const last = view.last;
    const summary = $("inbox-summary");
    if (!view.on) {
      summary.textContent = t("Unsubscribes you from the marketing email of the sites OneProfile signed you up for, by each sender's own unsubscribe. Account, order, receipt and security email is never unsubscribed from, and no email is changed or deleted.");
    } else if (going && last) {
      const parts = counts(last);
      const since = options.timeOf(last.startedAt);
      summary.textContent = tally([last.by === "schedule" ? t("Cleaning up since {time}, after the scheduled run", { time: since }) : t("Cleaning up since {time}", { time: since }), ...parts.map((part, i) => (i === parts.length - 1 ? t("{count} so far", { count: part }) : part))]);
    } else if (last?.endedAt) {
      const at = options.timeOf(last.endedAt);
      const when = last.note ? (last.by === "schedule" ? t("Stopped {time} after the scheduled run", { time: at }) : t("Stopped {time}", { time: at })) : last.by === "schedule" ? t("Cleaned up {time} after the scheduled run", { time: at }) : t("Cleaned up {time}", { time: at });
      const parts = counts(last);
      const checked = last.checked === last.sites ? tn(last.sites, "{n} site", "{n} sites") : tn(last.sites, "{checked} of {n} site", "{checked} of {n} sites", { checked: last.checked });
      summary.textContent = tally([`${when}: ${checked}`, ...(parts.length ? parts : [t("nothing new to unsubscribe from")])]);
      if (last.note) summary.append(h("span", { className: "inbox-note", textContent: localize(last.note) }));
    } else {
      summary.textContent = view.connected
        ? t("Clean up now looks at the sites OneProfile made an account on for this profile, and unsubscribes once from each sender of their marketing email.")
        : t("Connect Gmail above to clean up: the cleanup reads your inbox for the sites' emails.");
    }
    const body: HTMLElement[] = [];
    if (!view.on) {
      body.push(h("div", { className: "gmail-actions" }, button("primary", t("Turn on"), act(() => api.setInboxCleanup(true, view.withSchedule)))));
    } else {
      const label = h("label", { className: "include-done" }, h("input", { type: "checkbox", checked: view.withSchedule }), h("span", { textContent: t("Also after each scheduled run") }));
      label.querySelector("input")!.addEventListener("change", (event) => void act(() => api.setInboxCleanup(true, (event.target as HTMLInputElement).checked))());
      body.push(h("div", { className: "inbox-options" }, label, button("link", t("Turn off"), act(() => api.setInboxCleanup(false, view.withSchedule)))));
    }
    if (error) body.push(h("div", { className: "form-error", role: "alert", textContent: localize(error) }));
    body.push(...results());
    $("inbox-body").replaceChildren(...body);
  }

  function show(next: InboxCleanupView): void {
    view = next;
    const ended = next.going ? undefined : next.last?.endedAt;
    if (ended && lastEnded !== undefined && ended !== lastEnded && next.last) {
      const parts = counts(next.last);
      const what = parts.length ? parts.join(", ") : t("nothing new to unsubscribe from");
      options.log(next.last.note ? t("Inbox cleanup stopped: {what}.", { what }) : t("Inbox cleanup done: {what}.", { what }));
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
