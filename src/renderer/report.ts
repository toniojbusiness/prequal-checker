import { t, localize } from "../shared/i18n";
import type { Api, ReportPreview } from "../shared/types";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/** A platform's name, as the dialog says it. */
const PLATFORMS: Record<string, string> = { darwin: "macOS", win32: "Windows", linux: "Linux" };

/** A size in bytes, as "812 B", "4 KB". */
export function sizeOf(bytes: number): string {
  return bytes < 1024 ? t("{size} B", { size: bytes }) : t("{size} KB", { size: Math.max(1, Math.round(bytes / 1024)) });
}

/** How long the note waits, once typing stops, before what is sent is asked for again. */
const TYPING_MS = 250;

/**
 * The Report a problem dialog (src/main/report.ts), from every screen: the sidebar's, the sign-in
 * and account screens', the in-use screen's and the Update required screen's links open it. A
 * modal dialog over everything, Update required too (the site panel is hidden under it, main.ts):
 * an optional note, then exactly what is sent (the app, this computer, the account or none, and
 * each log's last part, scrubbed, to read in full), then Send report, and the reference to quote.
 * The note is all the page gives: the report sent is the one main prepared and showed.
 */
export function initReport(api: Api, h: H, dialog: HTMLDialogElement, cleanError: (err: unknown) => string): { open(from?: HTMLElement | null): void } {
  let opener: HTMLElement | null = null;
  let preview: ReportPreview | null = null;
  /** The note `preview` was made for, and the asks made since. */
  let previewFor: string | null = null;
  let asked = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sending = false;

  const note = h("textarea", { name: "report-note", className: "report-note", rows: 4, maxLength: 2000, placeholder: t("What you were doing, and what you saw") });
  const noteSent = h("p", { className: "field-hint report-note-sent", hidden: true });
  const sent = h("section", { className: "report-sent", ariaLabel: t("What is sent") });
  const problem = h("div", { className: "form-error", role: "alert", hidden: true });
  const cancel = h("button", { className: "secondary", type: "button", textContent: t("Cancel") });
  const send = h("button", { className: "primary", type: "submit", textContent: t("Send report") });
  const kicker = h("p", { className: "session-kicker", textContent: "OneProfile" });
  const form = h(
    "form",
    { className: "session-dialog report-dialog", noValidate: true },
    kicker,
    h("h2", { className: "session-title", id: "report-title", textContent: t("Report a problem") }),
    h("p", { className: "session-text", textContent: t("Say what went wrong. The app's logs go with your note, so we can see what happened.") }),
    h("label", { className: "field" }, h("span", { textContent: t("What happened? (optional)") }), note),
    noteSent,
    sent,
    problem,
    h("div", { className: "account-actions" }, cancel, send),
  );
  dialog.setAttribute("aria-labelledby", "report-title");

  const say = (text: string | null) => {
    problem.hidden = !text;
    problem.textContent = text ?? "";
  };

  /** A row of what is sent: what it is, and its value. */
  const fact = (term: string, value: string, className = "") => [h("dt", { textContent: term }), h("dd", { className, textContent: value })];

  function renderSent(): void {
    if (!preview) {
      sent.replaceChildren(h("h3", { className: "report-sent-title", textContent: t("What is sent") }), h("p", { className: "admin-empty", role: "status", textContent: t("Getting the app's logs…") }));
      send.disabled = true;
      return;
    }
    const { app } = preview;
    kicker.textContent = `OneProfile ${app.version}`;
    const where = [app.os ?? PLATFORMS[app.platform] ?? app.platform, app.arch].filter(Boolean).join(" · ");
    const logs = preview.logs.length
      ? preview.logs.map((log) =>
          h(
            "details",
            { className: "report-log" },
            h("summary", {}, h("span", { className: "report-log-name", textContent: log.name }), h("span", { className: "report-log-size", textContent: log.truncated ? `${sizeOf(log.bytes)} · ${t("its last part")}` : sizeOf(log.bytes) })),
            h("pre", { className: "report-log-text", tabIndex: 0, textContent: log.text || t("(empty)") }),
          ),
        )
      : [h("p", { className: "report-none", textContent: t("No logs yet.") })];
    sent.replaceChildren(
      h("h3", { className: "report-sent-title" }, t("What is sent"), h("span", { className: "report-size", textContent: sizeOf(preview.bytes) })),
      h(
        "dl",
        { className: "report-facts" },
        ...fact(t("App"), [`OneProfile ${app.version}`, app.environment, app.build === "internal" ? t("internal build") : null].filter(Boolean).join(" · ")),
        ...fact(t("Computer"), where || t("Unknown")),
        ...fact(t("Account"), preview.account ?? t("Not signed in: sent with this computer's installation id"), preview.account ? "" : "muted"),
      ),
      h("div", { className: "report-logs" }, ...logs),
      h("p", { className: "field-hint", textContent: t("Before sending, the app takes out your profiles' details, email addresses, codes, long numbers, keys, tokens and link details, as shown here.") }),
    );
    send.disabled = sending;
  }

  /** The note as it goes, under the field, where taking things out changed it. */
  function renderNote(): void {
    const typed = note.value.trim();
    const goes = preview && previewFor === note.value ? (preview.note ?? "") : null;
    const differs = goes !== null && goes !== typed.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
    noteSent.hidden = !differs;
    noteSent.textContent = differs ? t("Sent as: {note}", { note: goes || t("(nothing)") }) : "";
  }

  /** Asks main for the report for the note as it is now. */
  function prepare(): Promise<ReportPreview | null> {
    const mine = ++asked;
    const text = note.value;
    return api.prepareReport(text).then(
      (next) => {
        if (mine !== asked || !dialog.open) return null;
        preview = next;
        previewFor = text;
        renderSent();
        renderNote();
        return next;
      },
      (err) => {
        if (mine !== asked) return null;
        say(cleanError(err));
        return null;
      },
    );
  }

  function close(): void {
    if (sending) return;
    clearTimeout(timer);
    asked++;
    if (dialog.open) dialog.close();
  }

  function done(text: string): void {
    const ok = h("button", { className: "primary", type: "button", textContent: t("Done") });
    ok.addEventListener("click", () => dialog.close());
    dialog.replaceChildren(
      h(
        "div",
        { className: "session-dialog report-dialog", role: "status" },
        kicker,
        h("h2", { className: "session-title", id: "report-title", textContent: t("Report sent") }),
        h("p", { className: "session-text report-thanks", textContent: text }),
        h("div", { className: "account-actions" }, ok),
      ),
    );
    ok.focus();
  }

  note.addEventListener("input", () => {
    clearTimeout(timer);
    noteSent.hidden = true;
    timer = setTimeout(() => void prepare(), TYPING_MS);
  });
  cancel.addEventListener("click", close);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (sending || !preview) return;
    say(null);
    sending = true;
    send.disabled = true;
    cancel.disabled = true;
    note.readOnly = true;
    send.textContent = t("Sending…");
    clearTimeout(timer);
    // A note typed since the last preview is shown, as it goes, before it is sent.
    const ready = previewFor === note.value ? Promise.resolve(preview) : prepare();
    void ready
      .then((shown) => {
        if (!shown) throw new Error(t("The report couldn't be made. Try again."));
        return api.sendReport(shown.id);
      })
      .then(
        (text) => {
          sending = false;
          done(localize(text));
        },
        (err) => {
          sending = false;
          send.disabled = false;
          cancel.disabled = false;
          note.readOnly = false;
          send.textContent = t("Send report");
          say(cleanError(err));
        },
      );
  });
  // Escape closes it, but not while it sends.
  dialog.addEventListener("cancel", (event) => {
    if (sending) event.preventDefault();
  });
  dialog.addEventListener("close", () => {
    clearTimeout(timer);
    asked++;
    api.reportShown(false);
    const back = opener;
    opener = null;
    if (back?.isConnected) back.focus();
  });

  return {
    open(from) {
      if (dialog.open) return;
      opener = from ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      preview = null;
      previewFor = null;
      sending = false;
      note.value = "";
      note.readOnly = false;
      noteSent.hidden = true;
      cancel.disabled = false;
      send.textContent = t("Send report");
      say(null);
      dialog.replaceChildren(form);
      renderSent();
      api.reportShown(true);
      dialog.showModal();
      note.focus();
      void prepare();
    },
  };
}
