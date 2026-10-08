import type { Cdp } from "./cdp";

export interface FieldDump {
  url: string;
  title: string;
  fields: Array<Record<string, unknown>>;
  buttons: string[];
  text: string;
}

/** Captures the visible form controls on the current page, for writing a site adapter. */
export function dumpForm(cdp: Cdp): Promise<FieldDump> {
  return cdp.evaluate<FieldDump>(`(() => {
    const visible = el => el.getClientRects().length > 0;
    const labelOf = el => {
      const byFor = el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      const byAria = el.getAttribute("aria-labelledby")?.split(" ").map(id => document.getElementById(id)?.innerText).join(" ");
      return (byFor?.innerText || el.getAttribute("aria-label") || byAria || el.closest("label")?.innerText || "").trim();
    };
    const fields = [...document.querySelectorAll("input, select, textarea")]
      .filter(el => el.type !== "hidden" && visible(el))
      .map(el => ({
        tag: el.tagName.toLowerCase(),
        type: el.type,
        id: el.id || undefined,
        name: el.name || undefined,
        label: labelOf(el) || undefined,
        autocomplete: el.getAttribute("autocomplete") || undefined,
        placeholder: el.placeholder || undefined,
        dataTestId: el.dataset.testid || el.dataset.testId || undefined,
        required: el.required || el.getAttribute("aria-required") === "true" || undefined,
        options: el.tagName === "SELECT" ? [...el.options].slice(0, 15).map(o => o.value + "=" + o.text.trim()) : undefined,
      }));
    const buttons = [...document.querySelectorAll("button, [role=button], input[type=submit]")]
      .filter(visible)
      .map(el => (el.innerText || el.value || el.getAttribute("aria-label") || "").trim().replace(/\\s+/g, " "))
      .filter(Boolean);
    return { url: location.href, title: document.title, fields, buttons, text: document.body.innerText.slice(0, 6000) };
  })()`);
}
