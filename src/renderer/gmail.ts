import { clientIdProblem, clientSecretProblem, NO_GMAIL, type GmailGuideLink } from "../shared/gmailClient";
import { t, tf, localize, tr } from "../shared/i18n";
import type { Api, GmailProfile, GmailStatus } from "../shared/types";
import { backStep, canGoBack, canGoNext, GUIDE_STEPS, GUIDE_TROUBLESHOOTING, nextStep, stepIndex, stepOnStatus } from "./gmailGuide";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/**
 * The Gmail card: the user's own Google OAuth client (ID and secret, saved encrypted), Connect,
 * Disconnect, and whether Gmail is connected. Its setup guide walks through making the client one
 * step at a time (gmailGuide.ts), ending in the same form and Connect. Once connected it folds to
 * one row, its account and Manage, which opens the rest. It says, unfolded, where the Gmail
 * connected isn't the address the profile signs up with, and where Google ended the connection
 * (Reconnect Gmail); with several profiles, it lists each one's Gmail, Connect by those that need it.
 */
export function initGmail(api: Api, h: H, card: HTMLElement, cleanError: (err: unknown) => string): { refresh(): Promise<void>; reload(): Promise<void>; openGuide(): void; openConnect(): void } {
  const pill = card.querySelector<HTMLElement>("#gmail-state")!;
  const body = card.querySelector<HTMLElement>("#gmail-body")!;
  const account = card.querySelector<HTMLElement>("#gmail-account")!;
  const manage = card.querySelector<HTMLButtonElement>("#gmail-manage")!;
  const list = card.querySelector<HTMLElement>("#gmail-profiles")!;
  let status: GmailStatus = NO_GMAIL;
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
  /** What needs the user about the profile's Gmail, in the warning colour. */
  const warn = (...children: Array<Node | string>) => h("div", { className: "gmail-warn", role: "status" }, ...children);
  const strong = (text: string) => h("strong", { textContent: text });
  const actions = (...buttons: HTMLElement[]) => h("div", { className: "gmail-actions" }, ...buttons);
  const button = (className: string, text: string, onClick: () => void) => {
    const b = h("button", { className, type: "button", textContent: text });
    b.addEventListener("click", onClick);
    return b;
  };
  const opener = (link: { name: GmailGuideLink; label: string }, className = "secondary guide-open") => {
    const b = button(className, `${tr(link.label)} ↗`, () => api.openGmailGuideLink(link.name));
    b.title = t("Opens in your browser");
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
    const id = h("input", { name: "clientId", value: status.clientId, placeholder: t("Ends in .apps.googleusercontent.com"), autocomplete: "off", spellcheck: false });
    const secret = h("input", { name: "clientSecret", type: "password", placeholder: status.clientId ? t("Saved") : t("Starts with GOCSPX-"), autocomplete: "off", spellcheck: false });
    const save = h("button", { className: "primary", type: "submit", textContent: t("Save") });
    const idField = field(t("Client ID"), id);
    const secretField = field(t("Client secret"), secret);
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
      h("span", { className: "guide-count", textContent: t("Step {step} of {total}", { step: index + 1, total }) }),
      h("span", { className: "guide-bar" }, ...GUIDE_STEPS.map((_, i) => h("span", { className: i <= index ? "done" : "" }))),
    );
    const bar = progress.querySelector<HTMLElement>(".guide-bar")!;
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-label", t("Setup progress"));
    bar.setAttribute("aria-valuemin", "1");
    bar.setAttribute("aria-valuemax", String(total));
    bar.setAttribute("aria-valuenow", String(index + 1));
    bar.setAttribute("aria-valuetext", t("Step {step} of {total}", { step: index + 1, total }));
    const title = h("h3", { className: "guide-title", id: "gmail-guide-title", textContent: tr(step.title), tabIndex: -1 });
    const parts: HTMLElement[] = [progress, title, h("p", { className: "guide-intro", textContent: tr(step.intro) })];
    if (step.id === "connect" && status.address) parts.push(h("p", { className: "guide-addresses" }, ...tf<Node>("This profile signs up as {address}: choose that Gmail.", { address: h("strong", { textContent: status.address }) })));
    if (step.link) parts.push(opener(step.link));
    // Steps to take are numbered; what the first and last screens tell is not.
    const kind = step.id === "welcome" || step.id === "done" ? "ul" : "ol";
    if (step.todo.length) parts.push(h(kind, { className: "guide-todo" }, ...step.todo.map((text) => h("li", { textContent: tr(text) }))));
    // The addresses to add, as the profiles have them.
    const addresses = [...new Set((status.profiles.length ? status.profiles : [status]).map((p) => p.address).filter(Boolean))];
    if (step.id === "testUsers" && addresses.length) {
      parts.push(h("div", { className: "guide-addresses" }, h("p", { textContent: addresses.length === 1 ? t("Your profile's address:") : t("Your profiles' addresses:") }), h("ul", {}, ...addresses.map((a) => h("li", { textContent: a })))));
    }
    if (step.tip) parts.push(h("p", { className: "guide-tip", textContent: tr(step.tip) }));

    const close = button("link", t("Close"), closeGuide);
    const back = button("secondary", t("Back"), () => go(backStep(index, status)));
    back.disabled = !canGoBack(index, status);
    const next = button("primary", t("Next"), () => go(nextStep(index, status)));
    next.disabled = !canGoNext(index, status);
    let row: HTMLElement | null = actions(close, back, next);

    if (step.id === "welcome") {
      // Who has a client already goes straight to pasting it.
      next.textContent = t("Start");
      parts.push(h("p", { className: "guide-skip" }, button("link", t("I already have a client ID and secret"), () => go(stepIndex("client")))));
    } else if (step.id === "client") {
      parts.push(form((save) => {
        save.textContent = t("Save");
        // Saved before: Next goes on with it, and Save only for a change.
        if (status.clientId) save.className = "secondary";
        return status.clientId ? [close, back, save, next] : [close, back, save];
      }, () => {
        guide = stepIndex("connect");
        moved = true;
      }));
      row = null;
    } else if (step.id === "connect") {
      if (status.connecting) row = actions(button("secondary", t("Cancel"), () => api.cancelGmailConnect()));
      else if (!status.connected) row = actions(close, back, button("primary", t("Connect"), act(() => api.connectGmail())));
      else if (status.mismatch) {
        parts.push(warn(...tf<Node>("Connected to {account}, but this profile signs up with another address. Its codes don't arrive there.", { account: strong(status.account ?? "") })));
        row = actions(button("link", t("Its mail forwards here"), act(() => api.gmailForwards())), button("primary", t("Connect another"), act(() => api.connectGmail())));
      }
    } else if (step.id === "done") {
      row = actions(back, button("primary", t("Finish"), closeGuide));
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
      h("summary", { textContent: t("Something not working?") }),
      h(
        "dl",
        {},
        ...GUIDE_TROUBLESHOOTING.flatMap(({ problem, fix, link }) => [
          h("dt", { textContent: tr(problem) }),
          h("dd", {}, tr(fix), ...(link ? [" ", opener(link, "link")] : [])),
        ]),
      ),
    );
  }

  /** Where Google says “Access blocked” while signing in: what that means and where to mend it. */
  const blockedHelp = () => h("p", { className: "gmail-note" }, `${t("Google says “Access blocked”? That Gmail isn't a test user of your app yet. Add it on the Audience page, then Cancel and Connect again.")} `, opener({ name: "testUsers", label: t("Open the Audience page") }, "link"));

  /** Each profile's Gmail, with several: its name and what it needs doing, over the Gmail it reads or why it reads none. */
  function profilesList(): HTMLElement[] {
    // Once an app is saved: before then, none can connect.
    if (status.profiles.length < 2 || !status.clientId) return [];
    const row = (p: GmailProfile) => {
      const state = p.connecting ? t("Signing in…")
        : p.mismatch ? t("Reads {account}, but signs up as {address}, a different inbox.", { account: p.account ?? "", address: p.address })
        : p.connected ? p.account ?? t("Connected")
        : p.ended ? (p.account ? t("Google ended its connection to {account}.", { account: p.account }) : t("Google ended its connection."))
        : t("Not connected");
      const name = h("span", { className: "gmail-profile-name" }, p.name, ...(p.inUse ? [h("span", { className: "ov-in-use", textContent: t("in use") })] : []));
      const top = h("div", { className: "gmail-profile-top" }, name);
      // The profile in use's is the card's own buttons.
      const label = p.ended ? t("Reconnect") : p.mismatch ? t("Connect another") : !p.connected ? t("Connect") : "";
      if (!p.inUse && label && !status.connecting) {
        const b = button("link", label, act(() => api.connectGmail(p.id)));
        b.setAttribute("aria-label", t("{action} Gmail for {profile}", { action: label, profile: p.name }));
        top.append(b);
      }
      const needs = p.mismatch || p.ended || (!p.connected && !p.connecting);
      return h("li", { className: "gmail-profile" }, top, h("span", { className: `gmail-profile-state${needs ? " needs" : ""}`, textContent: state }));
    };
    return [h("h3", { className: "gmail-profiles-title", textContent: t("Each profile's Gmail") }), h("ul", { className: "gmail-profile-list" }, ...status.profiles.map(row))];
  }

  function render(): void {
    if (!status.connected) managing = false;
    const problem = status.ended || status.mismatch;
    const state = status.connecting ? t("Signing in") : status.ended ? t("Reconnect") : status.mismatch ? t("Check Gmail") : status.connected ? t("Connected") : t("Not connected");
    pill.textContent = state;
    pill.className = `pill ${status.connecting ? "running" : problem ? "needs-user" : status.connected ? "submitted" : ""}`;
    const failed = error ? [h("div", { className: "form-error", textContent: localize(error) })] : [];
    const edit = button("link", t("Edit client"), () => { editing = true; error = ""; render(); });
    const folded = status.connected && !status.mismatch && !status.connecting && !editing && !managing && guide === null && !error;
    card.classList.toggle("folded", folded);
    body.hidden = folded;
    account.hidden = !status.connected || status.connecting;
    account.textContent = status.account ?? "";
    account.title = status.account ?? "";
    manage.hidden = account.hidden || editing || guide !== null || status.mismatch;
    manage.textContent = managing ? t("Done") : t("Manage");
    manage.setAttribute("aria-expanded", String(!folded));
    // Hidden while the guide or the client's form has the card.
    list.replaceChildren(...(guide === null && !editing ? profilesList() : []));
    list.hidden = !list.childElementCount;
    const guideLink = () => h("p", { className: "guide-skip" }, button("link", t("How do I set this up?"), () => openGuide()));
    if (guide !== null) {
      body.replaceChildren(...guideView(guide));
      if (moved) body.querySelector<HTMLElement>(".guide-title")?.focus();
    } else if (editing) {
      const cancel = button("secondary", t("Cancel"), () => { editing = false; error = ""; render(); });
      body.replaceChildren(
        note(t("Your Google Cloud project's Desktop app client.")),
        form((save) => [button("link", t("Setup guide"), () => openGuide(stepIndex("newClient"))), cancel, save], () => { editing = false; }),
        ...failed,
      );
    } else if (status.connecting) {
      const other = status.profiles.find((p) => p.connecting && !p.inUse);
      body.replaceChildren(
        note(other ? t("Finish signing in with Google in your browser, for {profile}.", { profile: other.name }) : t("Finish signing in with Google in your browser.")),
        blockedHelp(),
        actions(button("secondary", t("Cancel"), () => api.cancelGmailConnect())),
        ...failed,
      );
    } else if (status.ended) {
      body.replaceChildren(
        warn(...(status.account
          ? tf<Node>("Google ended this profile's Gmail connection to {account}. It does that 7 days after connecting, for an app in testing mode. Reconnect to read codes again.", { account: strong(status.account) })
          : [t("Google ended this profile's Gmail connection. It does that 7 days after connecting, for an app in testing mode. Reconnect to read codes again.")])),
        actions(edit, button("primary", t("Reconnect Gmail"), act(() => api.connectGmail()))),
        ...failed,
      );
    } else if (status.mismatch) {
      body.replaceChildren(
        warn(...tf<Node>("This profile signs up as {address}, but its Gmail is {account}. Sites send codes to the address it signs up with, so they don't arrive here.", { address: strong(status.address), account: strong(status.account ?? "") })),
        actions(button("link", t("Its mail forwards here"), act(() => api.gmailForwards())), button("primary", t("Connect another"), act(() => api.connectGmail()))),
        ...failed,
      );
    } else if (status.connected) {
      body.replaceChildren(
        note(t("Connected as {account}, read-only. A run reads only the site's own email from the last few minutes, to find its code or link.", { account: status.account ?? t("your Google account") })),
        actions(edit, button("secondary", t("Disconnect"), act(() => api.disconnectGmail()))),
        ...failed,
      );
    } else if (status.clientId) {
      body.replaceChildren(
        note(status.address
          ? t("Connect this profile's Gmail, {address} so sign-ups can type the codes they email it. First add it as a test user of your app. Google asks you to connect again every 7 days.", { address: status.address })
          : t("Connect this profile's Gmail so sign-ups can type the codes they email it. First add it as a test user of your app. Google asks you to connect again every 7 days.")),
        actions(edit, button("primary", t("Connect"), act(() => api.connectGmail()))),
        ...failed,
        guideLink(),
      );
    } else {
      body.replaceChildren(
        note(t("Connect Gmail so sign-ups can type the codes sites email you. The guide takes about 10 minutes.")),
        actions(button("primary", t("Set up"), () => openGuide())),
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
    // The profiles changed (one added, renamed or deleted): the list follows, the card as it was.
    reload: refresh,
    // The first-run guide's step: the setup guide from its start, in view.
    openGuide() {
      openGuide();
      card.scrollIntoView({ block: "start", behavior: "smooth" });
    },
    // Welcome offers' way to connect: the card as it is, with its Connect, or the setup guide where no client is saved yet.
    openConnect() {
      if (!status.clientId && guide === null) openGuide();
      card.scrollIntoView({ block: "start", behavior: "smooth" });
      body.querySelector<HTMLElement>("button.primary")?.focus({ preventScroll: true });
    },
  };
}
