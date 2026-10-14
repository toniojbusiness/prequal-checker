import type { Api, SessionView } from "../shared/types";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** A platform's name, as the screen says it. */
export const platformName = (platform: string) => (platform === "darwin" ? "macOS" : platform === "win32" ? "Windows" : platform === "linux" ? "Linux" : "");

/** A computer's name, for the screen: its own, or its platform's. */
export const computerName = (view: SessionView) => view.heldBy?.label || (view.heldBy?.platform === "darwin" ? "A Mac" : view.heldBy?.platform === "win32" ? "A Windows computer" : "Another computer");

/** A time, as "9:41 AM" today, or "Oct 12, 9:41 AM" before. */
function clock(iso: string | null): string | null {
  if (!iso || Number.isNaN(Date.parse(iso))) return null;
  const at = new Date(iso);
  const time = at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return at.toDateString() === new Date().toDateString() ? time : `${at.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${time}`;
}

/** How long ago `iso` was, in words: "just now", "4 min ago", "2 h ago". */
function ago(iso: string | null): string | null {
  if (!iso || Number.isNaN(Date.parse(iso))) return null;
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h ago` : `on ${clock(iso)}`;
}

/**
 * The "In use on another computer" screen (docs/aws-architecture.md, "Licensing and sharing",
 * measure 3), over the whole window while another computer has the account's session: which
 * computer it is and when it was last seen, or that it took the session over from this one; "Use it
 * here instead", which emails the account a code and asks for it here, with each refusal in words;
 * and Cancel, which closes it (the Account card opens it again). The code goes to the main process
 * as it is submitted, and is never kept here.
 */
export function initSession(api: Api, h: H, screen: HTMLElement, cleanError: (err: unknown) => string): void {
  let view: SessionView | null = null;
  /** The step the user is on: being told, or entering the emailed code. */
  let step: "told" | "code" = "told";
  let renderedFor: string | null = null;

  const note = (text: string) => h("p", { className: "session-text", textContent: text });
  const button = (className: string, text: string, onClick: () => void) => {
    const b = h("button", { className, type: "button", textContent: text });
    b.addEventListener("click", onClick);
    return b;
  };
  const problemBox = (text: string | null) => h("div", { className: "form-error", role: "alert", hidden: !text, textContent: text ?? "" });

  /** The computer that has the session, as a row like the Account card's list of computers. */
  function holder(current: SessionView): HTMLElement {
    const platform = platformName(current.heldBy?.platform ?? "");
    const when = current.state === "taken-over"
      ? (clock(current.heldBy?.since ?? null) ? `took over at ${clock(current.heldBy?.since ?? null)}` : "took over just now")
      : (ago(current.heldBy?.lastSeenAt ?? null) ? `last seen ${ago(current.heldBy?.lastSeenAt ?? null)}` : "in use now");
    const detail = [platform, when].filter(Boolean).join(" · ");
    const name = computerName(current);
    return h("div", { className: "device session-holder" }, h("span", { className: "device-text" }, h("span", { className: "device-name", textContent: name, title: name }), h("span", { className: "device-detail", textContent: detail })));
  }

  const cancel = () => {
    void api.dismissSession().then(show);
  };

  function told(current: SessionView): HTMLElement[] {
    const problem = problemBox(null);
    const go = h("button", { className: "primary", type: "button", textContent: "Use it here instead" });
    const back = button("secondary", "Cancel", cancel);
    go.addEventListener("click", () => {
      go.disabled = true;
      back.disabled = true;
      go.textContent = "Sending code…";
      api.takeOverSession().then(
        (next) => {
          step = "code";
          show(next);
        },
        (err) => {
          go.disabled = false;
          back.disabled = false;
          go.textContent = "Use it here instead";
          problem.hidden = false;
          problem.textContent = cleanError(err);
        },
      );
    });
    const words = current.state === "taken-over"
      ? [
          note("It took over your session with a code emailed to your account, so runs on this computer stopped after the step they were on."),
          note("If that wasn't you, change your password and remove that computer from your account."),
          note("To use OneProfile here again, we'll email a code to your account's address."),
        ]
      : [
          note("Your account uses OneProfile on one computer at a time."),
          note("To use it here instead, we'll email a code to your account's address. Once you enter it, the other computer stops after the step it's on."),
        ];
    return [holder(current), ...words, problem, h("div", { className: "account-actions" }, back, go)];
  }

  function code(current: SessionView): HTMLElement[] {
    const input = h("input", { name: "code", className: "code-input", inputMode: "numeric", autocomplete: "one-time-code", maxLength: 6, pattern: "[0-9]{6}", placeholder: "6-digit code", required: true });
    const problem = problemBox(null);
    const say = (text: string | null) => {
      problem.hidden = !text;
      problem.textContent = text ?? "";
    };
    const submit = h("button", { className: "primary", type: "submit", textContent: "Use it here" });
    const back = button("secondary", "Cancel", cancel);
    const resend = button("link", "Send a new code", () => {
      resend.disabled = true;
      say(null);
      api.resendSessionCode().then(
        (next) => {
          show(next);
          const notice = screen.querySelector(".session-sent");
          if (notice) notice.textContent = "A new code is on its way.";
        },
        (err) => {
          resend.disabled = false;
          say(cleanError(err));
        },
      );
    });
    const to = current.code?.sentTo ? `We emailed a code to ${current.code.sentTo}.` : "We emailed a code to your account's address.";
    const form = h(
      "form",
      { className: "account-form", noValidate: true },
      holder(current),
      note(`${to} Enter it to use OneProfile on this computer. The other computer stops after the step it's on.`),
      h("label", { className: "field wide" }, h("span", { textContent: "Code" }), input),
      h("p", { className: "account-resend" }, resend),
      h("p", { className: "session-sent account-line", role: "status" }),
      problem,
      h("div", { className: "account-actions" }, back, submit),
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const digits = input.value.trim();
      if (!/^\d{6}$/.test(digits)) return say("Enter the 6-digit code from the email.");
      say(null);
      submit.disabled = true;
      back.disabled = true;
      submit.textContent = "Checking…";
      api.confirmSession(digits).then(show, (err) => {
        submit.disabled = false;
        back.disabled = false;
        submit.textContent = "Use it here";
        say(cleanError(err));
        input.select();
      });
    });
    queueMicrotask(() => input.focus());
    return [form];
  }

  function render(): void {
    const current = view;
    const showing = !!current && current.screen && (current.state === "elsewhere" || current.state === "taken-over");
    screen.hidden = !showing;
    // The app behind it takes no clicks, keys or focus while it shows.
    for (const behind of document.querySelectorAll<HTMLElement>(".sidebar, .stage")) behind.inert = showing;
    if (!showing || !current) {
      renderedFor = null;
      step = "told";
      return;
    }
    // A code still open shows its step, however the screen was opened again.
    const open = !!current.code?.expiresAt && Date.parse(current.code.expiresAt) > Date.now();
    if (step === "code" && !current.code) step = "told";
    if (open && step === "told" && renderedFor === null) step = "code";
    const key = `${current.state}|${step}|${current.code?.expiresAt ?? ""}|${current.heldBy?.label ?? ""}|${current.heldBy?.lastSeenAt ?? ""}`;
    // The same view again (a push that changes nothing) keeps what the user typed.
    if (key === renderedFor) return;
    renderedFor = key;
    const title = current.state === "taken-over" ? "OneProfile moved to another computer" : "In use on another computer";
    const dialog = h(
      "div",
      { className: "session-dialog", role: "dialog", ariaModal: "true", ariaLabel: title },
      h("p", { className: "session-kicker", textContent: "OneProfile" }),
      h("h2", { className: "session-title", textContent: title }),
      ...(step === "code" ? code(current) : told(current)),
    );
    screen.replaceChildren(dialog);
    if (step === "told") dialog.querySelector<HTMLButtonElement>(".primary")?.focus();
  }

  function show(next: SessionView): void {
    view = next;
    render();
  }

  screen.addEventListener("keydown", (event) => {
    if (event.key === "Escape") cancel();
  });
  api.onSession(show);
  void api.getSession().then(show, () => undefined);
}
