import type { AccountLimitsView, LimitDefaults, LimitSetting, LimitSettings } from "../shared/types";

type H = <K extends keyof HTMLElementTagNameMap>(tag: K, props?: Partial<HTMLElementTagNameMap[K]> & { className?: string }, ...children: Array<Node | string>) => HTMLElementTagNameMap[K];

/**
 * An account's limits on people and computers in the owner's Admin panels (docs/profile-limits.md):
 * the two menus an invite or a row's Limits offers, the line a row says them in, and what lowering
 * one below what the account has does. The backend decides every change: this only says what it
 * answered.
 */

/** None set: the plan's (or a tester's own). */
export const PLAN_DEFAULT: LimitSettings = { maxProfiles: "plan", maxDevices: "plan" };

/** The numbers a menu offers, besides Plan default and Any number: those an owner sets. */
const NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 25, 50, 100];

/** What a menu's option is, as its value: "plan", "none" or the number. */
const valueOf = (setting: LimitSetting) => (setting === null ? "none" : String(setting));

/** The Plan default option, saying what it is where known. */
const planLabel = (base: number | null | undefined) => (base === undefined ? "Plan default" : `Plan default (${base === null ? "no limit" : base})`);

/** A menu's value as the limit it sets. */
function settingFrom(value: string): LimitSetting {
  if (value === "plan") return "plan";
  if (value === "none") return null;
  return Number(value);
}

/**
 * One limit's menu, labelled: Plan default (saying what it is, where known), the numbers, Any number.
 * A number set that isn't among them (the admin script's) is offered too, so it shows as it is.
 */
function limitMenu(h: H, name: string, label: string, setting: LimitSetting, base: number | null | undefined): { el: HTMLLabelElement; select: HTMLSelectElement } {
  const numbers = typeof setting === "number" && !NUMBERS.includes(setting) ? [...NUMBERS, setting].sort((a, b) => a - b) : NUMBERS;
  const select = h(
    "select",
    { name },
    h("option", { value: "plan", textContent: planLabel(base) }),
    ...numbers.map((n) => h("option", { value: String(n), textContent: String(n) })),
    h("option", { value: "none", textContent: "Any number" }),
  );
  select.value = valueOf(setting);
  return { el: h("label", { className: "field limit-field" }, h("span", { textContent: label }), select), select };
}

/**
 * The two menus, Profiles and Computers, for an invite or a row's Limits: `settings` chosen, and the
 * plan's defaults (`defaults`: null where not known yet, said once known with `known`). `changed` is
 * told each choice.
 */
export function limitFields(
  h: H,
  prefix: string,
  settings: LimitSettings,
  defaults: LimitDefaults | null,
  changed: (next: LimitSettings) => void = () => undefined,
): { el: HTMLElement; value(): LimitSettings; known(defaults: LimitDefaults | null): void } {
  const profiles = limitMenu(h, `${prefix}-max-profiles`, "Profiles", settings.maxProfiles, defaults ? defaults.maxProfiles : undefined);
  const computers = limitMenu(h, `${prefix}-max-devices`, "Computers", settings.maxDevices, defaults ? defaults.maxDevices : undefined);
  const value = (): LimitSettings => ({ maxProfiles: settingFrom(profiles.select.value), maxDevices: settingFrom(computers.select.value) });
  for (const { select } of [profiles, computers]) select.addEventListener("change", () => changed(value()));
  const known = (next: LimitDefaults | null) => {
    profiles.select.options[0]!.textContent = planLabel(next ? next.maxProfiles : undefined);
    computers.select.options[0]!.textContent = planLabel(next ? next.maxDevices : undefined);
  };
  return { el: h("div", { className: "limit-fields" }, profiles.el, computers.el), value, known };
}

/** A count against its limit: "2 of 3", or "2" with no limit. */
const against = (has: number, max: number | null) => (max === null ? String(has) : `${has} of ${max}`);

/** A row's line of its limits, and whether it has more than one allows (lowered below it): "Profiles 2 of 3 · Computers 1 of 2". */
export function limitsLine(limits: AccountLimitsView): { text: string; over: boolean } {
  const over = (limits.maxProfiles !== null && limits.profiles > limits.maxProfiles) || (limits.maxDevices !== null && limits.computers > limits.maxDevices);
  return { text: `Profiles ${against(limits.profiles, limits.maxProfiles)} · Computers ${against(limits.computers, limits.maxDevices)}`, over };
}

/**
 * A row's limits, on a line of its own under the row (across its columns, so it never squeezes the
 * email): "Profiles 2 of 3 · Computers 1 of 2", in the warning colour over a limit, and Limits,
 * which opens the row's editor (`open`; none while it is open).
 */
export function limitsRow(h: H, limits: AccountLimitsView, open: (() => void) | null): HTMLElement {
  const line = limitsLine(limits);
  const link = open ? [h("button", { className: "link", type: "button", textContent: "Limits", title: "Change how many profiles and computers it may have" })] : [];
  for (const b of link) b.addEventListener("click", open!);
  return h("span", { className: "row-limits" }, h("span", { className: `tester-detail tester-limits${line.over ? " over-limit" : ""}`, textContent: line.text }), ...link);
}

/** What a limit chosen would be, with the plan's default where it is chosen. */
const applied = (setting: LimitSetting, base: number | null) => (setting === "plan" ? base : setting);

/**
 * What a limit at or below what the account has does, said where `next` would make one: "It has 4
 * people now: they all keep working, but it can't add another until it has fewer than 3." Null
 * where it can still add both.
 */
export function lowerNote(limits: AccountLimitsView, next: LimitSettings): string | null {
  const people = applied(next.maxProfiles, limits.defaults.maxProfiles);
  const computers = applied(next.maxDevices, limits.defaults.maxDevices);
  const notes: string[] = [];
  if (people !== null && limits.profiles > 0 && limits.profiles >= people) {
    notes.push(`It has ${limits.profiles} ${limits.profiles === 1 ? "person" : "people"} now: ${limits.profiles === 1 ? "it keeps" : "they all keep"} working, but it can't add another until it has fewer than ${people}.`);
  }
  if (computers !== null && limits.computers > 0 && limits.computers >= computers) {
    notes.push(`It has ${limits.computers} ${limits.computers === 1 ? "computer" : "computers"} in use: ${limits.computers === 1 ? "it stays" : "they all stay"} signed in, but it can't add another until it has fewer than ${computers}.`);
  }
  return notes.length ? notes.join(" ") : null;
}

/**
 * A row's Limits, asked under it: the two menus as the account has them, what lowering one does,
 * and Cancel and Save. `draft` keeps what is chosen across the panel's renders; `save` asks the
 * backend, and the panel lists the accounts again once it answered.
 */
export function limitsEditor(
  h: H,
  given: { name: string; limits: AccountLimitsView; draft: LimitSettings; save(next: LimitSettings): Promise<unknown>; close(): void; cleanError(err: unknown): string },
): HTMLElement {
  const { name, limits, draft } = given;
  const note = h("p", { className: "field-hint limit-lower", role: "status" });
  const fields = limitFields(h, "row-limits", draft, limits.defaults, (next) => {
    Object.assign(draft, next);
    showNote();
  });
  function showNote(): void {
    const text = lowerNote(limits, fields.value());
    note.hidden = !text;
    note.textContent = text ?? "";
  }
  const problem = h("div", { className: "form-error", role: "alert", hidden: true });
  const cancel = h("button", { className: "secondary", type: "button", textContent: "Cancel" });
  cancel.addEventListener("click", given.close);
  const save = h("button", { className: "primary", type: "submit", textContent: "Save limits" });
  const el = h(
    "form",
    { className: "row-ask-form", noValidate: true, ariaLabel: `${name}'s limits` },
    h("p", { textContent: `How many people's profiles and computers ${name} may have. Lowering a limit keeps what the account has: it just can't add more until it's under it.` }),
    fields.el,
    note,
    problem,
    h("div", { className: "account-actions" }, cancel, save),
  );
  showNote();
  el.addEventListener("submit", (event) => {
    event.preventDefault();
    save.disabled = true;
    cancel.disabled = true;
    given.save(fields.value()).then(given.close, (err) => {
      save.disabled = false;
      cancel.disabled = false;
      problem.hidden = false;
      problem.textContent = given.cleanError(err);
    });
  });
  return h("li", { className: "row-confirm row-ask" }, el);
}
