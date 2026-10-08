import type { Profile } from "../../shared/types";
import type { Cdp } from "../cdp";
import { handOffIfBlocked } from "./guards";
import { plan, type Answer, type Control, type FieldInfo } from "./questions";
import type { AdapterContext } from "./types";

export interface StepRules {
  /** Buttons that move to the next step. Keep these narrow: anything else is never clicked. */
  next: RegExp;
  /** Buttons that skip an optional step with nothing to fill. */
  skip?: RegExp;
  /**
   * Page text that means this step is the final consent/submit step. When it
   * appears the run fills the page and stops, so the user always submits.
   */
  finalStep: RegExp;
  /** Page text that means offers or results are showing. The run stops without touching the page. */
  resultsPage?: RegExp;
  maxSteps?: number;
}

export type FillOutcome = "final-step" | "results-page" | "unrecognized-page";

const DEFAULT_RESULTS_PAGE = /congratulations|you('| a)re (pre-?)?approved|you('| a)re pre-?qualified|your offers? (is|are) (ready|below|here)|(choose|select) (a|your) card/i;

export interface PageField extends FieldInfo {
  pqId: string;
  /** Element to click for radios and checkboxes (the label when the input itself is hidden). */
  clickId: string;
  /** Radio group key; empty for other controls. */
  group: string;
  name: string;
  combobox: boolean;
  value: string;
  checked: boolean;
  required: boolean;
  options: Array<{ value: string; text: string }>;
}

export interface PageScan {
  url: string;
  fields: PageField[];
  buttons: Array<{ pqId: string; text: string }>;
  text: string;
  signature: string;
}

/** A page's structure without any values, for turning real pages into test fixtures. */
export interface PageShape {
  page: number;
  url: string;
  fields: Array<{
    control: Control;
    inputType: string;
    label: string;
    question: string;
    name: string;
    required: boolean;
    combobox: boolean;
    options?: string[];
    matched: string | null;
  }>;
  buttons: string[];
}

/**
 * Page-side scan: tags each visible control with data-pq-id so it can be
 * addressed, and describes it. Handles native inputs, inputs hidden behind
 * styled labels, and ARIA radio/checkbox widgets.
 */
const SCAN = `(() => {
  const textOf = el => (el && el.innerText || "").trim().replace(/\\s+/g, " ");
  const shown = el => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const byIds = ids => (ids || "").split(/\\s+/).filter(Boolean).map(id => textOf(document.getElementById(id))).join(" ");
  const tag = el => (el.dataset.pqId ??= "pq" + Math.random().toString(36).slice(2, 10));
  const isNative = el => el.matches("input, select, textarea");
  const labelEl = el => (el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]')) || el.closest("label");
  const labelOf = el => {
    const parts = [isNative(el) ? "" : textOf(el), textOf(labelEl(el)), el.getAttribute("aria-label") || "", byIds(el.getAttribute("aria-labelledby"))];
    return [...new Set(parts.filter(Boolean))].join(" ").trim();
  };
  const controlOf = el => {
    const role = el.getAttribute("role");
    if (el.tagName === "SELECT") return "select";
    if (el.type === "radio" || role === "radio") return "radio";
    if (el.type === "checkbox" || role === "checkbox" || role === "switch") return "checkbox";
    return "text";
  };
  const skipTypes = ["hidden", "submit", "button", "reset", "image", "file"];
  const all = [...document.querySelectorAll("input, select, textarea, [role=radio], [role=checkbox], [role=switch]")]
    .filter(el => !skipTypes.includes(el.type) && !el.disabled && el.getAttribute("aria-disabled") !== "true")
    // An ARIA widget wrapping a native input is the same control.
    .filter(el => isNative(el) || !el.querySelector("input"));

  const fields = [];
  for (const el of all) {
    const control = controlOf(el);
    const label = labelEl(el);
    const toggle = control === "radio" || control === "checkbox";
    if (!shown(el) && !(toggle && shown(label))) continue;
    const r = el.getBoundingClientRect();
    const clickEl = toggle && (r.width < 8 || r.height < 8 || !shown(el)) && shown(label) ? label : el;
    const groupEl = el.closest("[role=radiogroup]");
    fields.push({
      el, pqId: tag(el), clickId: tag(clickEl), control,
      inputType: (el.type || "").toLowerCase(),
      label: labelOf(el),
      group: control !== "radio" ? "" : (isNative(el) && el.name) ? "name:" + el.name : "grp:" + tag(groupEl || el.parentElement),
      name: el.name || el.id || "",
      combobox: el.getAttribute("role") === "combobox" || el.hasAttribute("aria-autocomplete") || el.hasAttribute("list"),
      value: isNative(el) && !toggle ? el.value : "",
      checked: el.checked === true || el.getAttribute("aria-checked") === "true",
      required: el.required || el.getAttribute("aria-required") === "true" || !!el.closest("[aria-required=true]"),
      options: el.tagName === "SELECT" ? [...el.options].map(o => ({ value: o.value, text: o.text.trim() })) : [],
    });
  }

  // A radio group's question: its legend or group label, else the nearest
  // surrounding text that says more than the option labels themselves.
  const questionOf = members => {
    const first = members[0].el;
    const legend = first.closest("fieldset")?.querySelector("legend");
    if (legend) return textOf(legend);
    const groupEl = first.closest("[role=radiogroup]");
    const groupLabel = groupEl && (groupEl.getAttribute("aria-label") || byIds(groupEl.getAttribute("aria-labelledby")));
    if (groupLabel) return groupLabel;
    let box = first.parentElement;
    while (box && !members.every(m => box.contains(m.el))) box = box.parentElement;
    const optionText = members.map(m => m.label).join(" ");
    for (let i = 0; box && i < 5; i++, box = box.parentElement) {
      const t = textOf(box);
      if (t.length - optionText.length > 3) return t.slice(0, 400);
    }
    return "";
  };
  const groups = new Map();
  for (const f of fields) if (f.group) groups.set(f.group, [...(groups.get(f.group) || []), f]);
  for (const f of fields) {
    f.question = f.group ? questionOf(groups.get(f.group)) : textOf(f.el.closest("fieldset")?.querySelector("legend"));
    f.haystack = [f.label, f.question, f.name, f.el.id, f.el.getAttribute("autocomplete"), f.el.placeholder]
      .filter(Boolean).join(" | ").toLowerCase();
  }
  // Only after every group's question is known: questionOf reads members' elements.
  for (const f of fields) delete f.el;

  const buttons = [...document.querySelectorAll("button, [role=button], input[type=submit], input[type=button]")]
    .filter(el => shown(el) && !el.disabled && el.getAttribute("aria-disabled") !== "true")
    .map(el => ({ pqId: tag(el), text: (textOf(el) || el.value || el.getAttribute("aria-label") || "").trim() }));
  const signature = location.pathname + "#" + fields.map(f => f.control + ":" + f.haystack).join("||");
  return { url: location.origin + location.pathname, fields, buttons, text: document.body.innerText, signature };
})()`;

export function scanPage(cdp: Cdp): Promise<PageScan> {
  return cdp.evaluate<PageScan>(SCAN);
}

/**
 * Waits for the page to change after clicking Next, then for it to finish
 * rendering (its fields unchanged across consecutive checks). False if it stays put.
 */
async function waitForNewPage(cdp: Cdp, signature: string, timeoutMs = 15_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  let last = signature;
  let stableFor = 0;
  while (Date.now() < deadline) {
    await cdp.sleep(250);
    const current = (await scanPage(cdp)).signature;
    stableFor = current === last ? stableFor + 1 : 0;
    last = current;
    if (current !== signature && stableFor >= 2) return true;
  }
  return last !== signature;
}

const sel = (pqId: string) => `[data-pq-id="${pqId}"]`;
const digits = (s: string) => s.replace(/\D/g, "");
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** True when the field already holds what we would type (sites reformat, so compare loosely). */
function alreadyFilled(value: string, want: string): boolean {
  if (!value) return want === "";
  if (/\d/.test(want) && !/[a-z]/i.test(want)) return digits(value) === digits(want);
  // Lookup fields expand what was typed ("1 Main St" becomes "1 Main St, Seattle, WA 98101").
  return value.trim().toLowerCase().startsWith(want.trim().toLowerCase());
}

function isChecked(cdp: Cdp, pqId: string): Promise<boolean> {
  return cdp.evaluate<boolean>(`(el => el.checked === true || el.getAttribute("aria-checked") === "true")(document.querySelector(${JSON.stringify(sel(pqId))}))`);
}

function readValue(cdp: Cdp, pqId: string): Promise<string> {
  return cdp.evaluate<string>(`document.querySelector(${JSON.stringify(sel(pqId))}).value`);
}

async function applyAnswer(cdp: Cdp, field: PageField, all: PageField[], answer: Answer): Promise<boolean> {
  switch (answer.kind) {
    case "leave":
      return true;
    case "check":
      if (field.control !== "checkbox") return false;
      if (!field.checked) await cdp.click(sel(field.clickId));
      return isChecked(cdp, field.pqId);
    case "text": {
      if (field.control === "select") {
        const want = answer.text.toLowerCase();
        const option = field.options.find((o) => o.value.toLowerCase() === want || o.text.toLowerCase() === want);
        if (!option) return false;
        if (field.value !== option.value) await cdp.select(sel(field.pqId), option.value);
        return true;
      }
      if (field.control !== "text") return false;
      if (alreadyFilled(field.value, answer.text)) return true;
      if (field.combobox) return pickSuggestion(cdp, field, answer.text, answer.pick ?? []);
      await cdp.fill(sel(field.pqId), answer.text);
      return alreadyFilled(await readValue(cdp, field.pqId), answer.text);
    }
    case "choice": {
      if (field.control === "select") {
        const option = field.options.find((o) => o.value !== "" && (answer.option.test(o.text) || answer.option.test(o.value)));
        if (!option) return false;
        if (field.value !== option.value) await cdp.select(sel(field.pqId), option.value);
        return true;
      }
      if (field.control !== "radio") return false;
      const target = all.find((f) => f.group === field.group && answer.option.test(f.label.trim()));
      if (!target) return false;
      if (!target.checked) await cdp.click(sel(target.clickId));
      return isChecked(cdp, target.pqId);
    }
  }
}

/** Types into a lookup field and picks the suggestion ranked first by `pick`, if a list appears. */
async function pickSuggestion(cdp: Cdp, field: PageField, text: string, pick: RegExp[]): Promise<boolean> {
  await cdp.fill(sel(field.pqId), text, { blur: false });
  const option = '[role="option"]';
  try {
    await cdp.waitFor(option, 4000);
  } catch {
    return alreadyFilled(await readValue(cdp, field.pqId), text); // no list: free text after all
  }
  const texts = await cdp.evaluate<string[]>(
    `[...document.querySelectorAll(${JSON.stringify(option)})].filter(el => el.getClientRects().length > 0).map(el => el.innerText.trim())`,
  );
  for (const re of pick) {
    const index = texts.findIndex((t) => re.test(t));
    if (index !== -1) {
      await cdp.clickNth(option, index);
      return (await readValue(cdp, field.pqId)) !== "";
    }
  }
  return false; // never guess between suggestions
}

function fieldName(field: PageField): string {
  return (field.control === "radio" ? field.question : field.label) || field.name || "an unlabeled field";
}

/** Profile fields that identify the person; the multiple-choice answers do not. */
export const PERSONAL_FIELDS = [
  "firstName", "lastName", "dateOfBirth", "ssn", "email", "phone", "addressLine1", "addressLine2",
  "city", "zip", "annualIncome", "monthlyHousingPayment", "occupation",
] as const satisfies ReadonlyArray<keyof Profile>;

/** Replaces the profile's personal values in recorded text, so page shapes never hold them. */
export function redactor(profile: Profile): (s: string) => string {
  const secrets = PERSONAL_FIELDS.map((key) => [key, String(profile[key])] as const)
    .filter(([, value]) => value.length >= 3)
    .sort((a, b) => b[1].length - a[1].length)
    .map(([key, value]) => [key, new RegExp(escapeRegExp(value), "gi")] as const);
  return (s) => secrets.reduce((out, [key, re]) => out.replace(re, `<${key}>`), s);
}

/**
 * Walks a multi-step form: answers recognised questions from the profile,
 * hands unknown required ones to the user, and clicks only `rules.next`
 * buttons. Stops without submitting on the final consent step, on results or
 * offer pages, and on any page where it recognises nothing.
 */
export async function fillSteps(ctx: AdapterContext, rules: StepRules): Promise<FillOutcome> {
  const resultsPage = rules.resultsPage ?? DEFAULT_RESULTS_PAGE;
  const redact = redactor(ctx.profile);
  let page = 1;
  /** The page the user last worked on during a hand-off: it may be advanced even if nothing was recognised. */
  let handedOff: string | null = null;

  // Each pass either advances a page or waits on the user, so bound passes rather than pages.
  for (let pass = 1; pass <= (rules.maxSteps ?? 15) * 2; pass++) {
    await handOffIfBlocked(ctx);
    const scan = await scanPage(ctx.cdp);
    if (resultsPage.test(scan.text)) {
      ctx.log(`Page ${page}: results are showing, stopping here`);
      return "results-page";
    }
    const final = rules.finalStep.test(scan.text);

    const unknown: string[] = [];
    const shape: PageShape = { page, url: scan.url, fields: [], buttons: scan.buttons.map((b) => redact(b.text)) };
    let recognised = 0;
    let filled = 0;
    const seenGroups = new Set<string>();
    for (const field of scan.fields) {
      const members = field.group ? scan.fields.filter((f) => f.group === field.group) : [field];
      if (field.group) {
        if (seenGroups.has(field.group)) continue;
        seenGroups.add(field.group);
      }
      const answered = field.group ? members.some((f) => f.checked) : field.control === "checkbox" ? field.checked : field.value !== "";
      const { question, answer } = plan(field, ctx.profile);
      shape.fields.push({
        control: field.control,
        inputType: field.inputType,
        label: redact(members.map((f) => f.label).join(" / ")),
        question: redact(field.question),
        name: field.name,
        required: field.required,
        combobox: field.combobox,
        options: field.control === "select" ? field.options.map((o) => o.text) : undefined,
        matched: question,
      });
      if (!question || !answer) {
        if (field.required && !answered) unknown.push(fieldName(field));
        continue;
      }
      if (answer.kind === "leave") continue;
      recognised++;
      if (await applyAnswer(ctx.cdp, field, scan.fields, answer)) filled++;
      else if (field.required || !answered) unknown.push(fieldName(field));
    }
    ctx.recordPage?.(shape);
    ctx.log(`Page ${page}: filled ${filled} of ${recognised} recognised question${recognised === 1 ? "" : "s"}`);

    if (final) {
      if (unknown.length) await ctx.handOff(`Please fill: ${unknown.join(", ")}. Then click Continue.`);
      return "final-step";
    }
    if (unknown.length) {
      await ctx.handOff(`Please fill: ${unknown.join(", ")}. Then click Continue.`);
      handedOff = scan.signature;
      continue; // rescan: the user may also have moved to the next page
    }

    let advance = scan.buttons.find((b) => rules.next.test(b.text));
    if (recognised === 0 && handedOff !== scan.signature) {
      const skip = rules.skip && scan.buttons.find((b) => rules.skip!.test(b.text));
      if (!skip) {
        // Nothing here is a question we know, so this is not a form step we should move past.
        ctx.log(`Page ${page}: nothing recognised, stopping here`);
        return "unrecognized-page";
      }
      advance = skip;
    }
    if (!advance) {
      await ctx.handOff("I can't find a Next button on this page. Move to the next page yourself, then click Continue.");
      handedOff = scan.signature;
      continue;
    }
    await ctx.cdp.click(sel(advance.pqId));
    if (await waitForNewPage(ctx.cdp, scan.signature)) {
      page++;
    } else {
      await ctx.handOff("The site didn't move on. Fix anything it highlighted, then click Continue.");
      handedOff = scan.signature;
    }
  }
  throw new Error("Form had more pages than expected; stopping");
}
