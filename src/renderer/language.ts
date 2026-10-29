import { type AppLanguage, isLanguage, LANGUAGES, locale, setLanguage, t, tr, language } from "../shared/i18n";
import { addDesktopCatalogs } from "../shared/locales";
import type { Api } from "../shared/types";

// The sidebar's language, before anything of it is drawn: the first module renderer.ts imports,
// so every string the modules after it make is in it. Changing it reloads the sidebar.
addDesktopCatalogs();
const chosen: unknown = (window as unknown as { api?: Api }).api?.language;
setLanguage(isLanguage(chosen) ? chosen : "en");
document.documentElement.lang = locale();

/** The attributes of index.html a user reads or hears. */
const READ_ATTRIBUTES = ["aria-label", "title", "placeholder"] as const;

/**
 * index.html's own words in the language: each element's text and the attributes it is read by.
 * An element marked translate="no" (the owner's Admin view, the owner's and testers' health check)
 * keeps its English, and what is under it.
 */
export function translatePage(root: Element): void {
  if (language() === "en" || root.getAttribute("translate") === "no") return;
  for (const name of READ_ATTRIBUTES) {
    const value = root.getAttribute(name);
    if (value) root.setAttribute(name, tr(value));
  }
  for (const child of root.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child.nodeValue ?? "";
      const trimmed = text.trim();
      if (trimmed) child.nodeValue = text.replace(trimmed, () => tr(trimmed));
    } else if (child instanceof Element && child.tagName !== "SCRIPT" && child.tagName !== "STYLE") translatePage(child);
  }
}

/**
 * The Language picker, in the sidebar's header and on the sign-in screen: each language in its own
 * words. Choosing one saves it for this computer and reloads the window in it.
 */
export function languagePicker(api: Api, className: string): HTMLSelectElement {
  const select = document.createElement("select");
  select.className = className;
  select.ariaLabel = select.title = t("Language");
  for (const { code, name } of LANGUAGES) {
    const option = document.createElement("option");
    option.value = code;
    option.textContent = name;
    option.lang = code;
    option.selected = code === language();
    select.append(option);
  }
  select.addEventListener("change", () => {
    const next = select.value as AppLanguage;
    select.disabled = true;
    void api.setLanguage(next).then(
      () => location.reload(),
      () => {
        select.disabled = false;
        select.value = language();
      },
    );
  });
  return select;
}
