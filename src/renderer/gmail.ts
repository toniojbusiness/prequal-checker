import type { Api, GmailStatus } from "../shared/types";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/**
 * The Gmail card: the user's own Google OAuth client (ID and secret, saved encrypted), Connect,
 * Disconnect, and whether Gmail is connected. Setup steps are in docs/gmail-codes.md. Once
 * connected it folds to one row, its account and Manage, which opens the rest.
 */
export function initGmail(api: Api, h: H, card: HTMLElement, cleanError: (err: unknown) => string): { refresh(): Promise<void> } {
  const pill = card.querySelector<HTMLElement>("#gmail-state")!;
  const body = card.querySelector<HTMLElement>("#gmail-body")!;
  const account = card.querySelector<HTMLElement>("#gmail-account")!;
  const manage = card.querySelector<HTMLButtonElement>("#gmail-manage")!;
  let status: GmailStatus = { clientId: "", connected: false, account: null, connecting: false };
  let editing = false;
  /** Connected, with the rest of the card open (Manage). */
  let managing = false;
  let error = "";

  const act = (run: () => Promise<GmailStatus>) => async () => {
    error = "";
    try {
      status = await run();
    } catch (err) {
      error = cleanError(err);
      status = await api.getGmail();
    }
    render();
  };

  const note = (text: string) => h("p", { className: "gmail-note", textContent: text });
  const actions = (...buttons: HTMLElement[]) => h("div", { className: "gmail-actions" }, ...buttons);
  const button = (className: string, text: string, onClick: () => void) => {
    const b = h("button", { className, type: "button", textContent: text });
    b.addEventListener("click", onClick);
    return b;
  };

  function form(): HTMLElement {
    const id = h("input", { name: "clientId", value: status.clientId, placeholder: "Ends in .apps.googleusercontent.com", autocomplete: "off", spellcheck: false });
    const secret = h("input", { name: "clientSecret", type: "password", placeholder: status.clientId ? "Saved" : "GOCSPX-…", autocomplete: "off" });
    const save = h("button", { className: "primary", type: "submit", textContent: "Save" });
    const el = h(
      "form",
      { className: "gmail-form", noValidate: true },
      h("label", { className: "field wide" }, h("span", { textContent: "OAuth client ID" }), id),
      h("label", { className: "field wide" }, h("span", { textContent: "Client secret" }), secret),
      actions(button("secondary", "Cancel", () => { editing = false; error = ""; render(); }), save),
    );
    el.addEventListener("submit", (event) => {
      event.preventDefault();
      save.disabled = true;
      void act(async () => {
        const saved = await api.saveGmailClient(id.value, secret.value);
        editing = false;
        return saved;
      })();
    });
    return el;
  }

  function render(): void {
    if (!status.connected) managing = false;
    const state = status.connecting ? "Signing in" : status.connected ? "Connected" : "Not connected";
    pill.textContent = state;
    pill.className = `pill ${status.connecting ? "running" : status.connected ? "submitted" : ""}`;
    const failed = error ? [h("div", { className: "form-error", textContent: error })] : [];
    const edit = button("link", "Edit client", () => { editing = true; error = ""; render(); });
    const folded = status.connected && !status.connecting && !editing && !managing && !error;
    card.classList.toggle("folded", folded);
    body.hidden = folded;
    account.hidden = !status.connected || status.connecting;
    account.textContent = status.account ?? "";
    account.title = status.account ?? "";
    manage.hidden = account.hidden || editing;
    manage.textContent = managing ? "Done" : "Manage";
    manage.setAttribute("aria-expanded", String(!folded));
    if (editing) {
      body.replaceChildren(note("From your Google Cloud project's Desktop app OAuth client (docs/gmail-codes.md)."), form(), ...failed);
    } else if (status.connecting) {
      body.replaceChildren(note("Finish signing in with Google in your browser."), actions(button("secondary", "Cancel", () => api.cancelGmailConnect())), ...failed);
    } else if (status.connected) {
      body.replaceChildren(
        note(`Connected as ${status.account ?? "your Google account"}, read-only. A run reads only the site's own email from the last few minutes, for its code or link.`),
        actions(edit, button("secondary", "Disconnect", act(() => api.disconnectGmail()))),
        ...failed,
      );
    } else if (status.clientId) {
      body.replaceChildren(
        note("Connect to sign in with Google in your browser, so sign-ups can type the codes they email you."),
        actions(edit, button("primary", "Connect", act(() => api.connectGmail()))),
        ...failed,
      );
    } else {
      body.replaceChildren(
        note("Sign-ups can type the codes they email you, read from your Gmail. It takes your own Google OAuth client first (docs/gmail-codes.md)."),
        actions(button("secondary", "Set up", () => { editing = true; render(); })),
        ...failed,
      );
    }
  }

  manage.addEventListener("click", () => {
    managing = !managing;
    render();
  });
  api.onGmail((next) => {
    status = next;
    render();
  });
  const refresh = async () => {
    status = await api.getGmail();
    render();
  };
  render();
  void refresh();
  return {
    // Another profile's connection: what this card showed or was typed into it is dropped.
    async refresh() {
      editing = false;
      managing = false;
      error = "";
      await refresh();
    },
  };
}
