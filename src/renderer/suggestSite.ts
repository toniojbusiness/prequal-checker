import { t, localize } from "../shared/i18n";
import type { Api, PlanView } from "../shared/types";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/**
 * Suggest a site (docs/api-contract.md, POST /site-requests), from the Sites card: its name, its
 * address and an optional note, sent to OneProfile, whose owner sees them in Admin. Offered while
 * the account may use the app (the backend still checks every request, and holds each account to 5
 * a day); the Sites card's link opens it, as does a search that found nothing, with what was
 * searched for as the name. Nothing of the profile goes with it.
 */
export function initSuggestSite(api: Api, h: H, root: HTMLElement, button: HTMLButtonElement, cleanError: (err: unknown) => string, changed: () => void = () => undefined): { show(plan: PlanView | null): void; open(name?: string): void; available(): boolean } {
  let allowed = false;
  let opened = false;
  let notice: string | null = null;
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;

  function close(): void {
    opened = false;
    root.replaceChildren();
    root.hidden = !notice;
    button.setAttribute("aria-expanded", "false");
    // A domain's hyphens don't break it across lines.
    if (notice) root.append(h("p", { className: "account-notice", role: "status", textContent: notice.replace(/-/g, "\u2011") }));
  }

  function form(name: string): HTMLElement {
    const title = h("input", { name: "suggest-name", type: "text", value: name, autocomplete: "off", maxLength: 80, required: true, placeholder: "Acme Outdoor" });
    const address = h("input", { name: "suggest-url", type: "text", inputMode: "url", autocomplete: "off", spellcheck: false, maxLength: 300, required: true, placeholder: t("acme.com/signup") });
    const note = h("input", { name: "suggest-note", type: "text", autocomplete: "off", maxLength: 300, placeholder: t("What it offers, or anything else") });
    const problem = h("div", { className: "form-error", role: "alert", hidden: true });
    const cancel = h("button", { className: "secondary", type: "button", textContent: t("Cancel") });
    const send = h("button", { className: "primary", type: "submit", textContent: t("Send") });
    const el = h(
      "form",
      { className: "suggest-form", noValidate: true, ariaLabel: t("Suggest a site") },
      h("p", { className: "suggest-title", textContent: t("Suggest a site") }),
      h("label", { className: "field" }, h("span", { textContent: t("Site name") }), title),
      h("label", { className: "field" }, h("span", { textContent: t("Address") }), address),
      h("label", { className: "field" }, h("span", { textContent: t("Note (optional)") }), note),
      h("p", { className: "field-hint", textContent: t("OneProfile's team sees the site, your note and your account's email. Nothing of your profile is sent.") }),
      problem,
      h("div", { className: "banner-actions" }, cancel, send),
    );
    const say = (text: string | null) => {
      problem.hidden = !text;
      problem.textContent = text ?? "";
    };
    cancel.addEventListener("click", () => {
      close();
      button.focus();
    });
    el.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        button.focus();
      }
    });
    el.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!title.value.trim()) {
        say(t("Enter the site's name."));
        title.focus();
        return;
      }
      if (!address.value.trim()) {
        say(t("Enter the site's address, such as acme.com."));
        address.focus();
        return;
      }
      say(null);
      send.disabled = true;
      cancel.disabled = true;
      send.textContent = t("Sending…");
      api.suggestSite(title.value, address.value, note.value).then(
        (text) => {
          notice = localize(text);
          clearTimeout(noticeTimer);
          noticeTimer = setTimeout(() => {
            notice = null;
            if (!opened) close();
          }, 8000);
          close();
          button.focus();
        },
        (err) => {
          send.disabled = false;
          cancel.disabled = false;
          send.textContent = t("Send");
          say(cleanError(err));
        },
      );
    });
    return el;
  }

  function open(name = ""): void {
    if (!allowed) return;
    opened = true;
    notice = null;
    clearTimeout(noticeTimer);
    root.hidden = false;
    root.replaceChildren(form(name));
    button.setAttribute("aria-expanded", "true");
    root.scrollIntoView({ block: "nearest" });
    root.querySelector<HTMLInputElement>(name ? "[name=suggest-url]" : "[name=suggest-name]")?.focus();
  }

  button.addEventListener("click", () => (opened ? close() : open()));
  button.hidden = true;
  root.hidden = true;

  return {
    show(plan) {
      const now = !!plan?.allowed;
      if (now === allowed) return;
      allowed = now;
      button.hidden = !allowed;
      notice = null;
      close();
      changed();
    },
    open,
    available: () => allowed,
  };
}
