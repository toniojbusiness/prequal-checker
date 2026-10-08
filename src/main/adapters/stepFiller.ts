import type { Profile } from "../../shared/types";
import { handOffIfBlocked } from "./guards";
import type { AdapterContext } from "./types";

export interface StepRules {
  /** Buttons that move to the next step. Keep these narrow: anything else is never clicked. */
  next: RegExp;
  /** Buttons that skip an optional step with nothing to fill. */
  skip?: RegExp;
  /**
   * Page text that means this step is the final consent/submit step. When it
   * appears the run stops, so the user always submits themselves.
   */
  finalStep: RegExp;
  maxSteps?: number;
}

interface PageField {
  pqId: string;
  tag: string;
  type: string;
  /** The control's own label, e.g. a radio option's text. */
  label: string;
  /** The enclosing fieldset legend or radiogroup label, e.g. a radio group's question. */
  legend: string;
  name: string;
  /** Typing shows a suggestion list that must be picked from (e.g. address lookup). */
  combobox: boolean;
  /** Label, group legend, name, id, autocomplete and placeholder, lowercased, for matching. */
  haystack: string;
  value: string;
  checked: boolean;
  required: boolean;
  options: Array<{ value: string; text: string }>;
}

interface PageScan {
  fields: PageField[];
  buttons: Array<{ pqId: string; text: string }>;
  text: string;
  signature: string;
}

/** Tags visible controls with data-pq-id so they can be addressed, and describes them. */
const SCAN = `(() => {
  const visible = el => el.getClientRects().length > 0;
  const labelOf = el => {
    const byFor = el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
    const byAria = el.getAttribute("aria-labelledby")?.split(" ").map(id => document.getElementById(id)?.innerText ?? "").join(" ");
    return [byFor?.innerText, el.getAttribute("aria-label"), byAria, el.closest("label")?.innerText].filter(Boolean).join(" ").trim();
  };
  const legendOf = el => el.closest("fieldset")?.querySelector("legend")?.innerText ?? el.closest("[role=radiogroup]")?.getAttribute("aria-label") ?? "";
  let n = 0;
  const tag = el => { el.dataset.pqId ??= "pq" + (n++) + "-" + Math.random().toString(36).slice(2, 6); return el.dataset.pqId; };
  const fields = [...document.querySelectorAll("input, select, textarea")]
    .filter(el => el.type !== "hidden" && !el.disabled && visible(el))
    .map(el => ({
      pqId: tag(el),
      tag: el.tagName.toLowerCase(),
      type: (el.type || "").toLowerCase(),
      label: labelOf(el),
      legend: legendOf(el).trim(),
      name: el.name || el.id || "",
      combobox: el.getAttribute("role") === "combobox" || el.hasAttribute("aria-autocomplete") || el.hasAttribute("aria-owns"),
      haystack: [labelOf(el), legendOf(el), el.name, el.id, el.getAttribute("autocomplete"), el.placeholder].filter(Boolean).join(" | ").toLowerCase(),
      value: el.value ?? "",
      checked: !!el.checked,
      required: el.required || el.getAttribute("aria-required") === "true",
      options: el.tagName === "SELECT" ? [...el.options].map(o => ({ value: o.value, text: o.text.trim() })) : [],
    }));
  const buttons = [...document.querySelectorAll("button, [role=button], input[type=submit]")]
    .filter(el => visible(el) && !el.disabled)
    .map(el => ({ pqId: tag(el), text: (el.innerText || el.value || el.getAttribute("aria-label") || "").trim().replace(/\\s+/g, " ") }));
  const text = document.body.innerText;
  const signature = location.href + "#" + fields.map(f => f.haystack).join("||");
  return { fields, buttons, text, signature };
})()`;

/** What to put in a field: text to type, or an option/radio label to choose. */
type Fill = { kind: "text"; text: string } | { kind: "choice"; matches: RegExp };

const HOUSING_CHOICE: Record<Profile["housingStatus"], RegExp> = {
  rent: /\brent/i,
  own: /\bown|mortgage/i,
  other: /other|live with|family/i,
};

const EMPLOYMENT_CHOICE: Record<Profile["employmentStatus"], RegExp> = {
  employed: /^employed|full.?time|part.?time/i,
  "self-employed": /self.?employed/i,
  unemployed: /unemployed|not employed/i,
  retired: /retired/i,
  student: /student/i,
  other: /other/i,
};

function formatDob(iso: string, field: PageField): string {
  if (field.type === "date") return iso;
  const [year, month, day] = iso.split("-");
  return `${month}/${day}/${year}`;
}

/** Ordered most-specific first: the first rule whose pattern matches the field's label wins. */
function planFill(field: PageField, p: Profile): Fill | null {
  const h = field.haystack;
  const isChoice = field.tag === "select" || field.type === "radio";
  const text = (t: string): Fill => ({ kind: "text", text: t });
  const choice = (re: RegExp): Fill => ({ kind: "choice", matches: re });

  if (field.type === "checkbox") return null;
  if (/first name|given-name|fname/.test(h)) return text(p.firstName);
  if (/last name|family-name|lname|surname/.test(h)) return text(p.lastName);
  if (/birth|\bdob\b/.test(h)) return text(formatDob(p.dateOfBirth, field));
  if (/(last|final) (4|four)/.test(h) && /ssn|social/.test(h)) return text(p.ssn.slice(-4));
  if (/social security|\bssn\b|taxpayer/.test(h)) return text(p.ssn);
  if (/e-?mail/.test(h)) return text(p.email);
  if (/phone|mobile|\btel\b/.test(h)) return text(p.phone);
  if (/apt|suite|unit|address.?line.?2|address-line2/.test(h)) return text(p.addressLine2);
  if (/mailing/.test(h)) return null; // only ever differs from residential on purpose
  if (/street|address.?line.?1|address-line1|(residential|home|physical) address|^address/.test(h)) return text(p.addressLine1);
  if (/\bcity\b|address-level2/.test(h)) return text(p.city);
  if (/\bstate\b|address-level1/.test(h)) return isChoice ? choice(new RegExp(`^${p.state}$|^${stateName(p.state)}$`, "i")) : text(p.state);
  if (/\bzip\b|postal/.test(h)) return text(p.zip);
  if (/monthly.*(rent|housing|mortgage)|(rent|mortgage).*(payment|monthly)|housing payment/.test(h)) return text(String(p.monthlyHousingPayment));
  if (/income/.test(h)) return text(String(p.annualIncome));
  if (isChoice && /employ/.test(h)) return choice(EMPLOYMENT_CHOICE[p.employmentStatus]);
  if (isChoice && /rent|own|housing|residen/.test(h)) return choice(HOUSING_CHOICE[p.housingStatus]);
  return null;
}

/** Types into a lookup field and picks the suggestion that matches the profile, if one appears. */
async function pickSuggestion(ctx: AdapterContext, sel: string, text: string): Promise<boolean> {
  const { cdp, profile } = ctx;
  await cdp.fill(sel, text, { blur: false });
  const option = '[role="option"]';
  try {
    await cdp.waitFor(option, 4000);
  } catch {
    // No suggestion list: the field takes free text after all.
    return true;
  }
  // Prefer the suggestion naming our city and ZIP, then our city; never guess beyond that.
  const index = await cdp.evaluate<number>(`(() => {
    const opts = [...document.querySelectorAll(${JSON.stringify(option)})].filter(el => el.getClientRects().length > 0).map(el => el.innerText.toLowerCase());
    const city = ${JSON.stringify(profile.city.toLowerCase())}, zip = ${JSON.stringify(profile.zip)};
    const best = opts.findIndex(t => t.includes(city) && t.includes(zip));
    return best !== -1 ? best : opts.findIndex(t => t.includes(city));
  })()`);
  if (index === -1) return false;
  await cdp.clickNth(option, index);
  return true;
}

function fieldName(field: PageField): string {
  return (field.type === "radio" ? field.legend : field.label) || field.name || "an unlabeled field";
}

const digits = (s: string) => s.replace(/\D/g, "");

/** True when the field already holds what we would type (sites reformat, so compare loosely). */
function alreadyFilled(field: PageField, want: string): boolean {
  if (!field.value) return want === "";
  if (/\d/.test(want) && !/[a-z]/i.test(want)) return digits(field.value) === digits(want);
  // Lookup fields expand what was typed ("1 Main St" becomes "1 Main St, Seattle, WA 98101").
  return field.value.trim().toLowerCase().startsWith(want.trim().toLowerCase());
}

async function applyFill(ctx: AdapterContext, field: PageField, all: PageField[], fill: Fill): Promise<boolean> {
  const sel = `[data-pq-id="${field.pqId}"]`;
  if (fill.kind === "text" && field.tag === "select") {
    const option = field.options.find((o) => o.value === fill.text || o.text === fill.text);
    if (!option) return false;
    if (field.value !== option.value) await ctx.cdp.select(sel, option.value);
    return true;
  }
  if (fill.kind === "text") {
    if (field.type === "radio") return false;
    if (alreadyFilled(field, fill.text)) return true;
    if (field.combobox) return pickSuggestion(ctx, sel, fill.text);
    await ctx.cdp.fill(sel, fill.text);
    const value = await ctx.cdp.evaluate<string>(`document.querySelector(${JSON.stringify(sel)}).value`);
    return alreadyFilled({ ...field, value }, fill.text);
  }
  if (field.tag === "select") {
    const option = field.options.find((o) => fill.matches.test(o.text) || fill.matches.test(o.value));
    if (!option) return false;
    if (field.value !== option.value) await ctx.cdp.select(sel, option.value);
    return true;
  }
  // Radio: pick the option in this field's group whose own label matches.
  const radio = all.find((f) => f.type === "radio" && f.name === field.name && fill.matches.test(f.label));
  if (!radio) return false;
  if (!radio.checked) await ctx.cdp.click(`[data-pq-id="${radio.pqId}"]`);
  return true;
}

/**
 * Walks a multi-step form: fills recognised fields from the profile, hands
 * unknown required ones to the user, and clicks only `rules.next` buttons.
 * Stops (without submitting) as soon as the final consent step appears.
 */
export async function fillSteps(ctx: AdapterContext, rules: StepRules): Promise<void> {
  let page = 1;
  // Each pass either advances a page or waits on the user, so bound passes rather than pages.
  for (let pass = 1; pass <= (rules.maxSteps ?? 12) * 2; pass++) {
    await handOffIfBlocked(ctx);
    const scan = await ctx.cdp.evaluate<PageScan>(SCAN);
    const final = rules.finalStep.test(scan.text);
    // A page with nothing to fill is a results or offer page, never a form step:
    // its buttons (e.g. "Continue" into accepting a card) are a real application.
    if (scan.fields.filter((f) => f.type !== "checkbox").length === 0 && !(rules.skip && scan.buttons.some((b) => rules.skip!.test(b.text)))) {
      ctx.log(`Page ${page}: no form fields, stopping here`);
      return;
    }

    const unfilled: string[] = [];
    let filled = 0;
    const doneRadioGroups = new Set<string>();
    for (const field of scan.fields) {
      let answered = !!field.value && field.type !== "radio" && field.type !== "checkbox";
      if (field.type === "radio") {
        if (doneRadioGroups.has(field.name)) continue;
        doneRadioGroups.add(field.name);
        answered = scan.fields.some((f) => f.type === "radio" && f.name === field.name && f.checked);
      }
      const fill = planFill(field, ctx.profile);
      if (!fill) {
        if (field.required && !answered && field.type !== "checkbox") unfilled.push(fieldName(field));
        continue;
      }
      if (await applyFill(ctx, field, scan.fields, fill)) filled++;
      else unfilled.push(fieldName(field));
    }
    ctx.log(`Page ${page}: ${filled} field${filled === 1 ? "" : "s"} filled`);

    if (final) {
      if (unfilled.length) await ctx.handOff(`Please fill: ${unfilled.join(", ")}. Then click Continue.`);
      return;
    }
    if (unfilled.length) {
      await ctx.handOff(`Please fill: ${unfilled.join(", ")}. Then click Continue.`);
      continue; // rescan: the user may also have moved to the next step
    }

    const next = scan.buttons.find((b) => rules.next.test(b.text));
    const skip = filled === 0 && rules.skip ? scan.buttons.find((b) => rules.skip!.test(b.text)) : undefined;
    const advance = skip ?? next;
    if (!advance) {
      await ctx.handOff("I can't find a Next button on this step. Move to the next step yourself, then click Continue.");
      continue;
    }
    await ctx.cdp.click(`[data-pq-id="${advance.pqId}"]`);
    try {
      await ctx.cdp.waitUntil(`(${SCAN}).signature !== ${JSON.stringify(scan.signature)}`, 15_000, "the next step");
      page++;
    } catch {
      await ctx.handOff("The site didn't move on. Fix anything it highlighted, then click Continue.");
    }
  }
  throw new Error("Form had more steps than expected; stopping");
}

const STATE_NAMES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut",
  DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
  NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

function stateName(code: string): string {
  return STATE_NAMES[code] ?? code;
}
