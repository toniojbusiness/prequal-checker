import type { Api, WhatsNewView } from "../shared/types";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

type Notes = NonNullable<WhatsNewView["notes"]>;

/**
 * What's new (src/main/whatsNew.ts): a modal dialog of a version's notes, shown once as the app
 * opens on the first start of a version it was updated to (every version since the last shown,
 * newest first), and again from the sidebar's footer or the Help menu. Got it or Escape closes it.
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

  function show(shown: readonly Notes[]): void {
    if (!view || !shown.length) return;
    kicker.textContent = shown.length === 1 ? `OneProfile ${shown[0]!.version}` : `OneProfile ${shown[shown.length - 1]!.version} to ${shown[0]!.version}`;
    body.replaceChildren(...(shown.length === 1 ? [list(shown[0]!.notes)] : shown.map((notes) => h("section", { className: "whats-new-version" }, h("h3", { textContent: `In ${notes.version}` }), list(notes.notes)))));
    if (!screen.open) screen.showModal();
    body.scrollTop = 0;
    done.focus();
    api.coverWhatsNew(true);
  }

  done.addEventListener("click", () => screen.close());
  screen.addEventListener("close", () => api.coverWhatsNew(false));
  link.addEventListener("click", () => {
    if (view?.notes) show([view.notes]);
  });
  api.onShowWhatsNew(() => {
    if (view?.notes && !updateScreen.open) show([view.notes]);
  });

  const loaded = api.getWhatsNew().then(
    (next) => {
      view = next;
      version.textContent = `OneProfile ${next.version}`;
      link.hidden = !next.notes;
      footer.hidden = false;
    },
    () => undefined,
  );

  return {
    /** The app is open, past the sign-in screen: the notes not yet seen show, once. */
    appOpened() {
      void loaded.then(() => {
        if (opened || !view?.unseen.length || updateScreen.open) return;
        opened = true;
        show(view.unseen);
        api.whatsNewSeen();
      });
    },
  };
}
