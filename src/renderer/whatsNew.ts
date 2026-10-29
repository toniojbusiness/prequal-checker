import { t, formatDate, tr } from "../shared/i18n";
import type { Api, VersionNotes, WhatsNewView } from "../shared/types";

/** How many of Version history's newest versions show open, as many as What's new shows (whatsNew.ts, RECENT). */
const RECENT = 3;

/** YYYY-MM-DD as "October 21, 2026", the day itself wherever the computer is. */
export function dateOf(date: string): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return formatDate(new Date(year, month - 1, day), { month: "long", day: "numeric", year: "numeric" });
}

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/**
 * What's new (src/main/whatsNew.ts): a modal dialog of the newest versions' notes, newest first,
 * each under its version, shown once as the app opens on the first start of a version it was
 * updated to, and again from the sidebar's footer or the Help menu. Got it or Escape closes it.
 * Its See all updates turns it to Version history, which the footer and the Help menu open too:
 * every version's notes, newest first, each under its version and date, the newest RECENT open and
 * the older folded. The site panel, a native view, is hidden while it shows (main.ts). Under Update
 * required it waits for the next start.
 */
export function initWhatsNew(api: Api, h: H, screen: HTMLDialogElement, footer: HTMLElement, updateScreen: HTMLDialogElement): { appOpened(): void } {
  let view: WhatsNewView | null = null;
  let opened = false;
  const kicker = h("p", { className: "session-kicker" });
  const title = h("h2", { className: "session-title", id: "whats-new-title" });
  const body = h("div", { className: "whats-new-body" });
  const all = h("button", { className: "link", type: "button", textContent: t("See all updates") });
  const done = h("button", { className: "primary", type: "button" });
  screen.replaceChildren(h("div", { className: "session-dialog whats-new-dialog" }, kicker, title, body, h("div", { className: "account-actions" }, all, done)));
  screen.setAttribute("aria-labelledby", "whats-new-title");
  const version = footer.querySelector<HTMLElement>(".about-version")!;
  const link = footer.querySelector<HTMLButtonElement>(".whats-new-open")!;
  const historyLink = footer.querySelector<HTMLButtonElement>(".version-history-open")!;

  const list = (notes: readonly string[]) => h("ul", { className: "whats-new-list" }, ...notes.map((note) => h("li", { textContent: tr(note) })));

  /** One version in Version history: its number and date over its notes, folded unless `open`. */
  const entry = (notes: VersionNotes, open: boolean) =>
    h(
      "details",
      { className: "version-history-entry", open },
      h("summary", {}, h("span", { className: "version-history-version", textContent: notes.version }), h("span", { className: "version-history-date", textContent: dateOf(notes.date) })),
      list(notes.notes),
    );

  /** What's new, or with `history` Version history. */
  function show(history = false): void {
    const shown = (history ? view?.history : view?.recent) ?? [];
    if (!shown.length) return;
    kicker.textContent = `OneProfile ${view!.version}`;
    title.textContent = history ? t("Version history") : t("What's new");
    done.textContent = history ? t("Close") : t("Got it");
    all.hidden = history || view!.history.length <= view!.recent.length;
    body.classList.toggle("version-history", history);
    body.replaceChildren(
      ...(history
        ? shown.map((notes, i) => entry(notes, i < RECENT))
        : shown.map((notes) => h("section", { className: "whats-new-version" }, h("h3", { textContent: notes.version }), list(notes.notes)))),
    );
    if (!screen.open) screen.showModal();
    // The dialog scrolls when it is taller than the window: open at its top, title in view, the
    // keyboard on its button without scrolling down to it.
    done.focus({ preventScroll: true });
    screen.scrollTop = 0;
    body.scrollTop = 0;
    api.coverWhatsNew(true);
  }

  done.addEventListener("click", () => screen.close());
  all.addEventListener("click", () => show(true));
  screen.addEventListener("close", () => api.coverWhatsNew(false));
  link.addEventListener("click", () => show());
  historyLink.addEventListener("click", () => show(true));
  api.onShowWhatsNew((history) => {
    if (!updateScreen.open) show(history);
  });

  const loaded = api.getWhatsNew().then(
    (next) => {
      view = next;
      version.textContent = `OneProfile ${next.version}`;
      link.hidden = !next.recent.length;
      historyLink.hidden = !next.history.length;
      footer.hidden = false;
    },
    () => undefined,
  );

  return {
    /** The app is open, past the sign-in screen: the notes not yet seen show, once. */
    appOpened() {
      void loaded.then(() => {
        if (opened || !view?.unseen || updateScreen.open) return;
        opened = true;
        show();
        api.whatsNewSeen();
      });
    },
  };
}
