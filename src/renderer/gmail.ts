import { clientIdProblem, clientSecretProblem, type GmailGuideLink } from "../shared/gmailClient";
import type { Api, GmailStatus } from "../shared/types";
import { backStep, canGoBack, canGoNext, GUIDE_STEPS, GUIDE_TROUBLESHOOTING, nextStep, stepIndex, stepOnStatus } from "./gmailGuide";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/**
 * The Gmail card: the user's own Google OAuth client (ID and secret, saved encrypted), Connect,
 * Disconnect, and whether Gmail is connected. Its setup guide walks through making the client one
 * step at a time (gmailGuide.ts), ending in the same form and Connect. Once connected it folds to
 * one row, its account and Manage, which opens the rest.
 */
export function initGmail(api: Api, h: H, card: HTMLElement, cleanError: (err: unknown) => string): { refresh(): Promise<void>; openGuide(): void } {
  const pill = card.querySelector<HTMLElement>("#gmail-state")!;
  const body = card.querySelector<HTMLElement>("#gmail-body")!;
  const account = card.querySelector<HTMLElement>("#gmail-account")!;
  const manage = card.querySelector<HTMLButtonElement>("#gmail-manage")!;
  let status: GmailStatus = { clientId: "", connected: false, account: null, connecting: false };
  let editing = false;
  /** Connected, with the rest of the card open (Manage). */
  let managing = false;
  /** The setup guide's step on show, or null with the guide closed. */
  let guide: number | null = null;
  /** The guide's step changed: its heading takes the focus, so a screen reader reads it next. */
  let moved = false;
  let error = "";

  const act = (run: () => Promise<GmailStatus>) => async () => {
    error = "";
    try {
      status = await run();
    } catch (err) {
      error = cleanError(err);
      status = await api.getGmail();
    }
    if (guide !== null) guide = stepOnStatus(guide, status);
    render();
  };

  const note = (text: string) => h("p", { className: "gmail-note", textContent: text });
  const actions = (...buttons: HTMLElement[]) => h("div", { className: "gmail-actions" }, ...buttons);
  const button = (className: string, text: string, onClick: () => void) => {
    const b = h("button", { className, type: "button", textContent: text });
    b.addEventListener("click", onClick);
    return b;
  };
  const opener = (link: { name: GmailGuideLink; label: string }, className = "secondary guide-open") => {
    const b = button(className, `${link.label} ↗`, () => api.openGmailGuideLink(link.name));
    b.title = "Opens in your browser";
    return b;
  };
  const go = (step: number) => {
    if (step === guide) return;
    guide = step;
    moved = true;
    error = "";
    render();
  };
  const openGuide = (step = 0) => {
    editing = false;
    go(step);
  };
  const closeGuide = () => {
    guide = null;
    error = "";
    render();
    if (manage.hidden) body.querySelector<HTMLElement>("button")?.focus();
    else manage.focus();
  };

  /**
   * The client ID and secret, checked as Google makes them before they are sent (the main process
   * checks again), each mistake said under its own box. `buttons` are the form's actions, Save
   * among them; `saved` runs once the client is saved.
   */
  function form(buttons: (save: HTMLButtonElement) => HTMLElement[], saved: () => void): HTMLElement {
    const field = (label: string, input: HTMLInputElement) => {
      const problem = h("p", { className: "field-error", id: `gmail-${input.name}-error` });
      problem.hidden = true;
      input.setAttribute("aria-describedby", problem.id);
      input.addEventListener("input", () => {
        problem.hidden = true;
        input.removeAttribute("aria-invalid");
      });
      const show = (text: string | null) => {
        problem.textContent = text ?? "";
        problem.hidden = !text;
        if (text) input.setAttribute("aria-invalid", "true");
        else input.removeAttribute("aria-invalid");
        return !text;
      };
      return { el: h("label", { className: "field wide" }, h("span", { textContent: label }), input, problem), show };
    };
    const id = h("input", { name: "clientId", value: status.clientId, placeholder: "Ends in .apps.googleusercontent.com", autocomplete: "off", spellcheck: false });
    const secret = h("input", { name: "clientSecret", type: "password", placeholder: status.clientId ? "Saved" : "Starts with GOCSPX-", autocomplete: "off", spellcheck: false });
    const save = h("button", { className: "primary", type: "submit", textContent: "Save" });
    const idField = field("Client ID", id);
    const secretField = field("Client secret", secret);
    const el = h("form", { className: "gmail-form", noValidate: true }, idField.el, secretField.el, actions(...buttons(save)));
    el.addEventListener("submit", (event) => {
      event.preventDefault();
      const idOk = idField.show(clientIdProblem(id.value));
      // The saved secret is kept for the saved client's ID, as the main process does.
      const secretOk = secretField.show(clientSecretProblem(secret.value, !!status.clientId && id.value.trim() === status.clientId));
      if (!idOk || !secretOk) {
        (idOk ? secret : id).focus();
        return;
      }
      save.disabled = true;
      void act(async () => {
        const next = await api.saveGmailClient(id.value, secret.value);
        saved();
        return next;
      })();
    });
    return el;
  }

  /** Step `index` of the setup guide, with the progress so far and Back and Next. */
  function guideView(index: number): HTMLElement[] {
    const step = GUIDE_STEPS[index]!;
    const total = GUIDE_STEPS.length;
    const progress = h(
      "div",
      { className: "guide-progress" },
      h("span", { className: "guide-count", textContent: `Step ${index + 1} of ${total}` }),
      h("span", { className: "guide-bar" }, ...GUIDE_STEPS.map((_, i) => h("span", { className: i <= index ? "done" : "" }))),
    );
    const bar = progress.querySelector<HTMLElement>(".guide-bar")!;
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-label", "Setup progress");
    bar.setAttribute("aria-valuemin", "1");
    bar.setAttribute("aria-valuemax", String(total));
    bar.setAttribute("aria-valuenow", String(index + 1));
    bar.setAttribute("aria-valuetext", `Step ${index + 1} of ${total}`);
    const title = h("h3", { className: "guide-title", id: "gmail-guide-title", textContent: step.title, tabIndex: -1 });
    const parts: HTMLElement[] = [progress, title, h("p", { className: "guide-intro", textContent: step.intro })];
    if (step.link) parts.push(opener(step.link));
    // Steps to take are numbered; what the first and last screens tell is not.
    const list = step.id === "welcome" || step.id === "done" ? "ul" : "ol";
    if (step.todo.length) parts.push(h(list, { className: "guide-todo" }, ...step.todo.map((text) => h("li", { textContent: text }))));
    if (step.tip) parts.push(h("p", { className: "guide-tip", textContent: step.tip }));

    const close = button("link", "Close", closeGuide);
    const back = button("secondary", "Back", () => go(backStep(index, status)));
    back.disabled = !canGoBack(index, status);
    const next = button("primary", "Next", () => go(nextStep(index, status)));
    next.disabled = !canGoNext(index, status);
    let row: HTMLElement | null = actions(close, back, next);

    if (step.id === "welcome") {
      // Who has a client already goes straight to pasting it.
      next.textContent = "Start";
      parts.push(h("p", { className: "guide-skip" }, button("link", "I already have a client ID and secret", () => go(stepIndex("client")))));
    } else if (step.id === "client") {
      parts.push(form((save) => {
        save.textContent = "Save";
        // Saved before: Next goes on with it, and Save only for a change.
        if (status.clientId) save.className = "secondary";
        return status.clientId ? [close, back, save, next] : [close, back, save];
      }, () => {
        guide = stepIndex("connect");
        moved = true;
      }));
      row = null;
    } else if (step.id === "connect") {
      if (status.connecting) row = actions(button("secondary", "Cancel", () => api.cancelGmailConnect()));
      else if (!status.connected) row = actions(close, back, button("primary", "Connect", act(() => api.connectGmail())));
    } else if (step.id === "done") {
      row = actions(back, button("primary", "Finish", closeGuide));
    }
    if (error) parts.push(h("div", { className: "form-error", role: "alert", textContent: error }));
    if (row) parts.push(row);
    // Under the buttons, so opening it never moves Connect out of sight.
    if (step.id === "connect" || step.id === "done") parts.push(help());
    const view = h("div", { className: "guide" }, ...parts);
    view.setAttribute("role", "group");
    view.setAttribute("aria-labelledby", title.id);
    return [view];
  }

  /** What to do when connecting goes wrong, folded until asked for. */
  function help(): HTMLElement {
    return h(
      "details",
      { className: "guide-help" },
      h("summary", { textContent: "Something not working?" }),
      h(
        "dl",
        {},
        ...GUIDE_TROUBLESHOOTING.flatMap(({ problem, fix, link }) => [
          h("dt", { textContent: problem }),
          h("dd", {}, fix, ...(link ? [" ", opener(link, "link")] : [])),
        ]),
      ),
    );
  }

  function render(): void {
    if (!status.connected) managing = false;
    const state = status.connecting ? "Signing in" : status.connected ? "Connected" : "Not connected";
    pill.textContent = state;
    pill.className = `pill ${status.connecting ? "running" : status.connected ? "submitted" : ""}`;
    const failed = error ? [h("div", { className: "form-error", textContent: error })] : [];
    const edit = button("link", "Edit client", () => { editing = true; error = ""; render(); });
    const folded = status.connected && !status.connecting && !editing && !managing && guide === null && !error;
    card.classList.toggle("folded", folded);
    body.hidden = folded;
    account.hidden = !status.connected || status.connecting;
    account.textContent = status.account ?? "";
    account.title = status.account ?? "";
    manage.hidden = account.hidden || editing || guide !== null;
    manage.textContent = managing ? "Done" : "Manage";
    manage.setAttribute("aria-expanded", String(!folded));
    const guideLink = () => h("p", { className: "guide-skip" }, button("link", "How do I set this up?", () => openGuide()));
    if (guide !== null) {
      body.replaceChildren(...guideView(guide));
      if (moved) body.querySelector<HTMLElement>(".guide-title")?.focus();
    } else if (editing) {
      const cancel = button("secondary", "Cancel", () => { editing = false; error = ""; render(); });
      body.replaceChildren(
        note("Your Google Cloud project's Desktop app client."),
        form((save) => [button("link", "Setup guide", () => openGuide(stepIndex("newClient"))), cancel, save], () => { editing = false; }),
        ...failed,
      );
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
        note("Connect to sign in with Google in your browser, so sign-ups can type the codes they email you. Google asks again every 7 days."),
        actions(edit, button("primary", "Connect", act(() => api.connectGmail()))),
        ...failed,
        guideLink(),
      );
    } else {
      body.replaceChildren(
        note("Sign-ups can type the codes they email you, read from your Gmail. The guide walks you through it in about 10 minutes."),
        actions(button("primary", "Set up", () => openGuide())),
        ...failed,
      );
    }
    moved = false;
  }

  manage.addEventListener("click", () => {
    managing = !managing;
    render();
  });
  api.onGmail((next) => {
    status = next;
    if (guide !== null) {
      const step = stepOnStatus(guide, status);
      moved ||= step !== guide;
      guide = step;
    }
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
      guide = null;
      error = "";
      await refresh();
    },
    // The first-run guide's step: the setup guide from its start, in view.
    openGuide() {
      openGuide();
      card.scrollIntoView({ block: "start", behavior: "smooth" });
    },
  };
}
