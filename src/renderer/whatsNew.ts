import type { Api, WhatsNewView } from "../shared/types";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/**
 * What's new (src/main/whatsNew.ts): a modal dialog of the newest versions' notes, newest first,
 * each under its version, shown once as the app opens on the first start of a version it was
 * updated to, and again from the sidebar's footer or the Help menu. Got it or Escape closes it.
 * The site panel, a native view, is hidden while it shows (main.ts). Under Update required it
 * waits for the next start.
 */
export function initWhatsNew(api: Api, h: H, screen: HTMLDialogElement, footer: HTMLElement, updateScreen: HTMLDialogElement): { appOpened(): void } {
  let view: WhatsNewView | null = null;
  let opened = false;
  const kicker = h("p", { className: "session-kicker" });
  const body = h("div", { className: "whats-new-body" });
  const done = h("button", { className: "primary", type: "button", textContent: "Got it" });
  screen.replaceChildren(
    h(
      "div",
      { className: "session-dialog whats-new-dialog" },
      kicker,
      h("h2", { className: "session-title", id: "whats-new-title", textContent: "What's new" }),
      body,
      h("div", { className: "account-actions" }, done),
    ),
  );
  screen.setAttribute("aria-labelledby", "whats-new-title");
  const version = footer.querySelector<HTMLElement>(".about-version")!;
  const link = footer.querySelector<HTMLButtonElement>(".whats-new-open")!;

  const list = (notes: readonly string[]) => h("ul", { className: "whats-new-list" }, ...notes.map((note) => h("li", { textContent: note })));

  function show(): void {
    const shown = view?.recent ?? [];
    if (!shown.length) return;
    kicker.textContent = `OneProfile ${view!.version}`;
    body.replaceChildren(...shown.map((notes) => h("section", { className: "whats-new-version" }, h("h3", { textContent: notes.version }), list(notes.notes))));
    if (!screen.open) screen.showModal();
    body.scrollTop = 0;
    done.focus();
    api.coverWhatsNew(true);
  }

  done.addEventListener("click", () => screen.close());
  screen.addEventListener("close", () => api.coverWhatsNew(false));
  link.addEventListener("click", show);
  api.onShowWhatsNew(() => {
    if (!updateScreen.open) show();
  });

  const loaded = api.getWhatsNew().then(
    (next) => {
      view = next;
      version.textContent = `OneProfile ${next.version}`;
      link.hidden = !next.recent.length;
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
