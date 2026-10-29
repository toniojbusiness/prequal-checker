import { t, formatDate, formatTime } from "../shared/i18n";
import type { Api, SessionView } from "../shared/types";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** A platform's name, as the screen says it. */
export const platformName = (platform: string) => (platform === "darwin" ? "macOS" : platform === "win32" ? "Windows" : platform === "linux" ? "Linux" : "");

/** A computer's name, for the screen: its own, or its platform's. */
export const computerName = (view: SessionView) => view.heldBy?.label || (view.heldBy?.platform === "darwin" ? t("A Mac") : view.heldBy?.platform === "win32" ? t("A Windows computer") : t("Another computer"));

/** A time, as "9:41 AM" today, or "Oct 12, 9:41 AM" before. */
function clock(iso: string | null): string | null {
  if (!iso || Number.isNaN(Date.parse(iso))) return null;
  const at = new Date(iso);
  const time = formatTime(at);
  return at.toDateString() === new Date().toDateString() ? time : t("{day}, {time}", { day: formatDate(at, { month: "short", day: "numeric" }), time });
}

/** How long ago `iso` was, in words: "just now", "4 min ago", "2 h ago". */
function ago(iso: string | null): string | null {
  if (!iso || Number.isNaN(Date.parse(iso))) return null;
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (minutes < 1) return t("just now");
  if (minutes < 60) return t("{minutes} min ago", { minutes });
  const hours = Math.round(minutes / 60);
  return hours < 48 ? t("{hours} h ago", { hours }) : t("on {when}", { when: clock(iso) ?? "" });
}

/**
 * The "In use on another computer" screen (docs/aws-architecture.md, "Licensing and sharing",
 * measure 3), over the whole window while another computer has the account's session: which
 * computer it is and when it was last seen, or that it took the session over from this one; "Use it
 * here instead", which moves the session here at once, with its refusal in words; Cancel,
 * which closes it (the Account card opens it again); and Report a problem (`report`).
 */
export function initSession(api: Api, h: H, screen: HTMLElement, cleanError: (err: unknown) => string, report: (from: HTMLElement) => void = () => undefined): void {
  let view: SessionView | null = null;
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
      ? (clock(current.heldBy?.since ?? null) ? t("took over at {time}", { time: clock(current.heldBy?.since ?? null)! }) : t("took over just now"))
      : (ago(current.heldBy?.lastSeenAt ?? null) ? t("last seen {when}", { when: ago(current.heldBy?.lastSeenAt ?? null)! }) : t("in use now"));
    const detail = [platform, when].filter(Boolean).join(" · ");
    const name = computerName(current);
    return h("div", { className: "device session-holder" }, h("span", { className: "device-text" }, h("span", { className: "device-name", textContent: name, title: name }), h("span", { className: "device-detail", textContent: detail })));
  }

  const cancel = () => {
    void api.dismissSession().then(show);
  };

  function told(current: SessionView): HTMLElement[] {
    const problem = problemBox(null);
    const go = h("button", { className: "primary", type: "button", textContent: t("Use it here instead") });
    const back = button("secondary", t("Cancel"), cancel);
    go.addEventListener("click", () => {
      go.disabled = true;
      back.disabled = true;
      go.textContent = t("Moving it here…");
      api.takeOverSession().then(
        (next) => show(next),
        (err) => {
          go.disabled = false;
          back.disabled = false;
          go.textContent = t("Use it here instead");
          problem.hidden = false;
          problem.textContent = cleanError(err);
        },
      );
    });
    const words = current.state === "taken-over"
      ? [
          note(t("It took over your session, so runs on this computer stopped after the step they were on.")),
          note(t("If that wasn't you, change your password and remove that computer from your account.")),
        ]
      : [
          note(t("Your account uses OneProfile on one computer at a time.")),
          note(t("Use it here instead, and the other computer stops after the step it's on.")),
        ];
    const help = button("link session-report", t("Report a problem"), () => report(help));
    return [holder(current), ...words, problem, h("div", { className: "account-actions" }, back, go), help];
  }

  function render(): void {
    const current = view;
    const showing = !!current && current.screen && (current.state === "elsewhere" || current.state === "taken-over");
    screen.hidden = !showing;
    // The app behind it takes no clicks, keys or focus while it shows.
    for (const behind of document.querySelectorAll<HTMLElement>(".sidebar, .stage")) behind.inert = showing;
    if (!showing || !current) {
      renderedFor = null;
      return;
    }
    const key = `${current.state}|${current.heldBy?.label ?? ""}|${current.heldBy?.lastSeenAt ?? ""}`;
    // The same view again (a push that changes nothing) is left as it is, a click under way too.
    if (key === renderedFor) return;
    renderedFor = key;
    const title = current.state === "taken-over" ? t("OneProfile moved to another computer") : t("In use on another computer");
    const dialog = h(
      "div",
      { className: "session-dialog", role: "dialog", ariaModal: "true", ariaLabel: title },
      h("p", { className: "session-kicker", textContent: t("OneProfile") }),
      h("h2", { className: "session-title", textContent: title }),
      ...told(current),
    );
    screen.replaceChildren(dialog);
    dialog.querySelector<HTMLButtonElement>(".primary")?.focus();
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
